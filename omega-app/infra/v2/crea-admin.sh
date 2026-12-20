#!/usr/bin/env bash
# Crea (o aggiorna) un utente amministratore nella 2.0 (https://omega.bifa.digital).
# Nome e password si scrivono qui nel terminale: la password non viene mostrata e non finisce in file o comandi.
# Usare un nome che non esiste nella 1.0: gli utenti della 1.0 vengono ricopiati dall'allineamento.
set -euo pipefail

SERVER=${SERVER:-ubuntu@v2.omega.intellitude.com}
KEY=${KEY:-$HOME/.ssh/omega-v2.pem}
cd "$(dirname "$0")"

NOME=${1:-}
[ -n "$NOME" ] || read -rp "Nome utente: " NOME
read -rsp "Password per $NOME: " P1; echo
if [ -t 0 ]; then read -rsp "Ripeti la password: " P2; echo; else P2=$P1; fi
[ "$P1" = "$P2" ] || { echo "Le password non coincidono." >&2; exit 1; }
[ ${#P1} -ge 10 ] || { echo "La password deve avere almeno 10 caratteri." >&2; exit 1; }

scp -q -i "$KEY" crea-admin.js "$SERVER:omega-v2/crea-admin.js"
printf '%s\n%s\n' "$NOME" "$P1" | ssh -i "$KEY" "$SERVER" \
  'cd omega-v2 && docker compose cp crea-admin.js omega_backend:/app/scripts/crea-admin.js >/dev/null 2>&1 && docker compose exec -T omega_backend node scripts/crea-admin.js'
