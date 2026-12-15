#!/usr/bin/env bash
# Run on the server (Ubuntu, e.g. Oracle Cloud's free Ampere A1). First run sets everything up;
# later runs apply updates (new migrations, new build) and keep all data and secrets.
# Usage: bash climb/deploy/server.sh climb-you.duckdns.org you@example.com
# Sign-up closes by itself once your account exists (any later run). To force it: CLOSE_SIGNUP=1.
set -euo pipefail
DOMAIN=${1:?Usage: bash climb/deploy/server.sh <domain> <email>}
EMAIL=${2:?Usage: bash climb/deploy/server.sh <domain> <email>}
APP=$HOME/climb SB=$HOME/supabase
say() { printf '\n== %s\n' "$*"; }

mem=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
if [ "$mem" -lt 3500 ]; then
  echo "This server has ${mem} MB of memory; the database needs about 4 GB. Use an Ampere A1 shape with 4 GB or more."
  exit 1
fi
# 2 GB of swap so a build on a small (1 OCPU / 6 GB) server can't run out of memory.
if ! swapon --show | grep -q /swapfile; then
  [ -f /swapfile ] || { sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile >/dev/null; }
  sudo swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi
[ -d "$APP/supabase/migrations" ] || { echo "No app in $APP. Run deploy/upload.sh on the Mac first."; exit 1; }

say "Opening ports 80 and 443 in the server firewall"
# Oracle's Ubuntu images reject everything but SSH in iptables, on top of the cloud security list.
for rule in "tcp 80" "tcp 443" "udp 443"; do
  set -- $rule
  sudo iptables -C INPUT -p "$1" --dport "$2" -j ACCEPT 2>/dev/null || sudo iptables -I INPUT 1 -p "$1" --dport "$2" -j ACCEPT
done
if command -v netfilter-persistent >/dev/null; then sudo netfilter-persistent save >/dev/null 2>&1 || true; fi

if [ ! -f "$SB/.env" ]; then
  say "Installing Docker and self-hosted Supabase (several minutes)"
  curl -fsSL https://raw.githubusercontent.com/supabase/supabase/master/docker/setup.sh -o /tmp/supabase-setup.sh
  (cd "$HOME" && sh /tmp/supabase-setup.sh -y --project-dir supabase)
fi
DOCKER=docker; docker info >/dev/null 2>&1 || DOCKER="sudo docker"   # docker group needs a re-login
dc() { (cd "$SB" && $DOCKER compose "$@"); }
dcrun() { dc run --rm -T --no-deps -u "$(id -u):$(id -g)" -e HOME=/tmp climb "$@"; }
dbq() { dc exec -T db psql -U postgres -h localhost -d postgres -v ON_ERROR_STOP=1 -q "$@"; }
val() { grep "^$1=" "$SB/.env" | head -n1 | cut -d= -f2-; }
setenv() { if grep -q "^$1=" "$SB/.env"; then sed -i "s|^$1=.*|$1=$2|" "$SB/.env"; else echo "$1=$2" >> "$SB/.env"; fi; }

say "Configuring Supabase for https://$DOMAIN"
setenv SUPABASE_PUBLIC_URL "https://$DOMAIN"
setenv API_EXTERNAL_URL "https://$DOMAIN/auth/v1"
setenv SITE_URL "https://$DOMAIN"
setenv PROXY_DOMAIN "$DOMAIN"
setenv ENABLE_EMAIL_AUTOCONFIRM true   # there is no mail server, so new accounts work straight away
setenv COMPOSE_FILE "docker-compose.yml:../climb/deploy/docker-compose.climb.yml"

say "Starting the database"
dc up -d $(dc config --services | grep -vxE 'climb|caddy')
until dbq -tAc "select to_regclass('auth.users')" 2>/dev/null | grep -q users; do sleep 3; done

# Personal app: once one account exists, nobody else can sign up.
if [ -n "${CLOSE_SIGNUP:-}" ] || [ "$(dbq -tAc 'select count(*) from auth.users')" -gt 0 ]; then
  CLOSE_SIGNUP=1; setenv DISABLE_SIGNUP true
fi

