#!/usr/bin/env bash
# Checks a SafeHerAI server. Run ON THE SERVER:  bash ~/SafeHerAI/deploy/check.sh
# Prints PASS/FAIL lines only. It never prints secrets.
set -uo pipefail
cd "$(dirname "$0")"
fails=0
pass() { echo "PASS  $1"; }
fail() { echo "FAIL  $1"; fails=$((fails + 1)); }

# --- Settings file ---
if [ -f .env ]; then
  perms=$(stat -c '%a' .env)
  [ "$perms" = "600" ] && pass "deploy/.env is private (600)" || fail "deploy/.env permissions are $perms: run  chmod 600 .env"
  for name in SAFEHERAI_DOMAIN POSTGRES_PASSWORD JWT_SECRET AI_SERVICE_TOKEN; do
    grep -qE "^$name=.+" .env && pass "$name is set" || fail "$name is empty in deploy/.env"
  done
  DOMAIN=$(grep -E '^SAFEHERAI_DOMAIN=' .env | tail -1 | cut -d= -f2-)
else
  fail "deploy/.env is missing (see docs/server-setup.md)"; DOMAIN=""
fi

# --- Containers ---
for service in caddy backend db ai-service; do
  state=$(docker compose -f docker-compose.prod.yml ps --format '{{.Service}} {{.State}}' 2>/dev/null | awk -v s="$service" '$1==s{print $2}')
  [ "$state" = "running" ] && pass "$service is running" || fail "$service is not running (state: ${state:-missing})"
done
health=$(docker compose -f docker-compose.prod.yml ps --format '{{.Service}} {{.Health}}' 2>/dev/null | awk '$1=="backend"{print $2}')
[ "$health" = "healthy" ] && pass "backend reports healthy" || fail "backend health: ${health:-unknown}"
mode=$(docker compose -f docker-compose.prod.yml config 2>/dev/null | grep -E '^\s+ALERTS_MODE:' | awk '{print $2}')
[ "$mode" = "dry_run" ] && pass "SOS alerts are dry runs only" || fail "ALERTS_MODE is '${mode:-unknown}', expected dry_run"

# --- From the internet's side ---
if [ -n "$DOMAIN" ]; then
  body=$(curl -s --max-time 15 "https://$DOMAIN/actuator/health" || true)
  echo "$body" | grep -q '"status":"UP"' && pass "https://$DOMAIN/actuator/health says UP (with a valid certificate)" \
    || fail "https://$DOMAIN/actuator/health did not answer UP with a valid certificate"
  code=$(curl -s -o /dev/null --max-time 15 -w '%{http_code}' "http://$DOMAIN/actuator/health" || true)
  [ "$code" = "308" ] || [ "$code" = "301" ] && pass "http:// redirects to https://" || fail "http:// answered $code instead of redirecting"
  code=$(curl -s -o /dev/null --max-time 15 -w '%{http_code}' "https://$DOMAIN/actuator/env" || true)
  [ "$code" = "404" ] && pass "internal pages are hidden" || fail "/actuator/env answered $code, expected 404"
fi

# --- Open ports on the server ---
if ! command -v ss >/dev/null; then
  fail "cannot list open ports: ss is missing (sudo apt install iproute2)"
else
open=$(ss -tlnH 2>/dev/null | awk '{print $4}' | grep -vE '^(127\.|\[::1\]|::1)' | sed -E 's/.*:([0-9]+)$/\1/' | sort -un | tr '\n' ' ')
leaked=$(echo " $open" | grep -oE ' (5432|8000|8080) ' | tr -d ' ' | tr '\n' ' ')
[ -z "$leaked" ] && pass "database, backend and AI service ports are not open (open: ${open:-none})" \
  || fail "these internal ports are open to the network: $leaked"
fi

# --- Server security ---
if command -v ufw >/dev/null; then
  sudo -n ufw status 2>/dev/null | grep -q "Status: active" && pass "firewall (ufw) is on" || fail "firewall (ufw) is not on, or run this with sudo"
else
  fail "ufw is not installed"
fi
sshd_settings=$(sudo -n sshd -T 2>/dev/null || true)
if [ -n "$sshd_settings" ]; then
  echo "$sshd_settings" | grep -qx "passwordauthentication no" && pass "SSH passwords are off (keys only)" || fail "SSH still accepts passwords"
  echo "$sshd_settings" | grep -qx "permitrootlogin no" && pass "SSH root login is off" || fail "SSH root login is allowed"
else
  fail "could not read SSH settings: run this with sudo"
fi
systemctl is-enabled unattended-upgrades >/dev/null 2>&1 && pass "automatic security updates are on" || fail "automatic security updates are off"

# --- Backups ---
[ -f /etc/cron.d/safeherai-backup ] && pass "daily backup is scheduled" || fail "daily backup is not scheduled (/etc/cron.d/safeherai-backup)"
latest=$(sudo -n sh -c 'ls -1t /var/backups/safeherai/safeherai-*.dump 2>/dev/null | head -1' || true)
if [ -n "$latest" ]; then
  age_h=$(( ( $(date +%s) - $(sudo -n stat -c %Y "$latest") ) / 3600 ))
  [ "$age_h" -le 26 ] && pass "newest backup is $age_h hour(s) old" || fail "newest backup is $age_h hours old"
else
  fail "no backup found yet in /var/backups/safeherai"
fi

echo
[ "$fails" -eq 0 ] && echo "All checks passed." || echo "$fails check(s) failed. Send me this output."
exit "$fails"
