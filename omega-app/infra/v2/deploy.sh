#!/usr/bin/env bash
# Rilascio di Omega Tracker 2.0 dal Mac verso il server omega-v2 (account AWS Bifa).
# Non usa GitHub né il deposito immagini della produzione: la 1.0 su Lightsail non viene toccata.
# ponytail: rilascio a mano dal Mac; automazione GitHub sul ramo tracker-2 se diventa frequente.
set -euo pipefail

SERVER=${SERVER:-ubuntu@v2.omega.intellitude.com}
KEY=${KEY:-$HOME/.ssh/omega-v2.pem}
SSH=(ssh -i "$KEY" -o StrictHostKeyChecking=accept-new "$SERVER")

cd "$(dirname "$0")/../.."   # omega-app

# Sul server della 2.0 va solo il codice della 2.0.
RAMO=$(git rev-parse --abbrev-ref HEAD)
if [ "$RAMO" != "tracker-2" ]; then
  echo "FERMO: il ramo attivo è \"$RAMO\". La 2.0 si rilascia solo dal ramo tracker-2." >&2
  exit 1
fi

docker buildx build --platform linux/amd64 -f backend/Dockerfile -t omega-v2-backend:latest --load .
docker buildx build --platform linux/amd64 --build-arg VITE_API_URL=https://v2.omega.intellitude.com \
  -t omega-v2-frontend:latest --load frontend

# Controllo: nessun file .env dentro l'immagine del programma.
if docker run --rm --entrypoint sh omega-v2-backend:latest -c 'ls -a /app' | grep -q '^\.env'; then
  echo "ERRORE: .env dentro l'immagine, rilascio fermato" >&2
  exit 1
fi

docker save omega-v2-backend:latest omega-v2-frontend:latest | gzip | "${SSH[@]}" 'gunzip | docker load'
scp -i "$KEY" infra/v2/docker-compose.v2.yml "$SERVER:omega-v2/docker-compose.yml"
"${SSH[@]}" 'cd omega-v2 && docker compose up -d --remove-orphans && docker image prune -f'
