import Cocoa

final class Round {
    let origin: Destination
    let test: Bool
    let began = Date()
    var turn: Turn?
    var player: NSRunningApplication?
    var opening = false
    var ending = false
    var misses = 0
    var returning = false
    var pauseSent = false
    var resumed = false
    init(_ app: NSRunningApplication, turn: Turn?, test: Bool) {
        origin = Destination(app)
        self.turn = turn
        self.test = test
    }
}

final class Loop {
    private let sessions = Sessions()
    private let verification = Confirmation()
    private let buttons = StopControl()
    private var generation = 0
    private(set) var enabled = UserDefaults.standard.object(forKey:"enabled") as? Bool ?? true
    private(set) var trusted = AXIsProcessTrusted()
    private(set) var status = "等待提问"
    private(set) var round: Round?
    private var available = true
    private var pausedAt: (pid:pid_t,time:TimeInterval)?
    private var sequence=0
    private var lastButton = false
    private var lastPid: pid_t?
    private var clock: Timer?
    private var workspaceObserver: NSObjectProtocol?
    var refresh: (() -> Void)?
    private var armed: Bool { enabled }
    private var idle: String { !trusted ? "仅切换窗口，播放控制待授权" : available ? "等待提问" : "未找到本机会话，尝试识别停止按钮" }
    private func show(_ text: String) { status = text; refresh?() }

