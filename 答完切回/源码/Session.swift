import Foundation
import CoreServices

struct Turn: Equatable {
    let file: String
    let id: String
}

struct Event {
    let turn: Turn
    let start: Bool
    let date: Date
}

// Only decode the event envelope and identifiers. Never store conversation text.
private struct Record: Decodable {
    struct Payload: Decodable {
        struct Attribution: Decodable {
            let turn_trigger: String?
            let parent_turn_id: String?
            let initiating_agent_path: String?
        }
        let type: String?
        let turn_id: String?
        let root_turn_id: String?
        let turn_attribution: Attribution?
        let originator: String?
    }
    let timestamp: String
    let type: String
    let payload: Payload
}

final class Tail {
    private let decoder = JSONDecoder()
    private let iso = ISO8601DateFormatter()
    private let ms = ISO8601DateFormatter()
    private var offset: UInt64 = 0
    private(set) var modified: Int64 = 0
    private var inode: UInt64 = 0
    private var desktop: Bool?
    private var pending = Data()
    private var discard = false
    init() { ms.formatOptions = [.withInternetDateTime, .withFractionalSeconds] }

    private func isDesktop(_ fh: FileHandle) -> Bool {
        try? fh.seek(toOffset: 0)
        guard var bytes = try? fh.read(upToCount: 65536) else {return false}
        if !bytes.contains(10), let more=try? fh.read(upToCount:2031616) {bytes.append(more)}
        guard
              let end = bytes.firstIndex(of: 10),
              let row = try? decoder.decode(Record.self, from: bytes[..<end]),
              row.type == "session_meta" else { return false }
        let source = row.payload.originator?.lowercased()
        desktop = ["codex desktop", "chatgpt desktop", "codex_desktop", "codex_app"].contains(source)
        return desktop == true
    }

    func read(_ file: String, seed: Bool = false) -> [Event] {
        var st = stat()
        guard lstat(file, &st) == 0, st.st_mode & S_IFMT == S_IFREG else { return [] }
        modified = Int64(st.st_mtimespec.tv_sec) * 1_000_000_000 + Int64(st.st_mtimespec.tv_nsec)
        let size = UInt64(st.st_size)
        if st.st_ino != inode || size < offset {
            inode = st.st_ino
            offset = 0
            desktop = nil
            pending.removeAll()
            discard = false
        }
        if seed { offset = size; return [] }
        guard size > offset, desktop != false, let fh = FileHandle(forReadingAtPath: file) else { return [] }
        defer { try? fh.close() }
        guard desktop ?? isDesktop(fh), (try? fh.seek(toOffset: offset)) != nil else { return [] }
        var result = [Event]()
        while offset < size, let data = try? fh.read(upToCount: min(262144, Int(size - offset))), !data.isEmpty {
            offset += UInt64(data.count)
            var pos = 0
            while pos < data.count {
                let end = data[pos...].firstIndex(of: 10) ?? data.count
                if !discard {
                    if pending.count + end - pos > 8_388_608 { discard = true; pending.removeAll() }
                    else { pending.append(data[pos..<end]) }
                }
                if end < data.count {
                    if !discard, let event = parse(pending, file: file) { result.append(event) }
                    pending.removeAll(keepingCapacity: pending.count < 32768)
                    discard = false
                }
                pos = end + 1
            }
        }
        return result
    }

    private func parse(_ line: Data, file: String) -> Event? {
        guard line.prefix(256).range(of: Data("event_msg".utf8)) != nil,
              let row = try? decoder.decode(Record.self, from: line), row.type == "event_msg",
              let kind = row.payload.type,
              ["task_started", "task_complete", "turn_aborted", "task_failed", "turn_cancelled"].contains(kind),
              let id = row.payload.turn_id, !id.isEmpty,
              let date = ms.date(from: row.timestamp) ?? iso.date(from: row.timestamp)
        else { return nil }
        if kind == "task_started" {
            if let root = row.payload.root_turn_id, root != id { return nil }
            if let attr = row.payload.turn_attribution {
                guard attr.parent_turn_id == nil, attr.initiating_agent_path == nil,
                      attr.turn_trigger == nil || attr.turn_trigger == "composer" else { return nil }
            }
        }
        return Event(turn: Turn(file: file, id: id), start: kind == "task_started", date: date)
    }
}

// FSEvents catches writes in old conversations too. The timed check covers batched
// writes and lost events without repeatedly reading files that have not changed.
final class Sessions {
    private let queue = DispatchQueue(label: "local.answerback.events", qos: .userInitiated)
    private let root: String
    private var tails = [String:Tail]()
    // Subscribe to the most recent rollouts directly. Kernel write notifications
    // avoid the FSEvents batching delay without a tight polling loop.
    private var direct = [String: DispatchSourceFileSystemObject]()
    private var recent = [String]()
    private var dayPath: String?
    private var daySource: DispatchSourceFileSystemObject?
    private var stream: FSEventStreamRef?
    private var timer: DispatchSourceTimer?
    private var active = false
    private var front = false
    private var tracked: String?
    private var since = Date()
    private var generation = 0
    var notify: (([Event],Int) -> Void)?
    var ready: ((Bool,Int) -> Void)?

