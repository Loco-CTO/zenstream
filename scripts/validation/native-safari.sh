#!/usr/bin/env bash
set -euo pipefail
harness="$(cd -- "$(dirname -- "$0")" && pwd)"
web="$GITHUB_WORKSPACE/candidate-web"
server="$GITHUB_WORKSPACE/candidate-orchestrator"
python="$RUNNER_TEMP/zenstream-safari-venv/bin/python"
export ZEN_SAFARI_LAB="$(mktemp -d "$RUNNER_TEMP/zenstream-safari.XXXXXX")"
pids=()
cleanup() {
  for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
  for pid in "${pids[@]}"; do wait "$pid" 2>/dev/null || true; done
  rm -rf -- "$ZEN_SAFARI_LAB"
}
trap cleanup EXIT
export ORCHESTRATOR_HOST=127.0.0.1 ORCHESTRATOR_PORT=49711
export SECRET_KEY="$(openssl rand -hex 32)"
export ZEN_SAFARI_PASSWORD="$(openssl rand -hex 20)"
export LIBRARY_PATH="$ZEN_SAFARI_LAB/media" METADATA_PATH="$ZEN_SAFARI_LAB/metadata"
export CORS_ORIGINS=http://127.0.0.1:49712 ZENSTREAM_NETEASE_LYRICS=0
export ZENSTREAM_ORCHESTRATOR_URL=http://127.0.0.1:49711
export NEXT_PUBLIC_ZSO_URL="$ZENSTREAM_ORCHESTRATOR_URL" NEXT_TELEMETRY_DISABLED=1
# Server-side metadata/provider calls must not leave the disposable runner.
export HTTP_PROXY=http://127.0.0.1:9 HTTPS_PROXY=http://127.0.0.1:9 ALL_PROXY=http://127.0.0.1:9
export NO_PROXY=127.0.0.1,localhost
mkdir -p "$METADATA_PATH" "$LIBRARY_PATH/music/Fixture Artist/Fixture Album" "$LIBRARY_PATH/movies"
music="$LIBRARY_PATH/music/Fixture Artist/Fixture Album"
movies="$LIBRARY_PATH/movies"
ffmpeg -v error -y -f lavfi -i 'sine=f=440:r=44100:d=6' -c:a libmp3lame -b:a 64k \
  -metadata 'artist=Fixture Artist' -metadata 'album=Fixture Album' -metadata 'title=01 Direct' -metadata track=1 "$music/01 Direct.mp3"
ffmpeg -v error -y -f lavfi -i 'anoisesrc=amplitude=0.1:sample_rate=48000:duration=15' -ac 2 -c:a flac \
  -metadata 'artist=Fixture Artist' -metadata 'album=Fixture Album' -metadata 'title=02 Transcoded' -metadata track=2 "$music/02 Transcoded.flac"
ffmpeg -v error -y -f lavfi -i 'testsrc2=s=960x540:r=24:d=12' -f lavfi -i 'sine=f=660:r=48000:d=12' \
  -c:v libx264 -preset ultrafast -b:v 4M -minrate 4M -maxrate 4M -bufsize 8M -x264-params 'nal-hrd=cbr:force-cfr=1' \
  -pix_fmt yuv420p -g 48 -c:a aac -b:a 128k -movflags +faststart "$movies/Safari Fixture (2024).mp4"
printf '%s\n' '<movie><title>Safari Fixture</title><year>2024</year></movie>' > "$movies/Safari Fixture (2024).nfo"
(cd "$server"; PYTHONPATH="$server/orchestrator" exec "$python" orchestrator/init.py) > "$ZEN_SAFARI_LAB/server.log" 2>&1 &
pids+=("$!")
(cd "$web"; exec node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 49712) > "$ZEN_SAFARI_LAB/web.log" 2>&1 &
pids+=("$!")
for endpoint in "$ZENSTREAM_ORCHESTRATOR_URL/api/config" "$CORS_ORIGINS"; do
  ready=false
  for _ in $(seq 1 90); do
    if curl --noproxy '*' --connect-timeout 1 --max-time 2 -fsS -o /dev/null "$endpoint"; then ready=true; break; fi
    sleep 1
  done
  if [[ "$ready" != true ]]; then
    echo "::error::The local fixture service did not start; raw logs were not published."
    exit 1
  fi
done
(cd "$server"; PYTHONPATH="$server/orchestrator" "$python" "$harness/native-safari-seed.py")
"$python" "$harness/native-safari.py"
