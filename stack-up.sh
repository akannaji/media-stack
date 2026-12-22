#!/bin/bash
cd "$(dirname "$0")"
echo "[stack] Bringing up all services..."
docker compose up -d
echo "[stack] Done."