    func start() {
        sessions.notify = { [weak self] batch, epoch in
            DispatchQueue.main.async {
                guard let self, epoch == self.generation, self.armed else { return }
                for event in batch { self.handle(event) }
            }
        }
        sessions.ready = { [weak self] ok, epoch in
            DispatchQueue.main.async {
                guard let self, epoch == self.generation, self.available != ok else { return }
                self.available = ok
                if self.round == nil { self.show(self.idle) }
            }
        }
        workspaceObserver = NSWorkspace.shared.notificationCenter.addObserver(forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main) { [weak self] _ in self?.focus() }
        clock = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in self?.tick() }
        clock?.tolerance = 0.12
        reset()
    }
    func setEnabled(_ value: Bool) {
        enabled = value
        UserDefaults.standard.set(value, forKey: "enabled")
        reset()
    }
    private func reset() {
        verification.stop()
        generation += 1
        round = nil
        lastButton = false
        sessions.configure(on: armed, generation: generation)
        focus()
        show(!enabled ? "已关闭" : idle)
        Trace.write("自动切换=\(enabled) 辅助功能=\(trusted)")
    }
    private func focus() {
        let app = foreground
        if lastPid != app?.processIdentifier { lastButton = false; lastPid = app?.processIdentifier }
        sessions.focus(ai: aiIDs.contains(app?.bundleIdentifier ?? ""),file: round?.turn?.file)
    }
    private func tick() {
        let nowTrusted = AXIsProcessTrusted()
        if nowTrusted != trusted {
            trusted = nowTrusted
            Trace.write("辅助功能=\(trusted)")
            if round == nil && enabled {show(idle)} else {refresh?()}
        }
        guard armed else { return }
        if let r = round {
            if r.origin.app.isTerminated || r.player?.isTerminated == true || Date().timeIntervalSince(r.began) > 21600 {
                cancel("本轮已结束")
            } else if r.turn == nil && !r.test && !r.ending, let win = r.origin.window {
                buttons.poll(win) { [weak self] present in
                    guard self?.round === r, r.turn == nil, let present else { return }
                    r.misses = present ? 0 : r.misses + 1
                    if r.misses >= 2 { self?.finish(r) }
                }
            }
            return
        }
        guard trusted, let app = foreground, aiIDs.contains(app.bundleIdentifier ?? ""),
              let win = Destination(app).window else { return }
        let epoch = generation
        buttons.poll(win) { [weak self] present in
            guard let self, self.generation == epoch, self.round == nil, let present,
                  foreground?.processIdentifier == app.processIdentifier else { return }
            if present && !self.lastButton { self.begin(app, turn:nil) }
            self.lastButton = present
        }
    }
    private func handle(_ event: Event) {
        if event.start {
            // A follow-up can arrive before the previous post-activation check.
            if let prior=round,prior.returning,prior.origin.visible {cancel(idle)}
            if let r = round {
                if r.turn == nil && !r.test && abs(r.began.timeIntervalSince(event.date)) < 5 {
                    r.turn = event.turn
                    watch(r)
                    focus()
                }
                return
            }
            guard let app = foreground, aiIDs.contains(app.bundleIdentifier ?? "") else { return }
            Trace.write("任务信号到达，距开始 \(Int(-event.date.timeIntervalSinceNow*1000)) ms")
            begin(app,turn:event.turn)
        } else if let r = round, r.turn == event.turn, !r.ending {
            Trace.write("收到会话完成事件")
            finish(r)
        }
    }
    private func after(_ seconds: TimeInterval,_ r: Round, _ action: @escaping () -> Void) {
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds) { [weak self] in
            guard let self, self.round === r, self.armed else { return }
            action()
        }
    }
    private func cancel(_ text: String) {
        verification.stop()
        Trace.write("结束 " + text)
        round = nil
        focus()
        show(text)
    }
    private func watch(_ r:Round) {
        verification.start(r.turn,pid:r.origin.app.processIdentifier) { [weak self,weak r] in
            guard let self,let r,self.round === r,!r.ending else {return}
            Trace.write("收到桌面端完成通知")
            self.finish(r)
        }
    }
    // Explicit one-shot diagnostic. Use the same playback and return paths as normal.
    func testDesktop() {
        guard armed,round == nil,
              let app=aiIDs.flatMap({NSRunningApplication.runningApplications(withBundleIdentifier:$0)}).first(where:{!$0.isTerminated}) else {
            Trace.write("测试未开始，未找到桌面应用或开关已关闭")
            return
        }
        let target=Destination(app)
        target.restore(attempt:0)
        DispatchQueue.main.asyncAfter(deadline:.now()+0.8) {
            guard self.armed,self.round==nil,target.visible else {Trace.write("未能将桌面端置前，测试取消");return}
            self.begin(app,turn:nil,test:true)
        }
    }
    func test() {
        guard armed, round == nil else { return }
        begin(NSRunningApplication.current, turn:nil, test:true)
    }
    private func begin(_ app: NSRunningApplication, turn: Turn?, test: Bool = false) {
        let r = Round(app,turn:turn,test:test)
        sequence += 1
        round = r
        Trace.write(test ? "启动往返测试" : "检测到提问")
        watch(r)
        focus()
        show(test ? "试切换中，5 秒后返回" : "正在生成回答")
        // Yield one main queue turn so an already completed reply never flashes.
        after(0,r) {
            guard foreground?.processIdentifier == app.processIdentifier else { self.cancel(self.idle); return }
            r.opening = true
            if let player = NSRunningApplication.runningApplications(withBundleIdentifier:douyinID).first {
                Destination(player).restore(attempt:0)
                self.arrive(r, player: player, cold: false)
            } else if let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier:douyinID) {
                NSWorkspace.shared.openApplication(at:url, configuration:.init()) { app, _ in
                    DispatchQueue.main.async {
                        guard self.round === r else { return }
                        guard let app, app.bundleIdentifier == douyinID else { self.cancel("无法启动抖音"); return }
                        self.arrive(r,player:app,cold:true)
                    }
                }
            } else { self.cancel("未找到抖音桌面端") }
        }
    }
    private func arrive(_ r: Round, player: NSRunningApplication, cold: Bool, retry: Int = 0) {
        // Check as soon as the activation has landed. Slow launches keep a
        // multi-second retry budget without penalising the warm path.
        after(retry<6 ? 0.015 : (retry<12 ? 0.05 : 0.15), r) {
            guard foreground?.processIdentifier == player.processIdentifier else {
                if retry < 26 && (foreground == nil || foreground?.processIdentifier == r.origin.app.processIdentifier) {
                    if retry==10 || retry==18 {
                        Trace.write("重试激活抖音")
                        Destination(player).restore(attempt:2)
                    }
                    self.arrive(r, player:player, cold:cold, retry:retry+1)
                } else { self.cancel("未切换到抖音") }
                return
            }
            r.opening = false
            r.player = player
            Trace.write("抖音已置前")
            if r.ending { self.finish(r); return }
            self.show(r.test ? "试切换中，5 秒后返回" : "等待回答完成")
            if r.test { self.after(5,r) { Trace.write("五秒测试到时"); self.finish(r) } }
            self.after(cold ? 3.8 : 0.55,r) {
                if !r.ending { Trace.write("播放检测=\(Player.state(player.processIdentifier))") }
            }
            // Avoid toggling autoplay while a newly launched player is loading.
            if cold {
                self.after(2.6,r) {self.resumeIfPaused(r,player:player)}
            } else {
                self.resumeIfPaused(r,player:player)
            }
        }
    }
    private func recentPause(_ player:NSRunningApplication)->Bool {
        guard let last=pausedAt else {return false}
        return last.pid==player.processIdentifier && ProcessInfo.processInfo.systemUptime-last.time < 3.6
    }
    private func resumeIfPaused(_ r:Round,player:NSRunningApplication) {
        guard !r.ending else {return}
        let recent=recentPause(player)
        guard Player.state(player.processIdentifier,recentlyPaused:recent) == .quiet else {return}
        after(0.04,r) {
            guard !r.ending,!r.resumed,foreground?.processIdentifier==player.processIdentifier,
                  Player.state(player.processIdentifier,recentlyPaused:recent) == .quiet else {return}
            r.resumed=Player.toggle(player)
            if r.resumed {self.pausedAt=nil}
            Trace.write("发送播放按键=\(r.resumed)")
        }
    }
    private func finish(_ r: Round) {
        guard !r.returning else {return}
        r.ending=true
        if r.opening {return}
        guard let player=r.player else {cancel(idle);return}
        r.returning=true
        returnWhenReady(r,player:player,check:0)
    }
    private func returnWhenReady(_ r:Round,player:NSRunningApplication,check:Int) {
        guard foreground?.processIdentifier==player.processIdentifier else {
            if r.origin.visible {cancel(idle);return}
            if check<4 {
                after(0.2,r){self.returnWhenReady(r,player:player,check:check+1)}
            } else {cancel("已保留手动切换的窗口")}
            return
        }
        let state=Player.state(player.processIdentifier,recentlyPaused:recentPause(player))
        let sent=state == .playing && Player.toggle(player)
        r.pauseSent=sent
        if sent {pausedAt=(player.processIdentifier,ProcessInfo.processInfo.systemUptime)}
        Trace.write("准备回切，播放状态=\(state) 发送暂停按键=\(sent)")
        after(sent ? 0.055 : 0,r){self.bringBack(r,player:player,attempt:0)}
    }
    private func bringBack(_ r:Round,player:NSRunningApplication,attempt:Int) {
        let current=foreground?.processIdentifier
        if current != nil && current != player.processIdentifier && current != r.origin.app.processIdentifier {
            cancel("已保留手动切换的窗口")
            return
        }
        if r.origin.app.isTerminated {cancel("提问应用已退出");return}
        Trace.write("请求置前 第\(attempt+1)次")
        r.origin.restore(attempt:attempt)
        after([0.10,0.28,0.55,0.8][attempt],r) {
            if r.origin.visible {
                Trace.write("已确认提问窗口在最前方")
                self.after(0.12,r) {
                    if !r.origin.visible && foreground?.processIdentifier == player.processIdentifier && attempt<3 {
                        self.bringBack(r,player:player,attempt:attempt+1)
                        return
                    }
                    let state=Player.state(player.processIdentifier,recentlyPaused:r.pauseSent)
                    Trace.write("复核 前台=\(r.origin.visible) 抖音=\(state)")
                    let cycle=self.sequence
                    let pid=player.processIdentifier
                    self.cancel(state == .playing && !r.pauseSent ? "已返回，抖音仍有音频" : r.test ? "试切换结束" : self.idle)
                    if r.pauseSent {
                        // This delayed diagnostic never blocks the next prompt.
                        DispatchQueue.main.asyncAfter(deadline:.now()+3.1) { [weak self] in
                            guard let self,self.sequence==cycle,self.round==nil,self.enabled else {return}
                            Trace.write("暂停后复核=\(Player.state(pid))")
                        }
                    }
                }
            } else if attempt<3 {self.bringBack(r,player:player,attempt:attempt+1)}
            else {self.cancel("未能置前，请检查原窗口")}
        }
    }
}
