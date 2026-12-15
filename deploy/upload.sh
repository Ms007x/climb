#!/bin/sh
# Run on the Mac. Sends the app to the server; safe to run again for every update.
# Usage: sh deploy/upload.sh ubuntu@SERVER_IP [path/to/ssh-key]
set -e
[ -n "$1" ] || { echo "Usage: sh deploy/upload.sh ubuntu@SERVER_IP [path/to/ssh-key]"; exit 1; }
cd "$(dirname "$0")/.."
SSH="ssh${2:+ -i $2}"

# Settings files stay out: .env.local only fits this Mac, and the server keeps its own .env.production.
rsync -az --delete -e "$SSH" \
  --exclude node_modules --exclude .next --exclude out --exclude ios --exclude '.env*' --exclude tsconfig.tsbuildinfo --exclude e2e/shots \
  ./ "$1:climb/"

# The AI keys are the one thing the server needs from this Mac's settings.
grep -E '^(AI_|GEMINI_|MISTRAL_)' .env.local | $SSH "$1" 'umask 077; cat > climb/.env.ai'

# Copy the server's nightly backups here, so the data survives even if the server is lost.
$SSH "$1" 'mkdir -p backups'
mkdir -p "$HOME/climb-backups"
rsync -az -e "$SSH" "$1:backups/" "$HOME/climb-backups/"
echo "Backups copied to ~/climb-backups ($(ls "$HOME/climb-backups" | wc -l | tr -d ' ') files)"

echo "Uploaded. On the server run:  bash climb/deploy/server.sh YOUR-DOMAIN YOUR-EMAIL"
