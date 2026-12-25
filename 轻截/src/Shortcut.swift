import SwiftUI
import Carbon.HIToolbox

struct Shortcut: Codable, Equatable {
    let code: UInt32
    let modifiers: UInt32
    let key: String
    static let standard = Shortcut(code:UInt32(kVK_ANSI_A),modifiers:UInt32(controlKey),key:"A")
    static let masks: [(NSEvent.ModifierFlags,Int,String)] = [
        (.control,controlKey,"⌃"),(.option,optionKey,"⌥"),(.shift,shiftKey,"⇧"),(.command,cmdKey,"⌘")
    ]
    static func bits(_ flags:NSEvent.ModifierFlags) -> UInt32 {
        UInt32(masks.reduce(0){$0 | (flags.contains($1.0) ? $1.1 : 0)})
    }
    static func symbols(_ bits:UInt32) -> String {
        masks.filter{bits & UInt32($0.1) != 0}.map{$0.2}.joined(separator:" ")
    }
    var label:String { [Self.symbols(modifiers),key].filter{!$0.isEmpty}.joined(separator:" ") }
    static let special: [Int:String] = [
        kVK_Space:"空格",kVK_Return:"↩",kVK_Tab:"⇥",kVK_Delete:"⌫",kVK_ForwardDelete:"⌦",
        kVK_UpArrow:"↑",kVK_DownArrow:"↓",kVK_LeftArrow:"←",kVK_RightArrow:"→",
        kVK_PageUp:"Page Up",kVK_PageDown:"Page Down",kVK_Home:"Home",kVK_End:"End",
        kVK_ANSI_KeypadEnter:"⌤"
    ]
    static let functionKeys = [kVK_F1,kVK_F2,kVK_F3,kVK_F4,kVK_F5,kVK_F6,kVK_F7,kVK_F8,kVK_F9,kVK_F10,kVK_F11,kVK_F12,kVK_F13,kVK_F14,kVK_F15,kVK_F16,kVK_F17,kVK_F18,kVK_F19,kVK_F20]
    static func from(_ event:NSEvent) -> Shortcut? {
        let code=Int(event.keyCode), bits=bits(event.modifierFlags)
        guard code != kVK_Escape else {return nil}
        let key:String
        if let f=functionKeys.firstIndex(of:code) {
            key="F\(f+1)"
        } else {
            guard bits != 0 else {return nil}
            if let special=special[code] {key=special}
            else {
                let character=event.characters(byApplyingModifiers:[]) ?? event.charactersIgnoringModifiers ?? ""
                guard character.count==1, character.rangeOfCharacter(from:.controlCharacters)==nil else{return nil}
                key=character.uppercased()
            }
        }
        return Shortcut(code:UInt32(code),modifiers:bits,key:key)
    }
    static var saved:Shortcut {
        guard let data=prefs.data(forKey:"customShortcut"),let value=try? JSONDecoder().decode(Shortcut.self,from:data) else {return .standard}
        return value
    }
}
final class HotkeyController:ObservableObject {
    @Published private(set) var value=Shortcut.saved
    @Published private(set) var recording=false
    @Published private(set) var pending=""
    @Published private(set) var warning=""
    @Published private(set) var registered=false
    private var monitor:Any?
    private var ref:EventHotKeyRef?
    private func unbind(){
        if let old=ref {UnregisterEventHotKey(old);ref=nil}
        registered=false
    }
    @discardableResult private func bind(_ shortcut:Shortcut)->Bool {
        unbind()
        let id=EventHotKeyID(signature:0x514A534E,id:1)
        registered=RegisterEventHotKey(shortcut.code,shortcut.modifiers,id,GetApplicationEventTarget(),0,&ref)==noErr
        return registered
    }
    func activate(){
        warning=bind(value) ? "" : "快捷键不可用，请换一个组合"
    }
    func start(){
        guard !recording else {return}
        unbind()
        pending="";warning="";recording=true
        monitor=NSEvent.addLocalMonitorForEvents(matching:[.keyDown,.flagsChanged,.leftMouseDown,.rightMouseDown]){[weak self] event in
            guard let self,self.recording else {return event}
            switch event.type {
            case .flagsChanged:
                self.pending=Shortcut.symbols(Shortcut.bits(event.modifierFlags))
                return event
            case .keyDown:
                if !event.isARepeat {self.accept(event)}
                return nil
            default:
                self.cancel()
                return nil
            }
        }
    }
    private func stop(){
        if let monitor {NSEvent.removeMonitor(monitor);self.monitor=nil}
        recording=false;pending=""
    }
    func cancel(){
        guard recording else {return}
        stop();activate()
    }
    func accept(_ event:NSEvent){
        guard recording else{return}
        if Int(event.keyCode)==kVK_Escape {cancel();return}
        guard let next=Shortcut.from(event) else {
            warning="请同时按住 ⌃、⌥、⇧ 或 ⌘"
            return
        }
        stop()
        if bind(next) {
            value=next; warning=""
            prefs.set(try? JSONEncoder().encode(next),forKey:"customShortcut")
        } else {
            warning=bind(value) ? "组合不可用，已保留原快捷键" : "快捷键不可用，请换一个组合"
        }
    }
    deinit {if let monitor {NSEvent.removeMonitor(monitor)};if let ref {UnregisterEventHotKey(ref)}}
}
struct ShortcutEditor:View {
    @ObservedObject var keys:HotkeyController
    var body:some View {
        HStack(spacing:10){
            Image(systemName:"keyboard").frame(width:32).foregroundStyle(.secondary)
            Text("全局快捷键").font(.headline)
            Spacer()
            if !keys.warning.isEmpty {
                Text(keys.warning).foregroundStyle(.red).font(.system(size:12))
            } else {
                Text(keys.recording ? "按 Esc 取消" : "点击后按下新组合键").font(.system(size:12)).foregroundStyle(.secondary)
            }
            Button {
                if keys.recording {keys.cancel()} else {keys.start()}
            } label:{
                HStack(spacing:10){
                    Text(keys.recording ? (keys.pending.isEmpty ? "请按组合键" : keys.pending+" …") : keys.value.label)
                        .font(.system(size:14,weight:.semibold))
                    Image(systemName:keys.recording ? "xmark.circle.fill" : "pencil").font(.system(size:13))
                }
                .padding(.horizontal,12).frame(minWidth:132,minHeight:32)
                .foregroundStyle(green)
                .background(green.opacity(keys.recording ? 0.14 : 0.06),in:RoundedRectangle(cornerRadius:8))
                .overlay(RoundedRectangle(cornerRadius:8).stroke(green.opacity(keys.recording ? 1 : 0.2),lineWidth:keys.recording ? 2 : 1))
                .contentShape(Rectangle())
            }.buttonStyle(.plain)
            .accessibilityLabel(keys.recording ? "取消录入" : "编辑快捷键 "+keys.value.label)
            .help("点击后直接按下组合键，例如 Control + A")
        }
        .onReceive(NotificationCenter.default.publisher(for:NSWindow.didResignKeyNotification)){_ in keys.cancel()}
        .onDisappear{keys.cancel()}
    }
}
