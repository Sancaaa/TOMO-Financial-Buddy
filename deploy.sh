#!/usr/bin/env bash
set -euo pipefail
SHA="${1:?usage: deploy.sh <commit-sha>}"

git fetch --quiet origin
git checkout --quiet --detach "$SHA"

# Back up before the new version touches the database (D-35). The first deploy has no
# running service, so there is nothing to back up yet.
if docker compose ps --status running --services | grep -qx api; then
  if ! docker compose exec -T api python -m scripts.backup; then
    echo "Backup failed: deploy stopped, nothing was restarted." >&2
    exit 1
  fi
else
  echo "api is not running (first deploy?): skipping the pre-deploy backup."
fi

docker compose up -d --build --remove-orphans

for _ in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:8737/health >/dev/null; then echo "Deployed $SHA"; exit 0; fi
  sleep 2
done
docker compose logs --tail 100 api
exit 1