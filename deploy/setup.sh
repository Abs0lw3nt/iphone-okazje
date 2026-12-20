#!/usr/bin/env bash
# Instalacja iPhone Okazje na świeżym serwerze Ubuntu 24.04 (VPS / Oracle Cloud Free, x86 lub ARM).
# Uruchom jako root:
#   curl -fsSL https://raw.githubusercontent.com/Abs0lw3nt/iphone-okazje/main/deploy/setup.sh | bash
# Na końcu wypisze link (https://<IP>.sslip.io) i hasło do aplikacji.
set -euo pipefail

REPO="https://github.com/Abs0lw3nt/iphone-okazje.git"
APP_DIR="/opt/iphone-okazje"
DATA_DIR="/var/lib/iphone-okazje"
ENV_FILE="/etc/iphone-okazje.env"
export DEBIAN_FRONTEND=noninteractive

echo "==> Pakiety systemowe"
apt-get update -y
apt-get install -y curl git ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https

echo "==> Swap (Chromium lubi pamięć)"
if [ "$(free -m | awk '/Mem:/{print $2}')" -lt 3000 ] && ! swapon --show | grep -q swapfile; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

echo "==> Node.js 22"
if ! command -v node >/dev/null || [ "$(node -v | cut -d. -f1 | tr -d v)" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

echo "==> Użytkownik i kod aplikacji"
id okazje >/dev/null 2>&1 || useradd --system --create-home --home-dir /home/okazje --shell /usr/sbin/nologin okazje
if [ -d "$APP_DIR/.git" ]; then git -C "$APP_DIR" pull --ff-only; else git clone "$REPO" "$APP_DIR"; fi
mkdir -p "$DATA_DIR"
chown -R okazje:okazje "$APP_DIR" "$DATA_DIR"
cd "$APP_DIR"
sudo -u okazje npm install --omit=dev --no-audit --no-fund
sudo -u okazje npm install --no-save --no-audit --no-fund playwright

echo "==> Chromium (Playwright)"
npx --yes playwright install-deps chromium
sudo -u okazje HOME=/home/okazje npx playwright install chromium

echo "==> Hasło do aplikacji"
if [ ! -f "$ENV_FILE" ]; then
  PASS="$(tr -dc 'A-Za-z0-9' </dev/urandom | head -c 12)"
  printf 'APP_PASSWORD=%s\nPORT=8080\nHOST=127.0.0.1\nDATA_DIR=%s\n' "$PASS" "$DATA_DIR" > "$ENV_FILE"
  chmod 600 "$ENV_FILE"
fi

echo "==> Usługa systemd (działa 24/7, sama wstaje po restarcie)"
cat > /etc/systemd/system/iphone-okazje.service <<EOF
[Unit]
Description=iPhone Okazje
After=network-online.target
Wants=network-online.target

[Service]
User=okazje
WorkingDirectory=$APP_DIR
EnvironmentFile=$ENV_FILE
Environment=HOME=/home/okazje
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=10
MemoryMax=1800M

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now iphone-okazje
systemctl restart iphone-okazje

echo "==> HTTPS (Caddy + darmowy certyfikat dla <IP>.sslip.io)"
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y && apt-get install -y caddy
fi
IP="$(curl -4 -fsS https://api.ipify.org || hostname -I | awk '{print $1}')"
DOMAIN="${DOMAIN:-$(echo "$IP" | tr '.' '-').sslip.io}"
cat > /etc/caddy/Caddyfile <<EOF
$DOMAIN {
  encode gzip
  reverse_proxy 127.0.0.1:8080 {
    flush_interval -1
  }
}
EOF
systemctl reload caddy || systemctl restart caddy

echo "==> Zapora: porty 22, 80, 443"
if command -v ufw >/dev/null && ufw status | grep -q active; then ufw allow 22 && ufw allow 80 && ufw allow 443; fi
# obrazy Oracle Cloud mają własne reguły iptables blokujące ruch
if iptables -S INPUT 2>/dev/null | grep -q REJECT; then
  for p in 80 443; do iptables -C INPUT -p tcp --dport $p -j ACCEPT 2>/dev/null || iptables -I INPUT 5 -p tcp --dport $p -j ACCEPT; done
  command -v netfilter-persistent >/dev/null && netfilter-persistent save || true
fi

sleep 3
echo
echo "================================================================"
echo " Gotowe!  Link:  https://$DOMAIN"
echo " Hasło:   $(grep APP_PASSWORD "$ENV_FILE" | cut -d= -f2)"
echo " Status:  systemctl status iphone-okazje   |   logi: journalctl -u iphone-okazje -f"
echo " Aktualizacja: ponownie uruchom ten skrypt"
echo "================================================================"
