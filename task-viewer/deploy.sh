#!/usr/bin/env bash
# Deploy task-viewer ke Oracle VPS: atomic releases + symlink switch + rollback.
# Pemakaian:
#   ./deploy.sh             build → rsync release baru → switch → restart → health check
#   ./deploy.sh --rollback  putar symlink ke release sebelumnya → restart → health check
# Syarat: ssh alias `oracle` aktif; unit systemd task-viewer.service sudah ada
# (sekali setup — lihat scripts/vps-setup.sh).
set -euo pipefail

REMOTE=oracle
RDIR=/home/ubuntu/task-viewer
APP_DIR="$(cd "$(dirname "$0")" && pwd)"
TS=$(date +%Y%m%d-%H%M%S)
HEALTH_URL=http://localhost:3004

health_check() {
  for i in 1 2 3 4 5 6 7 8 9 10; do
    if ssh "$REMOTE" "curl -sf -m 5 $HEALTH_URL/version.json" >/dev/null 2>&1; then
      echo "health: OK"
      return 0
    fi
    sleep 1
  done
  echo "health: FAILED — service tidak menjawab" >&2
  return 1
}

if [[ "${1:-}" == "--rollback" ]]; then
  PREV=$(ssh "$REMOTE" "ls -1t $RDIR/releases | sed -n 2p")
  [[ -n "$PREV" ]] || { echo "tidak ada release sebelumnya untuk di-rollback" >&2; exit 1; }
  echo "rollback → release $PREV"
  ssh "$REMOTE" "ln -sfn $RDIR/releases/$PREV $RDIR/current && sudo systemctl restart task-viewer"
  health_check
  echo "rollback selesai — sekarang di $PREV"
  exit 0
fi

cd "$APP_DIR"
echo "== build =="
bun run build

echo "== rsync release $TS =="
ssh "$REMOTE" "mkdir -p $RDIR/releases/$TS"
rsync -az --delete \
  --exclude node_modules --exclude data --exclude .env \
  --exclude tests --exclude .vscode --exclude .git \
  ./ "$REMOTE:$RDIR/releases/$TS/"

echo "== install deps (production) =="
ssh "$REMOTE" "cd $RDIR/releases/$TS && ~/.bun/bin/bun install --production --frozen-lockfile"

echo "== switch symlink + restart =="
ssh "$REMOTE" "ln -sfn $RDIR/releases/$TS $RDIR/current && sudo systemctl restart task-viewer"

health_check

echo "== prune releases lama (sisakan 5) =="
ssh "$REMOTE" "cd $RDIR/releases && ls -1t | tail -n +6 | xargs -r rm -rf"

echo "deploy OK → $TS"