    init(root: String = NSHomeDirectory() + "/.codex/sessions") { self.root = root }
    func configure(on: Bool, generation: Int) {
        let now = Date()
        queue.async {
            self.stop()
            self.generation = generation
            guard on else { return }
            self.since = now
            self.active = true
            self.listen()
            self.scan(seed: true)
            let clock = DispatchSource.makeTimerSource(queue: self.queue)
            clock.schedule(deadline: .now() + 1, repeating: 1.5, leeway: .milliseconds(140))
            clock.setEventHandler { [weak self] in
                guard let self, self.active else { return }
                if let path = self.tracked { self.process([path]) }
                else if self.front { self.scan(seed: false) }
            }
            self.timer = clock
            clock.resume()
        }
    }
    func focus(ai: Bool, file: String?) {
        queue.async {
            self.front = ai
            guard self.tracked != file else { return }
            self.tracked = file
            let interval: DispatchTimeInterval = file == nil ? .milliseconds(1500) : .milliseconds(145)
            self.timer?.schedule(deadline:.now() + interval, repeating:interval, leeway:.milliseconds(25))
        }
    }
    private func subscribe(_ path:String, directory:Bool=false) {
        guard active, direct[path]==nil else {return}
        let fd=open(path,O_EVTONLY | O_CLOEXEC | O_NOFOLLOW)
        guard fd>=0 else {return}
        let source=DispatchSource.makeFileSystemObjectSource(fileDescriptor:fd,eventMask:[.write,.extend,.rename,.delete,.revoke],queue:queue)
        let epoch=generation
        source.setCancelHandler {close(fd)}
        source.setEventHandler { [weak self] in
            guard let self,self.active,self.generation==epoch else {return}
            if directory {
                guard self.dayPath==path, let names=try? FileManager.default.contentsOfDirectory(atPath:path) else {return}
                self.process(names.filter{$0.hasSuffix(".jsonl")}.map{path+"/"+$0})
            } else {
                if let handle=self.direct[path], !handle.data.intersection([.rename,.delete,.revoke]).isEmpty {
                    self.direct.removeValue(forKey:path)?.cancel()
                    self.recent.removeAll{$0==path}
                }
                self.process([path])
            }
        }
        if directory {daySource=source;dayPath=path}
        else {
            direct[path]=source
            recent.insert(path,at:0)
            if recent.count>16 {
                let index=recent.lastIndex(where:{$0 != tracked}) ?? (recent.count-1)
                direct.removeValue(forKey:recent.remove(at:index))?.cancel()
            }
        }
        source.resume()
    }
    private func subscribeToday() {
        let cal=Calendar(identifier:.gregorian)
        let c=cal.dateComponents([.year,.month,.day],from:Date())
        guard let y=c.year, let m=c.month,let d=c.day else {return}
        let path=root+String(format:"/%04d/%02d/%02d",y,m,d)
        guard path != dayPath else {return}
        daySource?.cancel()
        dayPath=nil
        daySource=nil
        subscribe(path,directory:true)
    }
    private func stop() {
        daySource?.cancel()
        daySource=nil
        dayPath=nil
        for item in direct.values {item.cancel()}
        direct.removeAll()
        recent.removeAll()
        active = false
        timer?.cancel()
        timer = nil
        if let stream {
            FSEventStreamStop(stream)
            FSEventStreamInvalidate(stream)
            FSEventStreamRelease(stream)
            self.stream = nil
        }
        tails.removeAll()
        tracked = nil
    }
    private func scan(seed: Bool) {
        let fm = FileManager.default
        let ok = fm.isReadableFile(atPath: root)
        ready?(ok,generation)
        guard ok, let files = fm.enumerator(atPath: root) else { return }
        var list = [String]()
        for case let name as String in files where name.hasSuffix(".jsonl") {
            let path = root + "/" + name
            if seed {
                let tail = Tail()
                tails[path] = tail
                _ = tail.read(path, seed: true)
            } else { list.append(path) }
        }
        subscribeToday()
        if seed {
            let hot = tails.sorted{$0.value.modified > $1.value.modified}.prefix(16).map{$0.key}
            for path in hot.reversed() {subscribe(path)}
            process(hot)
        } else { process(list) }
    }
    private func process(_ paths: [String]) {
        guard active else { return }
        var events = [Event]()
        for path in paths where path.hasSuffix(".jsonl") && path.hasPrefix(root + "/") {
            let tail = tails[path] ?? Tail()
            tails[path] = tail
            let changes=tail.read(path)
            if !changes.isEmpty {
                if direct[path]==nil {subscribe(path)}
                else if recent.first != path {recent.removeAll{$0==path};recent.insert(path,at:0)}
            }
            events += changes.filter { !$0.start || ($0.date >= since && abs($0.date.timeIntervalSinceNow) < 10) }
        }
        if !events.isEmpty { notify?(events.sorted { $0.date < $1.date },generation) }
    }
    private func listen() {
        guard FileManager.default.fileExists(atPath: root) else { return }
        var context = FSEventStreamContext(version: 0, info: Unmanaged.passUnretained(self).toOpaque(), retain: nil, release: nil, copyDescription: nil)
        let callback: FSEventStreamCallback = { _,info,_,raw,_,_ in
            guard let info else { return }
            let store = Unmanaged<Sessions>.fromOpaque(info).takeUnretainedValue()
            let paths = unsafeBitCast(raw, to: NSArray.self) as? [String] ?? []
            store.process(paths)
        }
        let flags = UInt32(kFSEventStreamCreateFlagUseCFTypes | kFSEventStreamCreateFlagNoDefer | kFSEventStreamCreateFlagFileEvents)
        guard let ref = FSEventStreamCreate(nil, callback, &context, [root] as CFArray, FSEventStreamEventId(kFSEventStreamEventIdSinceNow), 0.025, flags) else { return }
        FSEventStreamSetDispatchQueue(ref, queue)
        if FSEventStreamStart(ref) { stream = ref }
        else { FSEventStreamInvalidate(ref); FSEventStreamRelease(ref) }
    }
}
