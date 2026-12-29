#!/bin/zsh
set -e
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
PROJECT_DIR="/Users/apple/Documents/VideoTranscript"
PORT="18765"
URL="http://127.0.0.1:${PORT}"

cd "$PROJECT_DIR"
mkdir -p logs

if curl -fsS "${URL}/api/health" >/dev/null 2>&1; then
  open "$URL"
  exit 0
fi

nohup "${PROJECT_DIR}/.venv/bin/uvicorn" backend.main:app --host 127.0.0.1 --port "$PORT" > "${PROJECT_DIR}/logs/server.log" 2>&1 < /dev/null &

for i in {1..40}; do
  if curl -fsS "${URL}/api/health" >/dev/null 2>&1; then
    open "$URL"
    exit 0
  fi
  sleep 0.25
done

osascript -e 'display dialog "视频转文字服务启动超时，请检查 ~/Documents/VideoTranscript/logs/server.log" buttons {"好"} default button "好" with icon caution with title "视频转文字"'
exit 1
