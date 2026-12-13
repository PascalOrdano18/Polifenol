# Members

Members are the people who use a T3 Code server. Each one signs in with their own link, so every thread, message, and answer to an agent's question records who did it, and the chat shows the author's name on messages from someone else.

Everyone on a server sees and uses every project and thread. Roles only decide who manages the server:

- **Admin**: invites and removes members, changes roles, manages every provider account, and manages T3 Connect.
- **Member**: everything else, including their own provider accounts.

The person who set the server up is the **Owner**, an admin that can't be removed. The desktop app, the `t3` CLI, and devices paired before members existed all sign in as the Owner.

## Your organization

A server is one organization. The first time its Owner opens the app, it asks for the organization's name and theirs. Servers set up before organizations existed get one called "My organization".

**Settings → Organization** shows your profile, where you change your own name, the organization's name and logo, which only admins change, and its members.

## Each member connects their own account

Models run on the account of the person who set them up. In **Settings → Providers**, choose **Add provider** and sign in: Claude and Codex keep that sign-in in a folder of its own on the server, apart from everyone else's. You see everyone's providers with their owner's name, but only you or an admin can change, sign in to, or remove yours.

When you start a thread, the model picker offers only your own accounts. A thread keeps running on the account it started with, whoever writes in it: write in someone else's thread and the model control shows whose account it runs on. You can still switch it to one of your own models.

Admins see and manage everyone's accounts. Accounts set up before members, including the ones the server's own sign-in uses, belong to the Owner.

## Invite someone

1. Open **Settings → Organization → Members** and choose **Invite**.
2. Enter their name, optionally their email, and pick a role.
3. Send them the link. It works once, on one device, and expires after 7 days.

Opening the link signs that device in as them, and the first time it asks them to confirm or change the name you gave them. For another device, choose **New link** on their row. If this page isn't open at an address they can reach, you get a pairing code instead; the invite also appears under **Authorized clients**, where you can share it as a QR code or for another address.

## Change a role or remove someone

Pick a new role on the member's row. It applies the next time their devices connect.

Choose **Remove** to sign all of their devices out right away and cancel any invite they haven't used. Their past messages keep their name.
