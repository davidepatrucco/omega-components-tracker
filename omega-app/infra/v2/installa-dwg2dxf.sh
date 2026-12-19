#!/usr/bin/env bash
# Compila il convertitore DWG -> DXF (LibreDWG) sul server della 2.0 e lo mette in ~/omega-v2/bin/dwg2dxf,
# da dove il programma della 2.0 lo usa (vedi docker-compose.v2.yml). Da rifare solo per cambiare versione.
# Sul server, non sul Mac: lì il server è della stessa architettura e la compilazione è molto più veloce.
set -euo pipefail

SERVER=${SERVER:-ubuntu@v2.omega.intellitude.com}
KEY=${KEY:-$HOME/.ssh/omega-v2.pem}
cd "$(dirname "$0")"

ssh -i "$KEY" "$SERVER" 'mkdir -p omega-v2/dwg2dxf-build omega-v2/bin'
scp -q -i "$KEY" dwg2dxf/Dockerfile "$SERVER:omega-v2/dwg2dxf-build/Dockerfile"
ssh -i "$KEY" "$SERVER" 'cd omega-v2/dwg2dxf-build \
  && docker build -t omega-dwg2dxf . > build.log 2>&1 \
  && id=$(docker create omega-dwg2dxf /dwg2dxf) \
  && docker cp "$id:/dwg2dxf" ../bin/dwg2dxf.nuovo && docker rm "$id" >/dev/null \
  && chmod 755 ../bin/dwg2dxf.nuovo && mv ../bin/dwg2dxf.nuovo ../bin/dwg2dxf \
  && docker image rm omega-dwg2dxf >/dev/null && docker builder prune -f >/dev/null \
  && ls -la ../bin/dwg2dxf'
