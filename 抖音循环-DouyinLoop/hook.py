#!/usr/bin/env python3
"""
Antigravity（反重力）生命周期钩子脚本：
- PreInvocation (invocationNum == 0): 发送 agy:thinking_start，若已开启循环且反重力在前台则切去抖音
- PreToolUse (ask_question): 发送 agy:need_attention，若在抖音则暂停并切回反重力，若在 ChatGPT 则弹顶部轻提示
- Stop: 发送 agy:thinking_end / agy:thinking_canceled

注意：stdout 严格只输出符合 Antigravity hooks.json 规范的 JSON。
"""

import json
import socket
import sys

SOCKET_PATH = "/tmp/agy_douyin_loop.sock"


def notify_app(event_name: str) -> None:
    """通过本地 Unix Socket 通知菜单栏应用（超时极短，绝不阻塞 Antigravity）。"""
    try:
        sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        sock.settimeout(0.3)
        sock.connect(SOCKET_PATH)
        sock.sendall((event_name + "\n").encode("utf-8"))
        sock.close()
    except OSError:
        # 菜单栏应用未运行时静默忽略
        pass


def main() -> None:
    raw = sys.stdin.read().strip()
    try:
        payload = json.loads(raw) if raw else {}
    except json.JSONDecodeError:
        payload = {}

    event = payload.get("hookEventName", "")

    if event == "PreInvocation":
        # protojson 中 0 值可能被省略，因此默认值取 0
        invocation_num = payload.get("invocationNum", 0)
        if invocation_num == 0:
            notify_app("agy:thinking_start")
        print("{}")
        return

    if event == "PreToolUse":
        tool_name = (payload.get("toolCall") or {}).get("name", "")
        if tool_name == "ask_question":
            notify_app("agy:need_attention")
        print(json.dumps({"decision": "allow"}))
        return

    if event == "Stop":
        reason = payload.get("terminationReason", "")
        if reason != "USER_CANCELED":
            notify_app("agy:thinking_end")
        else:
            notify_app("agy:thinking_canceled")
        print(json.dumps({"decision": "stop"}))
        return

    print("{}")


if __name__ == "__main__":
    main()
