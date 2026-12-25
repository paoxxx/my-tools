import Foundation
import CoreGraphics

// 等待物理 Control 键短暂释放（最多 160ms），再用纯净的 maskCommand 发送 ⌘V，避免物理 Control 叠加导致微信不识别
let deadline = Date().addingTimeInterval(0.16)
while Date() < deadline {
  let flags = CGEventSource.flagsState(.hidSystemState)
  if !flags.contains(.maskControl) { break }
  usleep(12_000)
}

guard let src = CGEventSource(stateID: .hidSystemState) else {
  exit(1)
}
let keyV: CGKeyCode = 9 // kVK_ANSI_V
guard let down = CGEvent(keyboardEventSource: src, virtualKey: keyV, keyDown: true),
      let up = CGEvent(keyboardEventSource: src, virtualKey: keyV, keyDown: false) else {
  exit(1)
}
down.flags = .maskCommand
up.flags = .maskCommand
down.post(tap: .cghidEventTap)
usleep(18_000)
up.post(tap: .cghidEventTap)
