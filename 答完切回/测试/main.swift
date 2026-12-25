import Foundation

let fm = FileManager.default
let folder = URL(fileURLWithPath:CommandLine.arguments[1]).appendingPathComponent(UUID().uuidString)
try fm.createDirectory(at:folder,withIntermediateDirectories:true)
let file = folder.appendingPathComponent("rollout-test.jsonl")
let iso = ISO8601DateFormatter()
iso.formatOptions = [.withInternetDateTime,.withFractionalSeconds]
func row(_ kind: String, _ id: String, extra: String = "", time: Date = Date()) -> String {
    "{\"timestamp\":\"\(iso.string(from:time))\",\"type\":\"event_msg\",\"payload\":{\"type\":\"\(kind)\",\"turn_id\":\"\(id)\"\(extra)}}\n"
}
let meta = "{\"timestamp\":\"\(iso.string(from:Date()))\",\"type\":\"session_meta\",\"payload\":{\"originator\":\"Codex Desktop\"}}\n"
func append(_ content:String, to path: URL = file) throws {
    let fh = try FileHandle(forWritingTo:path)
    try fh.seekToEnd()
    try fh.write(contentsOf:Data(content.utf8))
    try fh.close()
}
try (meta+row("task_started","history")).write(to:file,atomically:true,encoding:.utf8)
let tail = Tail()
precondition(tail.read(file.path,seed:true).isEmpty)
let line = row("task_started","first")
try append(String(line.prefix(49)))
precondition(tail.read(file.path).isEmpty)
try append(String(line.dropFirst(49)) + "invalid row\n" + row("task_started","child",extra:",\"root_turn_id\":\"first\"") + row("task_started","background",extra:",\"turn_attribution\":{\"turn_trigger\":\"cron\"}") + row("agent_message","first") + row("task_complete","second") + row("turn_aborted","first"))
let events = tail.read(file.path)
precondition(events.count == 3 && events.first!.start && events[0].turn != events[1].turn && events[0].turn == events[2].turn && !events[2].start)
precondition(tail.read(file.path).isEmpty)
let cli = folder.appendingPathComponent("cli.jsonl")
try (meta.replacingOccurrences(of:"Codex Desktop",with:"codex_cli_rs") + line).write(to:cli,atomically:true,encoding:.utf8)
precondition(Tail().read(cli.path).isEmpty)
print("PASS: seed, split writes, child/background, commentary, other turn, abort, deduplication, CLI")
for file in CommandLine.arguments.dropFirst(2) {
    let rows = Tail().read(file)
    let pairs = rows.filter { end in !end.start && rows.contains { $0.start && $0.turn == end.turn } }
    precondition(!pairs.isEmpty)
    print("PASS: real session, matched",pairs.count,"completed turns, starts",rows.filter{$0.start}.count)
}
let watcher = Sessions(root:folder.path)
let seeded = DispatchSemaphore(value:0)
let received = DispatchSemaphore(value:0)
let done = DispatchSemaphore(value:0)
let then = Date()
watcher.ready = { ok, n in if ok && n == 1 { seeded.signal() } }
watcher.notify = { rows, n in
    precondition(n == 1)
    for row in rows {
        precondition(["live","new"].contains(row.turn.id))
        if row.start { received.signal() } else { done.signal() }
    }
}
watcher.configure(on:true,generation:1)
watcher.focus(ai:true,file:nil)
precondition(seeded.wait(timeout:.now()+3) == .success)
Thread.sleep(forTimeInterval:0.15)
try append(row("task_started","live"))
precondition(received.wait(timeout:.now()+4) == .success)
watcher.focus(ai:false,file:file.path)
try append(row("task_complete","live"))
precondition(done.wait(timeout:.now()+4) == .success)
watcher.focus(ai:true,file:nil)
let next = folder.appendingPathComponent("rollout-new.jsonl")
try (meta + row("task_started","stale",time:Date(timeIntervalSinceNow:-120)) + row("task_started","new") + row("task_complete","new")).write(to:next,atomically:true,encoding:.utf8)
precondition(received.wait(timeout:.now()+4) == .success && done.wait(timeout:.now()+4) == .success)
watcher.configure(on:false,generation:2)
Thread.sleep(forTimeInterval:0.25)
try append(row("task_started","off"))
precondition(received.wait(timeout:.now()+0.5) == .timedOut)
print("PASS: append, background completion, new session, stale event, immediate completion, disable", Date().timeIntervalSince(then))
try fm.removeItem(at:folder)
