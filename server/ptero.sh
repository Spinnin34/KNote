#!/usr/bin/env bash
# The Egg already cloned, installed and built the initial revision.
set -euo pipefail
branch="${GIT_BRANCH:-main}"
git check-ref-format --branch "$branch" >/dev/null
export GIT_TERMINAL_PROMPT=0
env_file=/home/container/.env

bun --env-file="$env_file" server/start.ts &
app=$!
stop_app() {
  kill -TERM "$app" 2>/dev/null || true
  wait "$app" || true
}
trap 'stop_app; exit 0' INT TERM
sleep 1
kill -0 "$app"
bun -e 'const r = await fetch("http://127.0.0.1:" + process.env.SERVER_PORT + "/healthz"); if (!r.ok || (await r.json()).service !== "KNote") process.exit(1)'
echo "KNote HTTP OK $(git rev-parse --short HEAD)"
while kill -0 "$app" 2>/dev/null; do
  for ((i=0; i<60; i++)); do
    sleep 1
    kill -0 "$app" 2>/dev/null || { wait "$app"; exit 1; }
  done
  if ! ref=$(timeout 20 git ls-remote --exit-code origin "refs/heads/$branch"); then
    echo "GitHub unavailable, retrying in one minute."
    continue
  fi
  current=$(git rev-parse HEAD)
  [[ "${ref%%[[:space:]]*}" != "$current" ]] || continue
  git fetch --no-tags --depth=1 origin "refs/heads/$branch" || continue
  next=$(git rev-parse FETCH_HEAD)
  [[ "$current" != "$next" ]] || continue
  echo "Preparing KNote $next"
  # Keep serving the previous build until the new checkout builds successfully.
  temp=$(mktemp -d /home/container/.knote-build.XXXXXXXX)
  if git archive "$next" | tar -x -C "$temp" &&
     (cd "$temp" && unset NODE_ENV && bun install --frozen-lockfile && bun --bun run build); then
    stop_app
    git checkout -B "$branch" "$next"
    mkdir "$temp/previous"
    mv dist node_modules "$temp/previous/"
    mv "$temp/dist" "$temp/node_modules" .
    rm -rf -- "$temp"
    exec bash server/ptero.sh
  fi
  rm -rf -- "$temp"
  echo "Build failed, keeping the previous version."
done
wait "$app"
