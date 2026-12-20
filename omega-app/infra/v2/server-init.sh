#!/bin/sh
# Prima accensione del server omega-v2 (Ubuntu 24.04, passato come "user data" a Lightsail).
# Installa Docker, aggiunge 2 GB di memoria di scorta su disco e genera le chiavi segrete sul server:
# le chiavi non passano dal Mac e non finiscono nelle immagini.
# Lightsail lo esegue con sh, non con bash: niente opzioni solo bash (pipefail, array).
# Per rilanciarlo a mano: ssh ... 'sudo sh -s' < infra/v2/server-init.sh
set -eu

apt-get update
apt-get install -y docker.io docker-compose-v2
systemctl enable --now docker
usermod -aG docker ubuntu

if [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

install -d -o ubuntu -g ubuntu /home/ubuntu/omega-v2
ENVF=/home/ubuntu/omega-v2/.env
if [ ! -f "$ENVF" ]; then
  printf 'JWT_ACCESS_SECRET=%s\nJWT_REFRESH_SECRET=%s\n' "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > "$ENVF"
  chown ubuntu:ubuntu "$ENVF"
  chmod 600 "$ENVF"
fi
