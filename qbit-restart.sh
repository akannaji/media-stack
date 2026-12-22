#!/bin/bash
cd "$(dirname "$0")"
echo "[qbit] Restarting gluetun and qbittorrent..."
docker compose stop qbittorrent gluetun
docker compose up -d gluetun
echo "[qbit] Waiting for gluetun to initialize..."
sleep 5
docker compose up -d qbittorrent
echo "[qbit] Done."
