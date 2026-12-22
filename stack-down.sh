#!/bin/bash
cd "$(dirname "$0")"
echo "[stack] Bringing down all services..."
docker compose down
echo "[stack] Done."
