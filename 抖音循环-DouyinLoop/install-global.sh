#!/bin/bash
# 将纯反重力（Antigravity）抖音循环钩子安装到 ~/.gemini/config/hooks.json
# 并将轻量 Dock 应用安装到 /Applications/AgyDouyinLoop.app
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
GLOBAL_DIR="$HOME/.gemini/config/douyin-loop"
AGY_HOOKS="$HOME/.gemini/config/hooks.json"

mkdir -p "$GLOBAL_DIR"
cp "$SCRIPT_DIR/hook.py" "$GLOBAL_DIR/hook.py"
chmod +x "$GLOBAL_DIR/hook.py"

pkill -x AgyDouyinLoop >/dev/null 2>&1 || true

if [ -d "$SCRIPT_DIR/AgyDouyinLoop.app" ]; then
  rm -rf "/Applications/AgyDouyinLoop.app"
  cp -X -R "$SCRIPT_DIR/AgyDouyinLoop.app" "/Applications/AgyDouyinLoop.app"
  xattr -cr "/Applications/AgyDouyinLoop.app"
  codesign --force --deep --sign - --identifier com.local.agy-douyin-loop "/Applications/AgyDouyinLoop.app"
  tccutil reset Accessibility com.local.agy-douyin-loop >/dev/null 2>&1 || true
  echo "已安装并签名应用：/Applications/AgyDouyinLoop.app"
fi

python3 - "$AGY_HOOKS" <<'PY'
import json, os, sys

hooks_path = sys.argv[1]
data = {}
if os.path.exists(hooks_path):
    with open(hooks_path, "r", encoding="utf-8") as f:
        try:
            data = json.load(f)
        except json.JSONDecodeError:
            data = {}

cmd = "/usr/bin/env python3 ~/.gemini/config/douyin-loop/hook.py"
data["douyin-loop"] = {
    "PreInvocation": [
        {"type": "command", "command": cmd, "timeout": 5}
    ],
    "PreToolUse": [
        {
            "matcher": "ask_question",
            "hooks": [
                {"type": "command", "command": cmd, "timeout": 5}
            ]
        }
    ],
    "Stop": [
        {"type": "command", "command": cmd, "timeout": 5}
    ]
}

with open(hooks_path, "w", encoding="utf-8") as f:
    json.dump(data, f, ensure_ascii=False, indent=2)
    f.write("\n")

print(f"已更新反重力全局钩子配置：{hooks_path}")
PY

open "/Applications/AgyDouyinLoop.app"
echo "全部安装完成，已启动抖音循环 Loop。"
