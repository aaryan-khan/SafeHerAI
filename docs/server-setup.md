# Putting SafeHerAI on a server (Milestone 12)

This guide takes you from "no server" to "the app works on mobile data". Do the steps in order and
send the output of each **Check** before going on. Expect about 3–5 hours the first time.

**Rules for this whole guide**
- Never paste a password, key, token or the contents of `deploy/.env` into a chat, an issue or a commit.
  The commands below create secrets **on the server** without showing them.
- Lines starting with `mac$` are typed on your Mac. Lines starting with `server$` are typed on the
  server, after connecting with `ssh`. Don't type the `mac$` or `server$` part.
- SOS alerts stay **dry runs** (`ALERTS_MODE=dry_run` is fixed in the compose file).
- Until the privacy policy is filled in and published, you are the only user. Don't invite anyone yet.

## What you'll end up with

```
phone ──HTTPS──▶ Caddy (ports 80, 443) ──▶ backend ──▶ PostgreSQL + PostGIS
                                              └──────▶ AI service
```
Only Caddy can be reached from the internet. The backend, database and AI service have no open ports.
They talk to each other on a private Docker network inside the server.

## 1. Make an SSH key (on your Mac, once)

```bash
mac$ ls ~/.ssh/id_ed25519.pub 2>/dev/null || ssh-keygen -t ed25519 -C "safeherai-server"
```
If it asks for a passphrase, choose one and keep it in a password manager. Then show the **public** key:
```bash
mac$ cat ~/.ssh/id_ed25519.pub
```
The public key (one line starting with `ssh-ed25519`) is safe to give to your server provider.
The private key (`~/.ssh/id_ed25519`, without `.pub`) **never** leaves your Mac.

## 2. Rent the server

At your chosen provider, create a server with exactly these settings:

| Setting | Choose |
|---|---|
| System | **Ubuntu 24.04 LTS** |
| Processor | **x86 / Intel / AMD** (not ARM: the database image needs x86) |
| Memory | **2 GB** (1 GB is not enough) |
| Disk | 25 GB or more |
| Region | **Mumbai** or **Bangalore** |
| Login | **SSH key**: paste the public key from step 1. Don't choose a password login |
| Backups / snapshots | **Turn on** the provider's automatic (weekly) backups |

If the provider has its own firewall page, allow only: **SSH (22)**, **HTTP (80)** and **HTTPS (443)**,
both TCP and UDP for 443.

Write down the server's **public IPv4 address**, for example `203.0.113.5`.

**Check 2:** send me the provider name, region, memory and processor type (not the IP, not any password).

## 3. First login and a safe user

```bash
mac$ ssh root@YOUR-SERVER-IP
```
Type `yes` the first time. Some providers log you in as `ubuntu` instead of `root`. In that case use
`ssh ubuntu@YOUR-SERVER-IP`, then run `sudo -i` to become root.

Create your own user, `safeher`, that can use `sudo`, and give it your SSH key:
```bash
server$ adduser --gecos "" safeher
server$ usermod -aG sudo safeher
server$ mkdir -p /home/safeher/.ssh && cp ~/.ssh/authorized_keys /home/safeher/.ssh/
server$ chown -R safeher:safeher /home/safeher/.ssh && chmod 700 /home/safeher/.ssh && chmod 600 /home/safeher/.ssh/authorized_keys
```
`adduser` asks for a password: this is only for `sudo` on the server, never for logging in. Use a long,
new one and keep it in your password manager.

**Before closing this window**, open a **second** Terminal window on your Mac and check the new user works:
```bash
mac$ ssh safeher@YOUR-SERVER-IP
server$ sudo whoami
```
**Check 3:** the last command prints `root` after asking for the `safeher` password.

From now on, always log in as `safeher`.

## 4. Lock down SSH, turn on the firewall and updates

As `safeher`:
```bash
server$ printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin no\n' | sudo tee /etc/ssh/sshd_config.d/00-safeherai.conf
server$ sudo sshd -t && sudo systemctl restart ssh
```
The file name starts with `00-` on purpose: SSH uses the first value it reads, and some providers add their
own file that allows passwords.

