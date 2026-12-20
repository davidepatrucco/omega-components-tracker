#!/usr/bin/env bash
# Allineamento dati 1.0 -> 2.0, finché la 2.0 è in prova. Si lancia dal Mac.
# Legge il database della 1.0 (solo lettura) e lo ricopia nel database della 2.0 (Atlas omega-noprod,
# database omega-v2-dev) con le regole di allinea.js.
# Indirizzo della 1.0: URI1, oppure la riga commentata MONGO_URI_STAGE di backend/.env.
# Indirizzo della 2.0: URI2 (senza nome del database), oppure il segreto AWS omega/dev/contact_db_user.
# ponytail: si lancia dal Mac; diventa notturno sul server quando su Atlas c'è un utente di sola lettura per la 1.0.
set -euo pipefail

SERVER=${SERVER:-ubuntu@v2.omega.intellitude.com}
KEY=${KEY:-$HOME/.ssh/omega-v2.pem}
DB_2=${DB_2:-omega-v2-dev}
DB_COPIA=$DB_2-allinea
cd "$(dirname "$0")/../.."   # omega-app

URI1=${URI1:-$(grep -E '^# *MONGO_URI_STAGE=' backend/.env | sed -E 's/^# *MONGO_URI_STAGE=//')}
URI2=${URI2:-$(aws secretsmanager get-secret-value --region eu-west-1 --secret-id omega/dev/contact_db_user --query SecretString --output text)}
DB1=$(printf '%s' "$URI1" | sed -E 's#^[^/]*//[^/]*/([^?]*).*#\1#')
export URI1 URI2 DB1 DB_2 DB_COPIA

# Protezione: si scrive solo nel gruppo Atlas della 2.0, mai in quello della 1.0.
host() { printf '%s' "$1" | sed -E 's#^[^/]*//([^@/]*@)?([^/?]*).*#\2#'; }
if [ "$(host "$URI1")" = "$(host "$URI2")" ] || [ "$(host "$URI2")" != "omega-noprod.py4ydh1.mongodb.net" ]; then
  echo "FERMO: la destinazione ($(host "$URI2")) non è il gruppo Atlas della 2.0. Niente modificato." >&2
  exit 1
fi

# Copia della 1.0 in un database temporaneo accanto a quello della 2.0, poi le regole di allinea.js.
docker run --rm -e URI1 -e URI2 -e DB1 -e DB_COPIA mongo:7 sh -c \
  'mongodump --quiet --uri "$URI1" --excludeCollection=refreshtokens --archive --gzip \
   | mongorestore --quiet --uri "$URI2" --archive --gzip --nsFrom "$DB1.*" --nsTo "$DB_COPIA.*" --drop'
docker run --rm -e URI2 -e DB_2 -e DB_COPIA -v "$PWD/infra/v2:/script:ro" mongo:7 \
  sh -c 'mongosh "$URI2/$DB_2" --quiet --file /script/allinea.js'

# Cliente e anno delle commesse, ricalcolati dopo la sostituzione (il programma della 2.0 ha già l'indirizzo giusto).
ssh -i "$KEY" -o StrictHostKeyChecking=accept-new "$SERVER" \
  'cd omega-v2 && docker compose exec -T omega_backend node scripts/migra-clienti.js --scrivi'
