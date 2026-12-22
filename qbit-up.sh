#!/bin/bash
cd "$(dirname "$0")"
echo "[qbit] Starting gluetun..."
docker compose up -d gluetun
echo "[qbit] Waiting for gluetun to initialize..."
sleep 5
echo "[qbit] Starting qbittorrent..."
docker compose up -d qbittorrent
echo "[qbit] Done."
