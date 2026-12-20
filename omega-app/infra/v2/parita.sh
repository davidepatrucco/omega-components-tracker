#!/usr/bin/env bash
# Controllo di parità 1.0 (ramo main) / 2.0 (ramo tracker-2), tutto sul Mac. Da lanciare prima di ogni rilascio della 2.0.
# Avvia i due programmi su due copie degli stessi dati (presi dal database della 2.0 su Atlas, sola lettura)
# e confronta risposte e cambi di stato con parita.js. Non tocca né la produzione né il server della 2.0.
set -euo pipefail

cd "$(dirname "$0")/../.."   # omega-app
APP=$PWD
RADICE=$(git rev-parse --show-toplevel)
TMP=$(mktemp -d)
PID1= PID2=

fine() {
  for p in $PID1 $PID2; do kill "$p" 2>/dev/null || true; wait "$p" 2>/dev/null || true; done
  docker rm -f omega-parita >/dev/null 2>&1 || true
  git -C "$RADICE" worktree remove --force "$TMP/main" >/dev/null 2>&1 || true
  rm -rf "$TMP"
}
trap fine EXIT

# Codice della 1.0: il ramo main in una cartella a parte (le dipendenze della 2.0 contengono tutte quelle della 1.0).
git -C "$RADICE" worktree add --detach "$TMP/main" main >/dev/null 2>&1
ln -s "$APP/backend/node_modules" "$TMP/main/omega-app/backend/node_modules"

# Due copie degli stessi dati.
docker run -d --name omega-parita -p 127.0.0.1:27019:27017 mongo:7 >/dev/null
sleep 4
URI2=${URI2:-$(aws secretsmanager get-secret-value --region eu-west-1 --secret-id omega/dev/contact_db_user --query SecretString --output text)}
DB_2=${DB_2:-omega-v2-dev}
export URI2 DB_2
docker run --rm -e URI2 -e DB_2 mongo:7 sh -c 'mongodump --quiet --uri "$URI2/$DB_2" --archive --gzip' > "$TMP/dati.gz"
for n in 1 2; do
  docker exec -i omega-parita mongorestore --quiet --archive --gzip --nsFrom "$DB_2.*" --nsTo "omega_p$n.*" < "$TMP/dati.gz"
done
UTENTE_ID=$(docker exec omega-parita mongosh omega_p1 --quiet --eval 'print(db.users.findOne({profilo:"ADMIN"})._id.toString())')

SEGRETO=parita-$RANDOM
avvia() { # cartella backend, porta, database
  (cd "$1" && MONGO_URI="mongodb://127.0.0.1:27019/$3" PORT="$2" JWT_ACCESS_SECRET=$SEGRETO JWT_REFRESH_SECRET=$SEGRETO-r \
    AZURE_STORAGE_ACCOUNT= AZURE_STORAGE_KEY= AZURE_FILE_SHARE= FILES_DIR="$TMP/files" exec node server.js > "$TMP/log-$2.txt" 2>&1) &
}
avvia "$TMP/main/omega-app/backend" 4101 omega_p1; PID1=$!
avvia "$APP/backend" 4102 omega_p2; PID2=$!
for p in 4101 4102; do
  for _ in $(seq 1 40); do grep -q listening "$TMP/log-$p.txt" 2>/dev/null && break; sleep 0.5; done
  grep -q listening "$TMP/log-$p.txt" || { echo "programma sulla porta $p non partito:"; tail -5 "$TMP/log-$p.txt"; exit 2; }
done

BASE1=http://127.0.0.1:4101 BASE2=http://127.0.0.1:4102 UTENTE_ID=$UTENTE_ID JWT_ACCESS_SECRET=$SEGRETO \
  BACKEND_DIR="$APP/backend" node infra/v2/parita.js
