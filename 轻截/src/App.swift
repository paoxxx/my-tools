import Cocoa
import SwiftUI
import Carbon.HIToolbox
import ScreenCaptureKit
import ServiceManagement

final class AppDelegate:NSObject,NSApplicationDelegate,NSMenuDelegate,NSWindowDelegate {
    var item:NSStatusItem!
    var panels=[NSPanel]()
    var home:MainWindow?
    let nav=Navigation()
    let shelf:Shelf
    init(shelf:Shelf=Shelf()){self.shelf=shelf;super.init()}
    @objc func activeChanged(_ n:Notification){
        shelf.remember(n.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication)
    }
    @objc func showShelf(){showMain(true)}
    var results=[NSWindow]()
    let keys=HotkeyController()
    var capturing=false
    var batchCount=0
    var waitingForPermission=false
    var lastCaptureOK=false
    private var localShortcut:Any?
    var previous:NSRunningApplication?
    func applicationDidFinishLaunching(_ notification:Notification){
        NSApp.setActivationPolicy(.regular)
        shelf.remember(NSWorkspace.shared.frontmostApplication)
        NSWorkspace.shared.notificationCenter.addObserver(self,selector:#selector(activeChanged(_:)),name:NSWorkspace.didActivateApplicationNotification,object:nil)
        shelf.refresh()
        Timer.scheduledTimer(withTimeInterval:3600,repeats:true){[weak self] _ in self?.shelf.refresh()}
        let main=NSMenu()
        for (title,actions) in [("轻截",[("退出轻截","terminate:","q")]),("编辑",[("撤销","undo:","z"),("剪切","cut:","x"),("复制","copy:","c"),("粘贴","paste:","v"),("全选","selectAll:","a")]),("窗口",[("关闭","performClose:","w")])] {
            let menu=NSMenu(title:title)
            for (t,a,k) in actions {menu.addItem(withTitle:t,action:NSSelectorFromString(a),keyEquivalent:k)}
            main.addItem(withTitle:title,action:nil,keyEquivalent:"").submenu=menu
        }
        NSApp.mainMenu=main
        item=NSStatusBar.system.statusItem(withLength:NSStatusItem.squareLength)
        item.button?.image=NSImage(systemSymbolName:"viewfinder",accessibilityDescription:"轻截")
        item.button?.toolTip="轻截"
        let menu=NSMenu();menu.delegate=self;item.menu=menu
        var spec=EventTypeSpec(eventClass:OSType(kEventClassKeyboard),eventKind:UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetApplicationEventTarget(),{_,_,_ in
            DispatchQueue.main.async{(NSApp.delegate as? AppDelegate)?.shoot()}
            return noErr
        },1,&spec,nil,nil)
        keys.activate()
        // A focused window can receive a keyDown instead of a Carbon hotkey event.
        localShortcut=NSEvent.addLocalMonitorForEvents(matching:.keyDown){ [weak self] e in
            guard let self,!self.keys.recording,NSApp.modalWindow == nil else{return e}
            if let panel=NSApp.keyWindow as? ScreenPanel,let overlay=panel.contentView as? Overlay,
               overlay.continueIfRequested(e) {return nil}
            guard self.keys.registered,
                  UInt32(e.keyCode)==self.keys.value.code,
                  Shortcut.bits(e.modifierFlags)==self.keys.value.modifiers else {return e}
            if !e.isARepeat {self.shoot()}
            return nil
        }
        NotificationCenter.default.addObserver(self,selector:#selector(screenChanged),name:NSApplication.didChangeScreenParametersNotification,object:nil)
        if CommandLine.arguments.contains("--enable-login-item") {
            setLogin(true)
        }
        let launchEvent=NSAppleEventManager.shared().currentAppleEvent
        let login = launchEvent?.paramDescriptor(forKeyword:AEKeyword(keyAEPropData))?.enumCodeValue == OSType(keyAELaunchedAsLogInItem)
        if !login {showHome()}
    }
    func setLogin(_ enable:Bool){
        do {
            let service=SMAppService.mainApp
            if enable {
                if service.status != .enabled {try service.register()}
                if service.status == .requiresApproval {SMAppService.openSystemSettingsLoginItems()}
            } else {try service.unregister()}
        } catch {
            fail("登录项设置失败",error.localizedDescription)
        }
    }
    @objc func screenChanged(){if !panels.isEmpty {dismiss()}}
    func applicationShouldHandleReopen(_ sender:NSApplication,hasVisibleWindows flag:Bool)->Bool {showMain(nav.library);return false}
    func menuNeedsUpdate(_ menu:NSMenu){
        menu.removeAllItems()
        func add(_ title:String,_ action:Selector)->NSMenuItem {
            let entry=menu.addItem(withTitle:title,action:action,keyEquivalent:"");entry.target=self;return entry
        }
        _=add("开始截图     "+(keys.registered ? keys.value.label : "快捷键冲突"),#selector(shoot))
        let lock=add("固定上次尺寸"+(lastPixels.map{"   "+sizeLabel($0)} ?? ""),#selector(toggle))
        lock.state=fixed ? .on : .off
        menu.addItem(.separator())
        _=add("截图仓库…",#selector(showShelf))
        _=add("截图设置…",#selector(showHome))
        _=add("退出轻截",#selector(quit))
    }
    @objc func quit(){NSApp.terminate(nil)}
    @objc func toggle(){fixed.toggle();nav.revision+=1}
    @objc func showHome(){showMain(false)}
    func showMain(_ library:Bool){
        guard panels.isEmpty,!capturing,home?.attachedSheet==nil else{return}
        keys.cancel()
        if library {
            shelf.remember(NSWorkspace.shared.frontmostApplication)
            shelf.prepareForDisplay()
        }
        nav.library=library;nav.revision+=1
        let w=home ?? MainWindow(contentRect:.zero,styleMask:[.titled,.closable,.miniaturizable],backing:.buffered,defer:false)
        w.activeShelf=library ? shelf : nil
        if home==nil {
            w.isReleasedWhenClosed=false;w.title="轻截";w.appearance=NSAppearance(named:.aqua)
            let v=NSHostingView(rootView:WorkspaceView(app:self,nav:nav))
            w.contentView=v;w.setContentSize(v.fittingSize);w.center();home=w
        }
        NSApp.activate(ignoringOtherApps:true)
        if w.isMiniaturized {w.deminiaturize(nil)}
        w.makeKeyAndOrderFront(nil)
    }
    func privacy(){
        if let url=URL(string:"x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture"){NSWorkspace.shared.open(url)}
    }
    func retryCapture(){
        waitingForPermission=false
        begin(false)
    }
    func fail(_ message:String,_ info:String){
        capturing=false;NSApp.activate(ignoringOtherApps:true)
        let alert=NSAlert();alert.messageText=message;alert.informativeText=info
        alert.addButton(withTitle:"好")
        alert.runModal()
    }
    @objc func shoot(){
        guard !capturing,NSApp.modalWindow==nil else{return}
        if panels.isEmpty {begin(false);return}
        guard let active=panels.first(where:{$0.isKeyWindow})?.contentView as? Overlay else{return}
        active.saveAndContinue()
    }
    func continueCapture(_ view:Overlay,_ image:CGImage,_ pixels:CGRect,next:()->Void){
        guard !capturing,panels.contains(where:{$0.contentView === view}) else{return}
        if view.demo {Overlay.demoPixels=pixels}
        else {
            guard let data=NSBitmapImageRep(cgImage:image).representation(using:.png,properties:[:]) else {
                view.batchError="图片编码失败，已保留选框";view.needsDisplay=true;return
            }
            guard shelf.store(data,explicit:true) else {
                view.batchError=shelf.notice+"，已保留选框";view.needsDisplay=true;return
            }
            lastPixels=pixels
        }
        batchCount+=1
        dismiss()
        next()
    }
    func begin(_ demo:Bool){
        guard panels.isEmpty,!capturing else {return}
        keys.cancel()
        // Only ScreenCaptureKit asks the system for access. A preflight result
        // is not decisive, particularly after an upgrade or a settings change.
        if !demo && waitingForPermission && !CGPreflightScreenCaptureAccess() {
            showHome()
            return
        }
        previous=NSWorkspace.shared.frontmostApplication
        home?.orderOut(nil)
        batchCount=0
        scheduleCapture(demo,delay:0.18)
    }
    func scheduleCapture(_ demo:Bool,delay:Double){
        capturing=true
        DispatchQueue.main.asyncAfter(deadline:.now()+delay){
            if demo,let screen=NSScreen.main {
                self.present([(screen,sample(screen.frame.size))],true)
            } else {Task {@MainActor in await self.capture()}}
        }
    }
    @MainActor func capture() async {
        do {
            let content=try await SCShareableContent.excludingDesktopWindows(false,onScreenWindowsOnly:true)
            let rows=(CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],kCGNullWindowID) as? [[String:Any]]) ?? []
            let rects:[CGRect]=rows.compactMap {row in
                guard (row[kCGWindowLayer as String] as? Int)==0,
                      (row[kCGWindowAlpha as String] as? Double ?? 1)>0,
                      let dict=row[kCGWindowBounds as String] as? NSDictionary,
                      let rect=CGRect(dictionaryRepresentation:dict),rect.width>12,rect.height>12 else{return nil}
                return rect
            }
            var data=[(NSScreen,Canvas)]()
            let top=NSScreen.screens.first?.frame.maxY ?? 0
            for screen in NSScreen.screens {
                guard let id=screen.deviceDescription[NSDeviceDescriptionKey("NSScreenNumber")] as? CGDirectDisplayID,
                      let display=content.displays.first(where:{$0.displayID==id}) else{continue}
                let settingsID=home?.windowNumber
                let hidden=content.windows.filter {Int($0.windowID)==settingsID}
                let filter=SCContentFilter(display:display,excludingWindows:hidden)
                filter.includeMenuBar=true
                let config=SCStreamConfiguration()
                let f=screen.frame
                config.width=Int(f.width*screen.backingScaleFactor)
                config.height=Int(f.height*screen.backingScaleFactor)
                config.showsCursor=false;config.captureResolution = .best
                let shot=try await SCScreenshotManager.captureImage(contentFilter:filter,configuration:config)
                let win=rects.map{$0.offsetBy(dx:-f.minX,dy:f.maxY-top)}
                data.append((screen,Canvas(image:shot,bounds:CGRect(origin:.zero,size:f.size),windows:win)))
            }
            if data.isEmpty {fail("没有找到可截图的显示器","请确认显示器已连接，然后重新截图。");return}
            waitingForPermission=false
            lastCaptureOK=true
            present(data,false)
        } catch {
            let err=error as NSError
            lastCaptureOK=false
            if err.code == SCStreamError.Code.userDeclined.rawValue || !CGPreflightScreenCaptureAccess() {
                waitingForPermission=true
                capturing=false
                showHome()
                return
            }
            fail("暂时无法截图","\(error.localizedDescription)（\(err.domain) \(err.code)）")
        }
    }
    func present(_ data:[(NSScreen,Canvas)],_ demo:Bool){
        capturing=false;NSApp.activate(ignoringOtherApps:true)
        var focus:NSPanel?
        for (screen,canvas) in data {
            let panel=ScreenPanel(contentRect:screen.frame,styleMask:[.borderless],backing:.buffered,defer:false)
            panel.setFrame(screen.frame,display:false)
            panel.level = .screenSaver;panel.hidesOnDeactivate=false;panel.hasShadow=false
            panel.collectionBehavior=[.canJoinAllSpaces,.fullScreenAuxiliary,.stationary]
            panel.acceptsMouseMovedEvents=true;panel.isReleasedWhenClosed=false
            let v=Overlay(canvas,demo:demo)
            v.batchCount=batchCount
            v.onContinue={[weak self,weak v] image,pixels in
                guard let self,let v else{return}
                self.continueCapture(v,image,pixels){self.scheduleCapture(demo,delay:0.08)}
            }
            let scale=canvas.sx
            v.done={[weak self] t,img,r in self?.finish(t,img,r,scale,demo)}
            panel.contentView=v;panels.append(panel)
            panel.orderFrontRegardless()
            if screen.frame.contains(NSEvent.mouseLocation){focus=panel}
        }
        if let p=focus ?? panels.first {p.makeKeyAndOrderFront(nil);p.makeFirstResponder(p.contentView)}
    }
    func dismiss(){
        for panel in panels {panel.orderOut(nil);panel.contentView=nil;panel.close()}
        panels.removeAll()
        NSCursor.arrow.set()
    }
    func finish(_ t:Tool,_ img:CGImage?,_ r:CGRect,_ scale:CGFloat,_ demo:Bool){
        dismiss()
        if demo {
            if img != nil {Overlay.demoPixels=r}
            showHome()
        }
        guard let img else {if !demo {restore()};return}
        if !demo && t != .save {
            lastPixels=r
            if t != .copy && shelf.enabled,let data=NSBitmapImageRep(cgImage:img).representation(using:.png,properties:[:]) {shelf.store(data)}
        }
        switch t {
        case .copy:
            let paste=NSPasteboard.general;paste.clearContents()
            if let data=NSBitmapImageRep(cgImage:img).representation(using:.png,properties:[:]){
                paste.setData(data,forType:.png)
                if !demo {shelf.store(data)}
            }
            if !demo {restore()}
        case .save:
            let save=NSSavePanel();save.allowedContentTypes=[.png]
            let df=DateFormatter();df.dateFormat="yyyyMMdd-HHmmss"
            save.nameFieldStringValue="轻截-"+df.string(from:Date())+".png"
            save.begin {response in
                guard response == .OK,let url=save.url else{return}
                do{
                    guard let data=NSBitmapImageRep(cgImage:img).representation(using:.png,properties:[:]) else {throw CocoaError(.fileWriteUnknown)}
                    try data.write(to:url,options:.atomic)
                    if !demo {lastPixels=r;self.shelf.store(data)}
                }catch{self.fail("保存失败",error.localizedDescription)}
            }
        case .pin:
            let w=NSWindow(contentRect:CGRect(x:0,y:0,width:r.width/scale,height:r.height/scale),styleMask:[.titled,.closable,.resizable,.fullSizeContentView],backing:.buffered,defer:false)
            w.titlebarAppearsTransparent=true;w.titleVisibility = .hidden;w.isMovableByWindowBackground=true
            let view=NSImageView(image:NSImage(cgImage:img,size:.zero));view.imageScaling = .scaleProportionallyUpOrDown
            w.contentView=view;w.contentAspectRatio=r.size;w.level = .floating;w.collectionBehavior=[.canJoinAllSpaces,.fullScreenAuxiliary]
            keep(w)
        case .text:
            let w=ReadingWindow(contentRect:CGRect(x:0,y:0,width:550,height:510),styleMask:[.titled,.closable,.resizable,.miniaturizable],backing:.buffered,defer:false)
            w.title="轻截  ·  提取文字"
            w.contentView=NSHostingView(rootView:Reading(image:img))
            w.setContentSize(CGSize(width:620,height:510))
            keep(w)
        default: break
        }
    }
    func restore(){
        if let p=previous,p.processIdentifier != ProcessInfo.processInfo.processIdentifier {p.activate(options:[])}
        else if results.isEmpty {NSApp.hide(nil)}
    }
    func keep(_ w:NSWindow){
        w.isReleasedWhenClosed=false;w.delegate=self;results.append(w)
        w.center();NSApp.activate(ignoringOtherApps:true);w.makeKeyAndOrderFront(nil)
    }
    func windowWillClose(_ notification:Notification){results.removeAll{$0 === notification.object as? NSWindow}}
}
