#!/bin/sh
# Static bundle for the iOS/Mac app. The app can't reach 127.0.0.1 on a phone, so it uses
# NATIVE_SUPABASE_URL (from .env.local) when set: your Mac's .local name, or your cloud project URL.
# With a cloud project, also set NATIVE_SUPABASE_ANON_KEY to its anon key.
set -e
cd "$(dirname "$0")/.."
U=$(grep '^NATIVE_SUPABASE_URL=' .env.local 2>/dev/null | cut -d= -f2-)
[ -n "$U" ] && export NEXT_PUBLIC_SUPABASE_URL="$U"
K=$(grep '^NATIVE_SUPABASE_ANON_KEY=' .env.local 2>/dev/null | cut -d= -f2-)
[ -n "$K" ] && export NEXT_PUBLIC_SUPABASE_ANON_KEY="$K"
# The coach, the AI features, meal photos and quizzes need the server: NATIVE_API_URL is where it runs, like https://your-app.example or http://your-mac.local:3000.
S=$(grep '^NATIVE_API_URL=' .env.local 2>/dev/null | cut -d= -f2-)
export NEXT_PUBLIC_API_URL="${S%/}"
[ -n "$S" ] || echo "NATIVE_API_URL is not set in .env.local: the coach and other AI features will say so in this build."
NATIVE=1 npx next build
npx cap sync ios
