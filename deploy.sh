#!/usr/bin/env bash
set -euo pipefail
SHA="${1:?usage: deploy.sh <commit-sha>}"

git fetch --quiet origin
git checkout --quiet --detach "$SHA"     # exactly the commit that passed the tests

docker compose up -d --build --remove-orphans

for _ in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:8737/health >/dev/null; then echo "Deployed $SHA"; exit 0; fi
  sleep 2
done
docker compose logs --tail 100 api
exit 1