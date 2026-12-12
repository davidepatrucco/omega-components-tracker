#!/usr/bin/env bash
# Allineamento dati 1.0 -> 2.0, finché la 2.0 è in prova. Si lancia dal Mac.
# Legge il database della 1.0 (solo lettura) e lo ricopia nel database della 2.0 con le regole di allinea.js.
# Indirizzo della 1.0: URI1 nell'ambiente, oppure la riga commentata MONGO_URI_STAGE di backend/.env.
# ponytail: si lancia dal Mac; diventa notturno sul server quando su Atlas c'è un utente di sola lettura.
set -euo pipefail

SERVER=${SERVER:-ubuntu@v2.omega.intellitude.com}
KEY=${KEY:-$HOME/.ssh/omega-v2.pem}
SSH=(ssh -i "$KEY" -o StrictHostKeyChecking=accept-new "$SERVER")
cd "$(dirname "$0")/../.."   # omega-app

if [ -z "${URI1:-}" ]; then
  URI1=$(grep -E '^# *MONGO_URI_STAGE=' backend/.env | sed -E 's/^# *MONGO_URI_STAGE=//')
fi
export URI1
DB1=$(printf '%s' "$URI1" | sed -E 's#^[^/]*//[^/]*/([^?]*).*#\1#')

docker run --rm -e URI1 mongo:7 sh -c 'mongodump --quiet --uri "$URI1" --excludeCollection=refreshtokens --archive --gzip' \
  | "${SSH[@]}" "cd omega-v2 && docker compose exec -T mongo mongorestore --quiet --archive --gzip --nsFrom '$DB1.*' --nsTo 'omega_allinea.*' --drop"

scp -q -i "$KEY" infra/v2/allinea.js "$SERVER:omega-v2/allinea.js"
"${SSH[@]}" 'cd omega-v2 && docker compose cp allinea.js mongo:/tmp/allinea.js && docker compose exec -T mongo mongosh omega --quiet --file /tmp/allinea.js'

# Cliente e anno delle commesse, ricalcolati dopo la sostituzione (script del ramo tracker-2, se c'è già).
"${SSH[@]}" 'cd omega-v2 && if docker compose exec -T omega_backend test -f scripts/migra-clienti.js; then docker compose exec -T omega_backend node scripts/migra-clienti.js --scrivi; fi'
