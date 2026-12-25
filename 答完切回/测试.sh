#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p work/cache work/test
xcrun swiftc -module-cache-path work/cache 源码/Session.swift 测试/main.swift -o work/test-run
work/test-run "$PWD/work/test" "$@"
mkdir -p work/test/router
sed 's/^import Cocoa$/import Foundation/' 源码/Loop.swift > work/test/router/main.swift
sed '/^enum Trace {/,$d' 源码/Confirmation.swift >> work/test/router/main.swift
cat 测试/流程/main.swift >> work/test/router/main.swift
xcrun swiftc -module-cache-path work/cache 源码/Session.swift work/test/router/main.swift -o work/test-router
work/test-router
