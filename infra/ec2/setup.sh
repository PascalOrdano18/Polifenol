#!/usr/bin/env bash
# Runs on the machine as root, from the uploaded copy: installs what the server needs, then
# replaces the running version. deploy.sh calls it; running it again is safe.
set -euo pipefail
DOMAIN=$1
SOURCE=/tmp/polifenol
NODE=$(sed -n 's/^ *"node": "\([0-9.]*\)".*/\1/p' "$SOURCE/package.json" | head -1)
PNPM=$(sed -n 's/.*"packageManager": "pnpm@\([0-9.]*\).*/\1/p' "$SOURCE/package.json")
export DEBIAN_FRONTEND=noninteractive

if ! command -v caddy >/dev/null; then
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/gpg.key |
    gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt \
    >/etc/apt/sources.list.d/caddy-stable.list
  apt-get update -q
  apt-get install -qy caddy git gh build-essential python3 ripgrep libatomic1
fi
if [ "$(node --version 2>/dev/null)" != "v$NODE" ]; then
  curl -fsSL "https://nodejs.org/dist/v$NODE/node-v$NODE-linux-x64.tar.gz" |
    tar -xz -C /usr/local --strip-components=1
fi
npm install -g --silent "pnpm@$PNPM" @anthropic-ai/claude-code @openai/codex

# Agents run as this user: no sudo, and no AWS role on the machine to borrow.
id t3 >/dev/null 2>&1 || useradd --create-home --shell /bin/bash t3
rm -rf /opt/polifenol.next
mv "$SOURCE" /opt/polifenol.next
chown -R t3:t3 /opt/polifenol.next
sudo -iu t3 bash -c 'cd /opt/polifenol.next && CI=1 pnpm install --frozen-lockfile --prod --filter t3...'

cat >/usr/local/bin/polifenol <<'SH'
#!/bin/sh
exec /usr/local/bin/node /opt/polifenol/apps/server/dist/bin.mjs "$@"
SH
chmod 755 /usr/local/bin/polifenol

cat >/etc/systemd/system/polifenol.service <<'UNIT'
[Unit]
Description=Polifenol cloud server
After=network-online.target
Wants=network-online.target

[Service]
User=t3
WorkingDirectory=/home/t3
Environment=HOME=/home/t3
Environment=PATH=/home/t3/.local/bin:/usr/local/bin:/usr/bin:/bin
Environment=T3CODE_ENVIRONMENT_LABEL=Cloud
Environment=T3CODE_AUTO_BOOTSTRAP_PROJECT_FROM_CWD=0
ExecStart=/usr/local/bin/polifenol serve --host 127.0.0.1 --port 3773 --no-browser
Restart=always
RestartSec=2

[Install]
WantedBy=multi-user.target
UNIT

cat >/etc/caddy/Caddyfile <<CADDY
$DOMAIN {
	reverse_proxy 127.0.0.1:3773
}
CADDY

systemctl daemon-reload
systemctl stop polifenol 2>/dev/null || true
rm -rf /opt/polifenol
mv /opt/polifenol.next /opt/polifenol
systemctl enable --quiet --now polifenol
systemctl reload-or-restart caddy
for _ in $(seq 60); do
  curl -fsS -o /dev/null http://127.0.0.1:3773/.well-known/t3/environment && exit 0
  sleep 1
done
journalctl -u polifenol -n 40 --no-pager
exit 1
