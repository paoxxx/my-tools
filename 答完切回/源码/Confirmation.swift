import Foundation

// The desktop client writes a separate, timestamped turn-complete notification.
// Limit the read to the originating desktop process, and match the complete turn UUID.
final class Confirmation {
    private let root: URL
    private let queue = DispatchQueue(label:"local.answerback.confirmation",qos:.userInitiated)
    private var timer: DispatchSourceTimer?
    private var activity: NSObjectProtocol?
    private let day = DateFormatter()
    init(root: URL = URL(fileURLWithPath:NSHomeDirectory()+"/Library/Logs/com.openai.codex")) {
        self.root=root
        day.locale=Locale(identifier:"en_US_POSIX")
        day.dateFormat="yyyy/MM/dd"
    }
    static func matches(_ line:Substring, id:String) -> Bool {
        guard line.contains("[desktop-notifications] received turn-complete ") else { return false }
        return line.split(whereSeparator: { $0.isWhitespace }).contains(Substring("turnId="+id))
    }
    private func latest(_ pid:pid_t) -> [URL] {
        var files=[URL]()
        for offset in [0.0,-86400.0] {
            let folder=root.appendingPathComponent(day.string(from:Date(timeIntervalSinceNow:offset)))
            let items=(try? FileManager.default.contentsOfDirectory(at:folder,includingPropertiesForKeys:[.contentModificationDateKey])) ?? []
            files += items.filter { $0.lastPathComponent.hasPrefix("codex-desktop-") && $0.lastPathComponent.contains("-\(pid)-t0-") && $0.pathExtension=="log" }
        }
        return files.sorted { modification($0)>modification($1) }.prefix(2).map{$0}
    }
    private func modification(_ f:URL)->Date { (try? f.resourceValues(forKeys:[.contentModificationDateKey]).contentModificationDate) ?? .distantPast }
    func start(_ turn:Turn?,pid:pid_t,done:@escaping ()->Void) {
        stop()
        activity=ProcessInfo.processInfo.beginActivity(options:.userInitiatedAllowingIdleSystemSleep,reason:"等待本轮桌面回答完成")
        guard let turn,UUID(uuidString:turn.id) != nil else { return }
        let source=DispatchSource.makeTimerSource(queue:queue)
        timer=source
        var files=[URL]()
        var sizes=[URL:UInt64]()
        var count=0
        var delivered=false
        let token=Data(("turnId="+turn.id).utf8)
        source.schedule(deadline:.now(),repeating:.milliseconds(110),leeway:.milliseconds(12))
        source.setEventHandler { [weak self] in
            guard let self,!delivered else {return}
            if count%24==0 {files=self.latest(pid)}
            count += 1
            for path in files {
                guard let file=FileHandle(forReadingAtPath:path.path) else {continue}
                defer {try? file.close()}
                guard let length=try? file.seekToEnd(),sizes[path] != length else {continue}
                let prior=sizes[path] ?? 0
                let start=prior>1024 && prior<=length ? prior-1024 : 0
                try? file.seek(toOffset:max(start,length>524288 ? length-524288 : 0))
                guard let data=try? file.readToEnd() else {continue}
                sizes[path]=length
                if data.range(of:token) != nil && String(decoding:data,as:UTF8.self).split(separator:"\n").contains(where:{ Self.matches($0,id:turn.id) }) {
                    delivered=true
                    DispatchQueue.main.async(execute:done)
                    return
                }
            }
        }
        source.resume()
    }
    func stop() {
        timer?.cancel()
        timer=nil
        if let activity {ProcessInfo.processInfo.endActivity(activity);self.activity=nil}
    }
}

// A short local history of control outcomes only, never window titles or messages.
enum Trace {
    static let file=URL(fileURLWithPath:NSHomeDirectory()+"/Library/Logs/AnswerBack.log")
    static func write(_ text:String) {
        let date=ISO8601DateFormatter()
        date.formatOptions=[.withInternetDateTime,.withFractionalSeconds]
        let line=date.string(from:Date())+" "+text+"\n"
        let fm=FileManager.default
        if !fm.fileExists(atPath:file.path) || ((try? file.resourceValues(forKeys:[.fileSizeKey]).fileSize) ?? 0)>65536 {
            try? Data(line.utf8).write(to:file,options:.atomic)
        } else if let f=try? FileHandle(forWritingTo:file) {
            defer {try? f.close()}
            _ = try? f.seekToEnd()
            try? f.write(contentsOf:Data(line.utf8))
        }
    }
}
