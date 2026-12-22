#!/bin/bash
cd "$(dirname "$0")"
echo "[qbit] Stopping qbittorrent and gluetun..."
docker compose stop qbittorrent gluetun
echo "[qbit] Done."
