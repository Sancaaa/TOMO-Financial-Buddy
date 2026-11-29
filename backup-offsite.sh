#!/usr/bin/env bash
# Nightly, from cron on the home server (see docs/deploy.md): back up inside the
# container, mirror the backups to a host folder, rsync them to the VPS over Tailscale.
# Required: OFFSITE_HOST (the VPS's Tailscale name), OFFSITE_USER, OFFSITE_DIR.
set -euo pipefail

cd "$(dirname "$0")"
: "${OFFSITE_HOST:?set OFFSITE_HOST to the VPS Tailscale name}"
: "${OFFSITE_USER:?set OFFSITE_USER}"
: "${OFFSITE_DIR:?set OFFSITE_DIR}"
# A fixed folder, not a setting: it is mirrored with --delete, so pointing it at a
# folder that holds other files would delete them.
HOST_BACKUP_DIR="$HOME/tomo-backups"

docker compose exec -T api python -m scripts.backup

# Copy out of the container into a fresh temp folder first, then mirror it: the
# container already rotated, and nothing outside these two folders is touched.
STAGING="$(mktemp -d)"
trap 'rm -rf "$STAGING"' EXIT
docker compose cp "api:/data/backups/." "$STAGING"
mkdir -p "$HOST_BACKUP_DIR"
rsync -a --delete --exclude '.*.tmp' "$STAGING/" "$HOST_BACKUP_DIR/"

# --delete: the VPS keeps exactly what the container keeps (14 daily + 6 monthly).
rsync -a --delete --exclude '.*.tmp' -e "ssh -o BatchMode=yes" \
  "$HOST_BACKUP_DIR/" "$OFFSITE_USER@$OFFSITE_HOST:$OFFSITE_DIR/"
echo "Offsite backup done."
