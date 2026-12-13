#!/usr/bin/env bash
# One shared Polifenol server ("Cloud") on its own EC2 machine.
#
#   infra/ec2/deploy.sh          create the machine if there is none, then build, upload and restart
#   infra/ec2/deploy.sh invite   print a one-use admin link
#   infra/ec2/deploy.sh ssh      open a shell on the machine
#   infra/ec2/deploy.sh down     delete the machine, its data and its network
#
# The machine has its own network and no AWS role, so nothing on it can reach the rest of the
# account. Everything it creates is tagged Project=polifenol-cloud.
set -euo pipefail
cd "$(dirname "$0")/../.."

NAME=polifenol-cloud
TYPE=${T3_EC2_TYPE:-t3.xlarge}
DISK_GB=${T3_EC2_DISK_GB:-60}
KEY="$HOME/.ssh/$NAME"
export AWS_PAGER=""

tags() { echo "ResourceType=$1,Tags=[{Key=Name,Value=$NAME},{Key=Project,Value=$NAME}]"; }
only="Name=tag:Project,Values=$NAME"
text() { aws ec2 "$@" --output text | sed 's/^None$//'; }
instance() {
  text describe-instances --filters "$only" \
    "Name=instance-state-name,Values=pending,running,stopping,stopped" \
    --query 'Reservations[0].Instances[0].InstanceId'
}
address() { text describe-addresses --filters "$only" --query 'Addresses[0].PublicIp'; }
on() { ssh -i "$KEY" -o StrictHostKeyChecking=accept-new -o ConnectTimeout=10 \
  -o ControlMaster=auto -o ControlPersist=60 -o ControlPath="$HOME/.ssh/$NAME.sock" "ubuntu@$(address)" "$@"; }
domain() { echo "${T3_DOMAIN:-$(address | tr . -).sslip.io}"; }
invite() {
  local token
  token=$(on sudo -iu t3 /usr/local/bin/polifenol pair --ttl 1h | grep -oE 'token=[A-Za-z0-9_-]+' | head -1)
  echo "https://$(domain)/pair#$token"
}

create() {
  local vpc subnet gateway routes group image id
  [ -f "$KEY" ] || ssh-keygen -q -t ed25519 -N "" -C "$NAME" -f "$KEY"
  aws ec2 describe-key-pairs --key-names "$NAME" >/dev/null 2>&1 ||
    aws ec2 import-key-pair --key-name "$NAME" --public-key-material "fileb://$KEY.pub" \
      --tag-specifications "$(tags key-pair)" >/dev/null

  vpc=$(text create-vpc --cidr-block 10.77.0.0/16 --tag-specifications "$(tags vpc)" --query Vpc.VpcId)
  subnet=$(text create-subnet --vpc-id "$vpc" --cidr-block 10.77.0.0/24 \
    --tag-specifications "$(tags subnet)" --query Subnet.SubnetId)
  gateway=$(text create-internet-gateway --tag-specifications "$(tags internet-gateway)" \
    --query InternetGateway.InternetGatewayId)
  aws ec2 attach-internet-gateway --vpc-id "$vpc" --internet-gateway-id "$gateway"
  routes=$(text describe-route-tables --filters "Name=vpc-id,Values=$vpc" \
    --query 'RouteTables[0].RouteTableId')
  aws ec2 create-route --route-table-id "$routes" --destination-cidr-block 0.0.0.0/0 \
    --gateway-id "$gateway" >/dev/null

  group=$(text create-security-group --group-name "$NAME" --vpc-id "$vpc" \
    --description "Polifenol cloud server" --tag-specifications "$(tags security-group)" \
    --query GroupId)
  # 80 only answers certificate checks and redirects to 443.
  for port in 80 443; do
    aws ec2 authorize-security-group-ingress --group-id "$group" --protocol tcp --port "$port" \
      --cidr 0.0.0.0/0 >/dev/null
  done

  image=$(aws ssm get-parameter --query Parameter.Value --output text --name \
    /aws/service/canonical/ubuntu/server/24.04/stable/current/amd64/hvm/ebs-gp3/ami-id)
  id=$(text run-instances --image-id "$image" --instance-type "$TYPE" --key-name "$NAME" \
    --subnet-id "$subnet" --security-group-ids "$group" \
    --metadata-options HttpTokens=required,HttpPutResponseHopLimit=1 \
    --block-device-mappings "DeviceName=/dev/sda1,Ebs={VolumeSize=$DISK_GB,VolumeType=gp3,Encrypted=true}" \
    --tag-specifications "$(tags instance)" "$(tags volume)" --query 'Instances[0].InstanceId')
  aws ec2 wait instance-running --instance-ids "$id"
  aws ec2 associate-address --instance-id "$id" --allocation-id "$(text allocate-address \
    --domain vpc --tag-specifications "$(tags elastic-ip)" --query AllocationId)" >/dev/null
  echo "Created $id at $(address)"
}

