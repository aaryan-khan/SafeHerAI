#!/usr/bin/env bash
# Daily database backup for the SafeHerAI server. Keeps the newest 7.
# Run by cron (see docs/server-setup.md), or by hand:  sudo bash ~/SafeHerAI/deploy/backup.sh
# Backups contain personal data: they are readable by root only and never leave the server
# unless you copy them yourself.
set -euo pipefail
cd "$(dirname "$0")"

BACKUP_DIR=/var/backups/safeherai
KEEP=7
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

file="$BACKUP_DIR/safeherai-$(date -u +%Y-%m-%dT%H%M%SZ).dump"
umask 077
# Custom format (-Fc): compressed, and restorable with pg_restore.
docker compose -f docker-compose.prod.yml exec -T db \
  sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$file.partial"
mv "$file.partial" "$file"

# Keep only the newest $KEEP backups.
ls -1t "$BACKUP_DIR"/safeherai-*.dump | tail -n +$((KEEP + 1)) | xargs -r rm -f --

echo "Backup written: $file ($(du -h "$file" | cut -f1)). Backups kept: $(ls -1 "$BACKUP_DIR"/safeherai-*.dump | wc -l)"