Now, **without closing your current window**, open another Mac Terminal and check you can still log in:
```bash
mac$ ssh safeher@YOUR-SERVER-IP
```
If that fails, fix it from the window that is still connected (or ask me) before going on.

Firewall:
```bash
server$ sudo ufw allow OpenSSH
server$ sudo ufw allow 80/tcp
server$ sudo ufw allow 443
server$ sudo ufw --force enable
server$ sudo ufw status
```
Note: Docker opens the ports of containers itself, past `ufw`. That's why **only Caddy** may have a
`ports:` section in `deploy/docker-compose.prod.yml`. Never add one to the backend, database or AI service.

Automatic security updates and a swap file (extra memory on disk, needed while building):
```bash
server$ sudo apt-get update && sudo apt-get install -y unattended-upgrades
server$ sudo dpkg-reconfigure -f noninteractive unattended-upgrades
server$ sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
server$ echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```
**Check 4:** send me the output of:
```bash
server$ sudo ufw status; sudo sshd -T | grep -E '^(passwordauthentication|permitrootlogin) '; free -h | grep -i swap
```
Expected: `Status: active` with 22, 80 and 443 allowed; `passwordauthentication no`; `permitrootlogin no`;
and a 2.0G swap line.

## 5. Install Docker (from Docker's own package source)

```bash
server$ sudo apt-get install -y ca-certificates curl git
server$ sudo install -m 0755 -d /etc/apt/keyrings
server$ sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
server$ sudo chmod a+r /etc/apt/keyrings/docker.asc
server$ echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "${UBUNTU_CODENAME:-$VERSION_CODENAME}") stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
server$ sudo apt-get update
server$ sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
server$ sudo usermod -aG docker safeher
```
Log out (`exit`) and log in again, so the `docker` group applies.

**Check 5:** `docker compose version` prints a version, and `docker run --rm hello-world` prints
"Hello from Docker!".

## 6. Get the code and create the server's settings

```bash
server$ git clone https://github.com/aaryan-khan/SafeHerAI.git ~/SafeHerAI
server$ cd ~/SafeHerAI/deploy
server$ cp .env.example .env && chmod 600 .env
```

Fill in `.env`. Replace `203.0.113.5` with **your** server's IP in the first line. The other commands
create new random secrets inside the file without showing them:
```bash
server$ SERVER_IP=203.0.113.5
server$ sed -i "s|^SAFEHERAI_DOMAIN=.*|SAFEHERAI_DOMAIN=api.${SERVER_IP//./-}.sslip.io|" .env
server$ sed -i "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(openssl rand -hex 24)|" .env
server$ sed -i "s|^JWT_SECRET=.*|JWT_SECRET=$(openssl rand -base64 48 | tr -d '\n')|" .env
server$ sed -i "s|^AI_SERVICE_TOKEN=.*|AI_SERVICE_TOKEN=$(openssl rand -hex 32)|" .env
```
Your OpenRouteService key (for route comparison). Paste it when asked; it won't show on screen:
```bash
server$ read -rsp "ORS key: " ORS; echo; sed -i "s|^ORS_API_KEY=.*|ORS_API_KEY=$ORS|" .env; unset ORS
```

**Check 6:** send me the output of this command. It shows **which** values are set, never the values:
```bash
server$ grep -vE '^\s*(#|$)' .env | sed -E 's/=.+/=(set)/; s/=$/=(EMPTY)/'; grep '^SAFEHERAI_DOMAIN=' .env
```
Expected: every line says `(set)`, and the address looks like `api.203-0-113-5.sslip.io`. The address
isn't secret: it's what the app will connect to.

**About the address:** sslip.io is a free service that turns `api.203-0-113-5.sslip.io` into the IP
`203.0.113.5`. Nothing to sign up for. If you change server, the address changes too, and the app must be
rebuilt. Before a Play Store release, switch to your own domain (only `SAFEHERAI_DOMAIN` changes).

## 7. Start SafeHerAI

```bash
server$ cd ~/SafeHerAI/deploy
server$ docker compose -f docker-compose.prod.yml up -d --build
```
The first time, building takes about **10–20 minutes** on a small server. Later starts take seconds.
When it finishes, Caddy asks Let's Encrypt for a free HTTPS certificate. That needs port 80 open and
takes up to a minute.

