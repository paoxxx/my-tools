import Foundation

// In-memory doubles. No GUI events, real preferences or real players are used.
let aiIDs = ["com.openai.codex"]
let douyinID = "com.bytedance.douyin.desktop"
let ai = NSRunningApplication(42, aiIDs[0])
let other = NSRunningApplication(71, "other")
let player = NSRunningApplication(89,douyinID)
var foreground:NSRunningApplication? = ai
func AXIsProcessTrusted()->Bool { true }
func AXUIElementCreateApplication(_ pid:pid_t)->Int { 0 }
let kAXFocusedWindowAttribute = ""
let kAXMinimizedAttribute = ""
let kCFBooleanFalse = false
func axElement(_ e:Int, _ k:String) -> Int? { nil }
func AXUIElementSetAttributeValue(_ e:Int,_ k:CFString,_ b:Bool) {}
typealias CFString = String
class UserDefaults {
    static let standard = UserDefaults()
    func object(forKey:String) -> Any? { true }
    func set(_ b:Bool, forKey:String) {}
}
class NSRunningApplication {
    let processIdentifier:pid_t
    let bundleIdentifier:String?
    var isTerminated = false
    init(_ id:pid_t,_ name:String) { processIdentifier=id;bundleIdentifier=name }
    static var current: NSRunningApplication { ai }
    static func runningApplications(withBundleIdentifier:String) -> [NSRunningApplication] { [player] }
    func unhide() {}
    func activate(options:[Int])->Bool { foreground=self; return true }
}
class NSWorkspace {
    static let shared = NSWorkspace()
    static let didActivateApplicationNotification = Notification.Name("activation")
    let notificationCenter = NotificationCenter()
    func urlForApplication(withBundleIdentifier:String)->URL? { nil }
    func openApplication(at:URL,configuration:Int,completion:(NSRunningApplication?, Error?) -> Void) {}
}
struct Destination {
    let app:NSRunningApplication
    let window:Int? = nil
    init(_ a:NSRunningApplication){app=a}
    var visible:Bool {foreground===app}
    static var blocked=0
    static var attempts=0
    func restore(attempt:Int) {
        if app === player {foreground=app;return}
        Self.attempts += 1
        if attempt>=Self.blocked {foreground=app}
    }
}
struct Player {
    enum State {case playing,quiet}
    static var value: State = .quiet
    static var keys = 0
    static func state(_ pid:pid_t,recentlyPaused:Bool=false) -> State { value }
    @discardableResult static func toggle(_ app:NSRunningApplication)->Bool {
        guard foreground===player && app===player else { return false }
        keys+=1
        value = value == .playing ? .quiet : .playing
        return true
    }
}
struct StopControl {
    func poll(_ window:Int,completion: @escaping (Bool?)->Void) {}
}

extension Loop {
    func signal(_ start:Bool, _ id:String = "A") {
        if armed { handle(Event(turn:Turn(file:"/mock",id:id),start:start,date:Date())) }
    }
}
func wait(_ seconds:TimeInterval) { RunLoop.main.run(until:Date(timeIntervalSinceNow:seconds)) }
struct Trace { static func write(_ s:String) {print(s)} }
let loop = Loop()
loop.signal(true)
wait(1.5)
precondition(foreground === player && Player.value == .playing && Player.keys==1)
loop.signal(false,"B")
precondition(loop.round != nil && foreground === player)
loop.signal(false)
wait(1.25)
precondition(foreground === ai && Player.value == .quiet && Player.keys==2 && loop.round == nil)
print("PASS: start, resume, unrelated completion ignored, pause, original app restored")
loop.signal(true)
loop.signal(false)
wait(0.55)
precondition(foreground === ai && Player.keys == 2)
Player.value = .playing
loop.signal(true)
wait(1.5)
precondition(foreground === player && Player.keys==2)
Player.value = .quiet
loop.signal(false)
wait(1.0)
precondition(foreground === ai && Player.keys==2)
print("PASS: fast answer, already playing, manually paused")
loop.signal(true)
wait(0.033)
foreground=other
loop.signal(false)
wait(1.0)
precondition(foreground === other && Player.keys==2)
foreground=ai
loop.signal(true)
loop.setEnabled(false)
wait(1.0)
precondition(foreground === ai && Player.keys == 2)
print("PASS: manual switch respected, disabling cancels scheduled work")

loop.setEnabled(true)
Destination.blocked=2
Destination.attempts=0
loop.signal(true)
wait(1.45)
loop.signal(false)
loop.signal(false)
wait(2.3)
precondition(foreground === ai && Destination.attempts==3 && Player.value == .quiet && loop.round == nil)
print("PASS: first two activations rejected, third works, duplicate finish ignored")
let checkRoot = URL(fileURLWithPath:FileManager.default.currentDirectoryPath+"/work/test/"+UUID().uuidString)
let day=DateFormatter()
day.dateFormat="yyyy/MM/dd"
let folder=checkRoot.appendingPathComponent(day.string(from:Date()))
try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:true)
let log=folder.appendingPathComponent("codex-desktop-sample-42-t0-i1.log")
let turn=Turn(file:"test.jsonl",id:UUID().uuidString)
let confirmation=Confirmation(root:checkRoot)
var received=0
let wrong="[desktop-notifications] received turn-complete conversationId=123 turnId=unrelated\n"
try wrong.write(to:log,atomically:true,encoding:.utf8)
confirmation.start(turn,pid:42){received+=1}
wait(0.5)
precondition(received==0)
try (wrong+"[desktop-notifications] received turn-complete conversationId=123 turnId="+turn.id+"\n").write(to:log,atomically:true,encoding:.utf8)
wait(0.7)
precondition(received==1)
confirmation.stop()
try FileManager.default.removeItem(at:checkRoot)
print("PASS: independent desktop completion log, exact ID match")

// Two consecutive user submissions. Do not reset the player between them.
Destination.blocked = 0
Player.value = .playing
let before = Player.keys
loop.signal(true,"question-1")
wait(1.50)
precondition(foreground === player && Player.value == .playing && Player.keys == before)
loop.signal(false,"question-1")
wait(1.25)
precondition(foreground === ai && Player.value == .quiet && Player.keys == before+1)
let requestTime=Date()
loop.signal(true,"question-2")
wait(0.18)
precondition(foreground === player && Player.value == .playing && Player.keys == before+2)
loop.signal(false,"question-2")
wait(0.40)
precondition(foreground === ai && Player.value == .quiet && Player.keys == before+3)
print("PASS: two turns, pause on return, resume within 180 ms on next prompt, pause again")
