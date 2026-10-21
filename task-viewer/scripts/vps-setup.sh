#!/usr/bin/env bash
# One-time VPS setup untuk task-viewer fase-1 (systemd + .env + backup cron).
# Dijalankan SEKALI di VPS (via sudo di bagian yang butuh). Idempoten.
set -euo pipefail

RDIR=/home/ubuntu/task-viewer
BUN=/home/ubuntu/.bun/bin/bun

# 1) .env — kredensial service + port + path DB (di luar releases, tak ikut rsync)
if [[ ! -f $RDIR/.env ]]; then
  cat > $RDIR/.env <<'EOF'
PORT=3004
TM_BASE=https://taskmanager.minipc.sismedika.biz.id
TM_SERVICE_USER=rajif
TM_SERVICE_PASSWORD=REPLACE_ME
DB_PATH=/home/ubuntu/task-viewer/data/task-mgr.db
EOF
  chmod 600 $RDIR/.env
  echo "CREATED $RDIR/.env — ISI TM_SERVICE_PASSWORD lalu jalankan ulang bagian verify"
fi

# 2) unit systemd
sudo tee /etc/systemd/system/task-viewer.service > /dev/null <<EOF
[Unit]
Description=Task Viewer app (bun + express, port 3004)
After=network.target

[Service]
Type=simple
User=ubuntu
WorkingDirectory=/home/ubuntu/task-viewer/current
EnvironmentFile=/home/ubuntu/task-viewer/.env
ExecStart=$BUN server/index.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable task-viewer

# 3) backup harian SQLite (VACUUM INTO via bun — tanpa dependensi sqlite3 CLI)
cat > $RDIR/backup-db.sh <<EOF
#!/usr/bin/env bash
set -euo pipefail
DB=$RDIR/data/task-mgr.db
OUT=/home/ubuntu/task-viewer-backups
mkdir -p "\$OUT"
T="\$OUT/task-mgr-\$(date +%F).db"
rm -f "\$T"
$BUN -e "import { Database } from 'bun:sqlite'; const db = new Database('\$DB'); db.run(\"VACUUM INTO '\$T'\")"
find "\$OUT" -name 'task-mgr-*.db' -mtime +14 -delete
EOF
chmod +x $RDIR/backup-db.sh
( crontab -l 2>/dev/null | grep -v backup-db.sh ; echo "17 2 * * * $RDIR/backup-db.sh >> /tmp/tv-backup.log 2>&1" ) | crontab -

# 4) hentikan proses nohup lama (pola anchored — jangan bunuh shell sendiri)
pkill -f "^$BUN proxy.js" 2>/dev/null || true
sleep 1

# 5) rapikan sisa layout lama (biar tak membingungkan; data/ + .env tetap)
mkdir -p $RDIR/legacy-pre-systemd
mv -f $RDIR/proxy.js $RDIR/dist $RDIR/index.html $RDIR/favicon.ico $RDIR/version.json $RDIR/legacy-pre-systemd/ 2>/dev/null || true

echo "setup selesai. Jalankan task-viewer/deploy.sh dari laptop untuk release pertama."