**Check 7:**
```bash
server$ docker compose -f docker-compose.prod.yml ps
server$ curl -s https://$(grep '^SAFEHERAI_DOMAIN=' .env | cut -d= -f2)/actuator/health; echo
```
Expected: four services `running` (backend `healthy`), then `{"groups":["liveness","readiness"],"status":"UP"}`.

Then the most important check: on your **phone, with Wi-Fi off**, open
`https://api.YOUR-IP-WITH-DASHES.sslip.io/actuator/health` in Chrome. It should show the same `"status":"UP"`
with a padlock and no warning.

## 8. Daily backups

```bash
server$ echo "17 21 * * * root $HOME/SafeHerAI/deploy/backup.sh >> /var/log/safeherai-backup.log 2>&1" | sudo tee /etc/cron.d/safeherai-backup
server$ sudo bash ~/SafeHerAI/deploy/backup.sh
```
It runs every day at 21:17 UTC (02:47 in India) and keeps the newest 7 copies in `/var/backups/safeherai`,
readable only by root. The provider's weekly backup (step 2) covers losing the whole server.

## 9. Check everything

```bash
server$ sudo bash ~/SafeHerAI/deploy/check.sh
```
**Check 9:** send me the output. Expected: `All checks passed.`

## After that: the phone app (Part 3)

Part 3 sets `EXPO_PUBLIC_API_URL=https://api.YOUR-IP-WITH-DASHES.sslip.io` on EAS and makes a `preview`
build. See `docs/release-checklist.md`, section 2.

To make yourself a moderator on the server, after registering in the preview app (use your real email):
```bash
server$ cd ~/SafeHerAI/deploy
server$ docker compose -f docker-compose.prod.yml exec db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "UPDATE users SET role = '\''MODERATOR'\'' WHERE email = lower('\''YOUR-EMAIL'\'');"'
```

## Everyday tasks

**See what's happening** (logs never include emails, locations, phone numbers or report text):
```bash
server$ cd ~/SafeHerAI/deploy
server$ docker compose -f docker-compose.prod.yml logs --tail 50 backend
```

**Update to the newest code** (after you push to GitHub from your Mac):
```bash
server$ cd ~/SafeHerAI && git pull
server$ cd deploy && sudo bash backup.sh && docker compose -f docker-compose.prod.yml up -d --build
```
The backup first means you can go back if the update goes wrong.

**Restore a backup** (only if data was lost or damaged; this **replaces** the current database):
```bash
server$ cd ~/SafeHerAI/deploy
server$ sudo ls -1t /var/backups/safeherai/          # pick a file
server$ docker compose -f docker-compose.prod.yml stop backend caddy
server$ docker compose -f docker-compose.prod.yml exec db sh -c 'dropdb -U "$POSTGRES_USER" "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'
server$ sudo cat /var/backups/safeherai/FILE-YOU-PICKED.dump | docker compose -f docker-compose.prod.yml exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner'
server$ docker compose -f docker-compose.prod.yml start backend caddy
```

## If something goes wrong

| What you see | Likely cause | What to do |
|---|---|---|
| `ssh: connect ... timed out` | Provider firewall blocks port 22, or wrong IP | Check the provider's firewall page and the IP |
| `Permission denied (publickey)` | Wrong user or key | Use `safeher@`, from the Mac that made the key |
| Build stops with `Killed` | Out of memory | Check the swap file: `free -h` (step 4) |
| Health check: `Could not resolve host` | sslip.io address typed wrong | Check `SAFEHERAI_DOMAIN` uses dashes: `api.203-0-113-5.sslip.io` |
| Browser: certificate warning | Caddy couldn't get a certificate | `docker compose -f docker-compose.prod.yml logs caddy` and send me the lines with `error`. Port 80 must be open |
| `backend` stays `unhealthy` | Database or settings problem | `docker compose -f docker-compose.prod.yml logs --tail 80 backend` and send me the lines with `ERROR` or `refuse` |
| Caddy log: `too many certificates` | Let's Encrypt limit for sslip.io addresses | Wait a day, or switch to your own domain |

When sending logs, look through them first. They shouldn't contain secrets, but if you ever see a line with
a password, key or token, cut it out before sending.
