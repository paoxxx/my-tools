#!/bin/bash
set -e

DIR="$(cd "$(dirname "$0")" && pwd)"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
PORT=17890
URL="http://127.0.0.1:${PORT}"

# 如果本地服务已经在运行，直接打开控制台页面
if curl -sf "${URL}/api/health" >/dev/null 2>&1; then
  echo "考场视频采集器已在运行，正在打开控制台..."
  open -a "Google Chrome" "${URL}" 2>/dev/null || open "${URL}"
  exit 0
fi

echo "正在启动考场视频采集器（SceneClipper）..."
cd "${DIR}"

# 延迟 1 秒自动在 Chrome 中打开本地控制台
(sleep 1 && (open -a "Google Chrome" "${URL}" 2>/dev/null || open "${URL}")) &

exec node "${DIR}/server.js"