say "Applying database migrations"
dbq -c "create schema if not exists climb_deploy; create table if not exists climb_deploy.applied (name text primary key, at timestamptz not null default now());"
for f in "$APP"/supabase/migrations/*.sql; do
  n=$(basename "$f")
  if [ -z "$(dbq -tAc "select 1 from climb_deploy.applied where name = '$n'")" ]; then
    echo "  $n"
    { cat "$f"; printf "\ninsert into climb_deploy.applied (name) values ('%s');\n" "$n"; } | dbq -1
  fi
done

say "Installing the app's packages"
dcrun npm ci --include=dev --no-audit --no-fund --loglevel=error

say "Writing the app's settings"
old() { if [ -f "$APP/.env.production" ]; then grep "^$1=" "$APP/.env.production" | cut -d= -f2- || true; fi; }
CRON=$(old CRON_SECRET); [ -n "$CRON" ] || CRON=$(openssl rand -hex 32)
VPUB=$(old NEXT_PUBLIC_VAPID_PUBLIC_KEY) VPRIV=$(old VAPID_PRIVATE_KEY)
if [ -z "$VPUB" ]; then   # keep the same keys on updates, or every phone has to turn reminders on again
  read -r VPUB VPRIV < <(dcrun node -e "const k=require('web-push').generateVAPIDKeys(); console.log(k.publicKey, k.privateKey)")
fi
(
  umask 077
  cat > "$APP/.env.production" <<EOF
NEXT_PUBLIC_SUPABASE_URL=https://$DOMAIN
NEXT_PUBLIC_SUPABASE_ANON_KEY=$(val ANON_KEY)
SUPABASE_SERVICE_ROLE_KEY=$(val SERVICE_ROLE_KEY)
NEXT_PUBLIC_VAPID_PUBLIC_KEY=$VPUB
VAPID_PRIVATE_KEY=$VPRIV
VAPID_SUBJECT=mailto:$EMAIL
CRON_SECRET=$CRON
EOF
  if [ -f "$APP/.env.ai" ]; then cat "$APP/.env.ai" >> "$APP/.env.production"; fi
)

say "Pointing the reminder cron at the app"
dbq <<SQL
do \$\$ declare u uuid; s uuid; begin
  select id into u from vault.decrypted_secrets where name = 'climb_tick_url';
  select id into s from vault.decrypted_secrets where name = 'climb_cron_secret';
  if u is null then perform vault.create_secret('https://$DOMAIN/api/push/tick', 'climb_tick_url');
  else perform vault.update_secret(u, 'https://$DOMAIN/api/push/tick'); end if;
  if s is null then perform vault.create_secret('$CRON', 'climb_cron_secret');
  else perform vault.update_secret(s, '$CRON'); end if;
end \$\$;
SQL

say "Building the app (a few minutes)"
dcrun npm run build

say "Starting the app and HTTPS"
dc up -d
dc restart climb >/dev/null   # pick up the new build when it was already running

say "Nightly backup at 03:00 to ~/backups (last 14 days kept)"
mkdir -p "$HOME/backups"
job="0 3 * * * cd $SB && docker compose exec -T db pg_dump -U supabase_admin -h localhost -d postgres | gzip > $HOME/backups/climb-\$(date +\%F).sql.gz && find $HOME/backups -name 'climb-*.sql.gz' -mtime +14 -delete # climb-backup"
(crontab -l 2>/dev/null | grep -v 'climb-backup' || true; echo "$job") | crontab -

say "Waiting for https://$DOMAIN"
for _ in $(seq 60); do
  if curl -fsS -o /dev/null "https://$DOMAIN/login"; then
    echo "Climb is live at https://$DOMAIN"
    echo "Open it in Safari on the iPhone, sign up, then Share > Add to Home Screen."
    [ -n "${CLOSE_SIGNUP:-}" ] || echo "After you sign up, run this script once more: it then closes sign-ups."
    exit 0
  fi
  sleep 5
done
echo "Not reachable yet. Check: the domain points at this server's public IP, ports 80/443 are open in the"
echo "Oracle security list, and the logs:  cd ~/supabase && $DOCKER compose logs caddy climb"
exit 1
