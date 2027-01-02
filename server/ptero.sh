#!/usr/bin/env bash
# The Egg already cloned, installed and built the initial revision.
# From then on a new revision only takes over once its tests have passed, it has been built and it has answered
# on a port of its own. If it still fails in its place, the previous one comes back.
set -euo pipefail
branch="${GIT_BRANCH:-main}"
git check-ref-format --branch "$branch" >/dev/null
export GIT_TERMINAL_PROMPT=0
home="${KNOTE_HOME:-/home/container}"
env_file="$home/.env"
poll="${KNOTE_POLL_SECONDS:-60}"
# Files of earlier builds, for the tabs that were already open.
export KNOTE_RETIRED_ASSETS="$home/.knote-assets"
retired_days=7

# Left by the revision that gave way to this one, or by the one that had to be undone.
previous="${KNOTE_PREVIOUS:-}"
rejected="${KNOTE_REJECTED:-}"
unset KNOTE_PREVIOUS KNOTE_REJECTED

app=''
trial=''
stop() {
  [[ -n "$1" ]] || return 0
  kill -TERM "$1" 2>/dev/null || true
  wait "$1" 2>/dev/null || true
}
trap 'stop "$trial"; stop "$app"; exit 0' INT TERM

# probe <process> <port>: the page, its code and the session have to answer.
probe() {
  local attempt
  for attempt in {1..30}; do
    sleep 1
    kill -0 "$1" 2>/dev/null || return 1
    if PROBE_PORT="$2" bun -e '
      const root = "http://127.0.0.1:" + process.env.PROBE_PORT;
      const get = (path) => fetch(root + path, { signal: AbortSignal.timeout(3000) });
      try {
        const [health, page, session] = await Promise.all(["/healthz", "/", "/auth/session"].map(get));
        const html = await page.text();
        const script = /\/assets\/[\w.-]+\.js/.exec(html)?.[0];
        if (!health.ok || (await health.json()).service !== "KNote" || !page.ok || !html.includes("id=\"app\"")
          || !session.ok || !script || !(await get(script)).ok) process.exit(1);
        console.log("KNote UI OK | Auth configured:", (await session.json()).configured === true);
      } catch { process.exit(1); }
    '; then return 0; fi
  done
  return 1
}

# restore <folder>: puts back what was running before, even if it was only half replaced.
restore() {
  local undone name
  undone=$(git rev-parse HEAD)
  for name in dist node_modules; do
    [[ -e "$1/$name" ]] || continue
    rm -rf -- "./$name"
    mv "$1/$name" .
  done
  git checkout -f -B "$branch" "$(<"$1/revision")"
  rm -rf -- "${1%/previous}"
  exec env KNOTE_REJECTED="${2:-$undone}" bash server/ptero.sh
}

# try_out <folder>: starts the new build next to the one in use, where nobody sees it.
try_out() {
  local port answered=1
  port=$(bun -e 'const s = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() }); console.log(s.port); s.stop(true);') || return 1
  (cd "$1" && exec env HOST=127.0.0.1 SERVER_PORT="$port" KNOTE_TRIAL=1 bun --env-file="$env_file" server/start.ts) &
  trial=$!
  if probe "$trial" "$port"; then answered=0; fi
  stop "$trial"
  trial=''
  return "$answered"
}

# keep_assets: a tab opened with this build may ask for its files after the next one is in place.
keep_assets() {
  mkdir -p "$KNOTE_RETIRED_ASSETS"
  # Links take no space while the build is the current one.
  cp -rlf dist/assets/. "$KNOTE_RETIRED_ASSETS/" 2>/dev/null || cp -rf dist/assets/. "$KNOTE_RETIRED_ASSETS/"
}

bun --env-file="$env_file" server/start.ts &
app=$!
if ! probe "$app" "$SERVER_PORT"; then
  stop "$app"
  app=''
  [[ -n "$previous" ]] || exit 1
  echo "KNote $(git rev-parse --short HEAD) does not answer, going back to the previous version."
  restore "$previous"
fi
echo "KNote HTTP OK $(git rev-parse --short HEAD)"

keep_assets || echo "The files of this build could not be kept for open tabs."
if [[ -n "$previous" ]]; then
  find "$KNOTE_RETIRED_ASSETS" -type f -mtime "+$retired_days" -delete || true
fi
# Also what an interrupted deployment may have left.
rm -rf -- "$home"/.knote-build.*

waiting=''
failures=0
while kill -0 "$app" 2>/dev/null; do
  for ((i=0; i<poll; i++)); do
    sleep 1
    kill -0 "$app" 2>/dev/null || { wait "$app"; exit 1; }
  done
  # CI moves refs/knote/verified when the tests of a commit pass. Reading it has no hourly limit, unlike the API.
  if ! refs=$(timeout 20 git ls-remote --exit-code origin "refs/heads/$branch" "refs/knote/verified/$branch"); then
    echo "GitHub unavailable, retrying later."
    continue
  fi
  next='' verified=''
  while read -r revision name; do
    case "$name" in
      "refs/heads/$branch") next="$revision" ;;
      "refs/knote/verified/$branch") verified="$revision" ;;
    esac
  done <<<"$refs"
  current=$(git rev-parse HEAD)
  [[ -n "$next" && "$next" != "$current" && "$next" != "$rejected" ]] || continue
  if [[ "$next" != "$verified" ]]; then
    [[ "$waiting" == "$next" ]] || { echo "Waiting for the tests of $next"; waiting="$next"; failures=0; }
    continue
  fi
  git fetch --no-tags --depth=1 origin "refs/heads/$branch" || continue
  # Something newer arrived meanwhile: its tests come first.
  [[ "$(git rev-parse FETCH_HEAD)" == "$next" ]] || continue

  echo "Preparing KNote $next"
  # Keep serving the previous build until the new one has been seen working.
  temp=$(mktemp -d "$home/.knote-build.XXXXXXXX")
  if git archive "$next" | tar -x -C "$temp" && bash -n "$temp/server/ptero.sh" &&
     (cd "$temp" && unset NODE_ENV && bun install --frozen-lockfile && bun --bun run build) &&
     try_out "$temp"; then
    mkdir "$temp/previous"
    echo "$current" >"$temp/previous/revision"
    # Their days start counting now, when they stop being the current ones.
    find dist/assets -type f -exec touch {} + || true
    stop "$app"
    app=''
    if mv dist node_modules "$temp/previous/" && mv "$temp/dist" "$temp/node_modules" . &&
       git checkout -f -B "$branch" "$next"; then
      exec env KNOTE_PREVIOUS="$temp/previous" bash server/ptero.sh
    fi
    echo "The new version could not be put in place, going back to the previous one."
    restore "$temp/previous" "$next"
  fi
  rm -rf -- "$temp"
  failures=$((failures + 1))
  echo "KNote $next failed ($failures of 3), keeping the previous version."
  # It may have been the network. After that, only another commit can fix it.
  if ((failures >= 3)); then rejected="$next"; failures=0; fi
done
wait "$app"
