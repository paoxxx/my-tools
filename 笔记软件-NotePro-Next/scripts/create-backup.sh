#!/bin/bash
# 创建可由 rollback.sh 恢复的本地快照。快照不纳入 Git。
set -e
DIR="$(cd "$(dirname "$0")/.." && pwd)"
NAME="${1:-$(node -p "require('$DIR/package.json').version")_$(date +%Y-%m-%d_%H-%M-%S)}"
DEST="$DIR/versions/$NAME"
[ ! -e "$DEST" ] || { echo "备份已存在：$NAME"; exit 1; }
mkdir -p "$DEST"
cp -R "$DIR/main.js" "$DIR/preload.js" "$DIR/docx.js" "$DIR/share-files.js" "$DIR/package.json" "$DIR/src" "$DIR/scripts" "$DIR/开发文档.md" "$DEST/"
echo "已创建备份：$NAME"

