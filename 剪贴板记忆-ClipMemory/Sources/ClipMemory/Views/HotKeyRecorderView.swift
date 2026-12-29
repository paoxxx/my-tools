import AppKit
import Carbon
import SwiftUI

struct HotKeyRecorderView: View {
    @Binding var combo: HotKeyCombo
    @State private var isRecording = false
    @State private var monitor: Any?

    var body: some View {
        HStack(spacing: 8) {
            Button {
                if isRecording {
                    stopRecording()
                } else {
                    startRecording()
                }
            } label: {
                HStack(spacing: 6) {
                    if isRecording {
                        Circle()
                            .fill(Color.red)
                            .frame(width: 7, height: 7)
                        Text("请按下新快捷键（Esc 取消）")
                            .font(.system(size: 12, weight: .medium))
                            .foregroundColor(.accentColor)
                    } else {
                        Image(systemName: "keyboard")
                            .font(.system(size: 12))
                            .foregroundColor(.secondary)
                        Text(combo.displayString)
                            .font(.system(size: 13, weight: .semibold, design: .rounded))
                            .foregroundColor(.primary)
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .frame(minWidth: 150)
                .background(
                    RoundedRectangle(cornerRadius: 7, style: .continuous)
                        .fill(isRecording ? Color.accentColor.opacity(0.12) : Color(nsColor: .controlBackgroundColor))
                )
                .overlay(
                    RoundedRectangle(cornerRadius: 7, style: .continuous)
                        .stroke(isRecording ? Color.accentColor : Color.secondary.opacity(0.3), lineWidth: 1)
                )
            }
            .buttonStyle(.plain)

            if combo != .defaultCombo {
                Button("恢复默认 (⌘ ~)") {
                    stopRecording()
                    combo = .defaultCombo
                }
                .controlSize(.small)
            }
        }
        .onDisappear {
            stopRecording()
        }
    }

    private func startRecording() {
        isRecording = true
        GlobalHotKeyManager.shared.unregister()

        monitor = NSEvent.addLocalMonitorForEvents(matching: [.keyDown]) { event in
            // Escape cancels recording
            if event.keyCode == UInt16(kVK_Escape) {
                stopRecording()
                return nil
            }

            let flags = event.modifierFlags.intersection([.command, .option, .control, .shift])
            let carbonMods = HotKeyCombo.carbonModifiers(from: flags)

            // Require at least Command, Option, or Control (or Function key)
            let isFunctionKey = event.keyCode >= UInt16(kVK_F1) && event.keyCode <= UInt16(kVK_F12)
            let hasPrimaryModifier = flags.contains(.command) || flags.contains(.option) || flags.contains(.control)
            guard hasPrimaryModifier || isFunctionKey else {
                NSSound.beep()
                return nil
            }

            let newCombo = HotKeyCombo(keyCode: UInt32(event.keyCode), carbonModifiers: carbonMods)
            stopRecording(reRegisterOld: false)
            combo = newCombo
            return nil
        }
    }

    private func stopRecording(reRegisterOld: Bool = true) {
        if let monitor = monitor {
            NSEvent.removeMonitor(monitor)
            self.monitor = nil
        }
        isRecording = false
        if reRegisterOld {
            GlobalHotKeyManager.shared.register(combo)
        }
    }
}