# SSH is open only to the addresses this runs from. Some networks take turns between several.
allow_ssh() {
  local group mine
  group=$(text describe-security-groups --filters "$only" --query 'SecurityGroups[0].GroupId')
  for mine in $(for _ in 1 2 3 4 5 6; do curl -fsS https://checkip.amazonaws.com; done | sort -u); do
    aws ec2 authorize-security-group-ingress --group-id "$group" --protocol tcp --port 22 \
      --cidr "$mine/32" >/dev/null 2>&1 || true
  done
}

upload() {
  [ -f apps/server/dist/bin.mjs ] && [ -f apps/server/dist/client/index.html ] || {
    echo "The build is missing from apps/server/dist." >&2
    exit 1
  }
  until on true 2>/dev/null; do sleep 5; done
  # .repos holds reference copies that nothing runs.
  { git ls-files -z -- ':!.repos' ':!docs' ':!apps/marketing/public'
    find apps/server/dist -type f ! -name '*.map' -print0; } |
    COPYFILE_DISABLE=1 tar --null --no-xattrs -czf - -T - |
    on 'rm -rf /tmp/polifenol && mkdir /tmp/polifenol && tar -xzf - -C /tmp/polifenol'
  on sudo bash /tmp/polifenol/infra/ec2/setup.sh "$(domain)"
}

down() {
  local id vpc gateway
  id=$(instance)
  vpc=$(text describe-vpcs --filters "$only" --query 'Vpcs[0].VpcId')
  read -r -p "Delete ${id:-no machine} and everything on it? This can't be undone. Type yes: " sure
  [ "$sure" = yes ] || exit 1
  if [ -n "$id" ]; then
    aws ec2 terminate-instances --instance-ids "$id" >/dev/null
    aws ec2 wait instance-terminated --instance-ids "$id"
  fi
  for allocation in $(text describe-addresses --filters "$only" --query 'Addresses[].AllocationId'); do
    aws ec2 release-address --allocation-id "$allocation"
  done
  [ -n "$vpc" ] || exit 0
  aws ec2 delete-security-group --group-id "$(text describe-security-groups --filters "$only" \
    --query 'SecurityGroups[0].GroupId')" >/dev/null
  aws ec2 delete-subnet --subnet-id "$(text describe-subnets --filters "$only" \
    --query 'Subnets[0].SubnetId')"
  gateway=$(text describe-internet-gateways --filters "$only" \
    --query 'InternetGateways[0].InternetGatewayId')
  aws ec2 detach-internet-gateway --internet-gateway-id "$gateway" --vpc-id "$vpc"
  aws ec2 delete-internet-gateway --internet-gateway-id "$gateway"
  aws ec2 delete-vpc --vpc-id "$vpc"
  aws ec2 delete-key-pair --key-name "$NAME" >/dev/null
}

case "${1:-deploy}" in
  deploy)
    [ -n "$(instance)" ] || create
    allow_ssh
    [ -n "${T3_SKIP_BUILD:-}" ] || vp run --filter @t3tools/web --filter t3 build
    upload
    echo "Running at https://$(domain)"
    ;;
  invite) allow_ssh && invite ;;
  ssh) allow_ssh && on ;;
  down) down ;;
  *) sed -n '2,11p' "$0" ;;
esac
