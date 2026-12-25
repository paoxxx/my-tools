import SwiftUI
import Translation

func snapshot(_ v:NSView,_ path:String)throws{
    v.layoutSubtreeIfNeeded()
    let rep=v.bitmapImageRepForCachingDisplay(in:v.bounds)!
    v.cacheDisplay(in:v.bounds,to:rep)
    try png(rep.cgImage!,path)
}
func test()throws{
    let tmp=CommandLine.arguments[2]
    prefs.removePersistentDomain(forName:"local.qingjie.tests")
    defer {prefs.removePersistentDomain(forName:"local.qingjie.tests")}
    let c=sample(CGSize(width:1000,height:720))
    let r=c.windows[0],p=c.pixels(r)
    precondition(p.size == CGSize(width:960,height:864))
    precondition(c.snap(r.origin)==r && c.snap(.zero)==c.bounds)
    precondition(c.points(p)==r)
    precondition(c.points(p.offsetBy(dx:3000,dy:15)).maxX==1000)
    precondition(!c.fits(CGRect(x:0,y:0,width:2001,height:100)))
    let crop=c.image.cropping(to:p)!
    try png(crop,tmp+"/card.png")
    let o=Overlay(c)
    let w=ScreenPanel(contentRect:c.bounds,styleMask:.borderless,backing:.buffered,defer:false)
    w.contentView=o
    func event(_ type:NSEvent.EventType,_ x:CGFloat,_ y:CGFloat)->NSEvent {
        NSEvent.mouseEvent(with:type,location:CGPoint(x:x,y:720-y),modifierFlags:[],timestamp:0,windowNumber:w.windowNumber,context:nil,eventNumber:0,clickCount:1,pressure:1)!
    }
    o.mouseDown(with:event(.leftMouseDown,300,300));o.mouseUp(with:event(.leftMouseUp,300,300))
    precondition(o.chosen==r)
    var copied:CGImage?
    o.done={tool,img,_ in precondition(tool == .copy);copied=img}
    o.mouseDown(with:event(.leftMouseDown,300,300))
    precondition(copied==nil)
    o.mouseUp(with:event(.leftMouseUp,300,300))
    precondition(copied?.width==960);copied=nil
    o.performTool(.translate)
    precondition(o.translating && o.chosen==r && copied==nil)
    o.performTool(.translate)
    precondition(o.translationHost==nil)
    if CommandLine.arguments.contains("--inline"){
        w.orderFrontRegardless()
        o.performTool(.translate)
        let until=Date().addingTimeInterval(18)
        while o.translating && Date()<until {RunLoop.main.run(until:Date().addingTimeInterval(0.1))}
        print("Inline",o.translationStatus)
        try snapshot(o,tmp+"/inline.png")
        guard let translated=o.translated else {w.orderOut(nil);exit(2)}
        print("Translated OCR",try recognize(translated))
        o.mouseDown(with:event(.leftMouseDown,300,300));o.mouseUp(with:event(.leftMouseUp,300,300))
        precondition(copied === translated && o.chosen==r)
        o.performTool(.translate);precondition(o.translated==nil)
        w.orderOut(nil);copied=nil
    }
    o.performTool(.lock)
    precondition(fixed && lastPixels==p)
    let next=Overlay(c)
    precondition(next.chosen==r && next.locked && next.handle(r.origin,r)==nil)
    o.mouseDown(with:event(.leftMouseDown,300,300));o.mouseDragged(with:event(.leftMouseDragged,312,317));o.mouseUp(with:event(.leftMouseUp,312,317))
    precondition(o.chosen==r.offsetBy(dx:12,dy:17) && copied==nil)
    o.mouseDown(with:event(.leftMouseDown,312,317));o.mouseDragged(with:event(.leftMouseDragged,300,300));o.mouseUp(with:event(.leftMouseUp,300,300))
    precondition(o.chosen==r)
    o.bar.hover=nil
    try snapshot(o,tmp+"/overlay.png")
    let x=o.bar.frame.minX,y=o.bar.frame.midY
    o.bar.mouseDown(with:event(.leftMouseDown,x+49,y))
    o.bar.mouseDragged(with:event(.leftMouseDragged,x+184,y))
    o.bar.mouseUp(with:event(.leftMouseUp,x+184,y))
    precondition(Tool.order[0] == .text && Tool.order[1] == .translate)
    Tool.order=Tool.allCases
    o.performTool(.lock);precondition(!fixed && !Overlay(c).locked && Overlay(c).chosen==nil)
    o.mouseDown(with:event(.leftMouseDown,38,48));o.mouseDragged(with:event(.leftMouseDragged,204,302));o.mouseUp(with:event(.leftMouseUp,204,302))
    precondition(o.chosen==CGRect(x:38,y:48,width:166,height:254))
    o.performTool(.arrow)
    o.mouseDown(with:event(.leftMouseDown,40,58));o.mouseDragged(with:event(.leftMouseDragged,105,96));o.mouseUp(with:event(.leftMouseUp,105,96))
    precondition(o.marks.count==1)
    o.done={_,image,pixelRect in precondition(image?.width==332 && image?.height==508)}
    o.performTool(.copy)
    print("Selection, lock, move, unlock, toolbar order, drawing and crop OK")
    o.chosen=r;o.marks=[];o.history=[];o.selected=nil;o.bar.active=nil;o.update()
    let ox=r.minX,oy=r.minY
    func drag(_ x:CGFloat,_ y:CGFloat,_ x2:CGFloat,_ y2:CGFloat) {
        o.mouseDown(with:event(.leftMouseDown,ox+x,oy+y))
        o.mouseDragged(with:event(.leftMouseDragged,ox+x2,oy+y2))
        o.mouseUp(with:event(.leftMouseUp,ox+x2,oy+y2))
    }
    func moveUndo(_ x:CGFloat,_ y:CGFloat){
        let old=o.marks
        drag(x,y,x+6,y+4)
        precondition(o.marks.count==old.count && o.marks.last==old.last?.offset(6,4))
        o.performTool(.undo)
        precondition(o.marks==old)
    }
    o.performTool(.box);drag(20,250,291,295)
    o.changeStyle(InkStyle(colorIndex:5,weight:3))
    precondition(o.marks[0].style.colorIndex==5 && o.marks[0].style.width==8)
    o.performTool(.undo);precondition(o.marks[0].style.colorIndex==0)
    moveUndo(20,269)
    o.performTool(.oval);o.changeStyle(InkStyle(colorIndex:4,weight:1));drag(283,78,382,175);moveUndo(283,125)
    o.performTool(.arrow);o.changeStyle(InkStyle(colorIndex:0,weight:2));drag(182,171,276,129);moveUndo(229,150)
    o.performTool(.pen);o.changeStyle(InkStyle(colorIndex:3,weight:2));drag(34,368,200,373);moveUndo(117,370)
    o.performTool(.caption);o.changeStyle(InkStyle(colorIndex:4,weight:1,filled:true))
    o.mouseDown(with:event(.leftMouseDown,ox+52,oy+94));o.editor?.string="清晨的阳光";o.endCaption(true)
    precondition(o.marks.last?.text=="清晨的阳光")
    moveUndo(60,109)
    o.editCaption(at:.zero,index:4);o.editor?.string="清晨的阳光 ☀";o.endCaption(true)
    precondition(o.marks.count==5 && o.marks[4].text=="清晨的阳光 ☀")
    o.deleteMark();precondition(o.marks.count==4);o.performTool(.undo);precondition(o.marks.count==5)
    o.performTool(.arrow)
    try snapshot(o,tmp+"/annotations.png")
    try png(render(crop,scale:2,marks:o.marks),tmp+"/marked.png")
    let boxes=try regions(crop)
    let translations=boxes.map{ region -> String in
        let s=region.text
        if s.contains("quiet") {return "一个安静的早晨"}
        if s.contains("sun") {return "太阳在山上升起。"}
        if s.contains("begins") {return "新的一天开始了。"}
        return s
    }
    let composed=translatedImage(crop,lines:boxes,strings:translations)
    try png(composed,tmp+"/composed.png")
    precondition(composed.width==crop.width && composed.height==crop.height)
    print("All five tools, drag, undo, delete, edit and image composition OK")
    o.marks=[];o.history=[];o.selected=nil;o.bar.active=nil;o.update()
    o.performTool(.caption)
    o.changeStyle(InkStyle(colorIndex:4,weight:1,filled:false))
    o.mouseDown(with:event(.leftMouseDown,ox+50,oy+105))
    let field=o.editor!
    func fieldSize()->CGSize {field.enclosingScrollView!.frame.size}
    func input(_ text:String){
        field.insertText(text,replacementRange:field.selectedRange())
    }
    let startSize=fieldSize()
    precondition(startSize.width<50 && startSize.height<50)
    try snapshot(o,tmp+"/entry.png")
    input("早安")
    let firstSize=fieldSize()
    input("，今天阳光很好")
    let longSize=fieldSize()
    precondition(longSize.width>firstSize.width && firstSize.width>startSize.width)
    try snapshot(o,tmp+"/entry-long.png")
    field.insertNewline(nil)
    let newLine=fieldSize()
    input("第二行")
    let multiSize=fieldSize()
    precondition(multiSize.height>longSize.height && newLine.height>longSize.height)
    try snapshot(o,tmp+"/entry-multi.png")
    field.selectAll(nil);input("早")
    let shrunk=fieldSize()
    precondition(shrunk.width<longSize.width && shrunk.height<multiSize.height)
    field.deleteBackward(nil)
    precondition(fieldSize()==startSize)
    input(String(repeating:"这是测试文字",count:12))
    precondition(fieldSize().width<=r.width-50 && fieldSize().height>multiSize.height)
    print("Editor empty, short, long, return, multi, shrink, wrap",startSize,firstSize,longSize,newLine,multiSize,shrunk,fieldSize())
    o.endCaption(false)
    o.editCaption(at:CGPoint(x:470,y:427),index:nil)
    o.editor!.insertText("临近边缘",replacementRange:NSRange(location:0,length:0))
    precondition(r.contains(o.editor!.enclosingScrollView!.frame))
    o.endCaption(false)
    o.performTool(.mosaic)
    func stripClick(_ px:CGFloat){
        o.strip.mouseDown(with:event(.leftMouseDown,o.strip.frame.minX+px,o.strip.frame.midY))
    }
    stripClick(381)
    precondition(o.strip.style.mask.diameter==46)
    o.mouseDown(with:event(.leftMouseDown,ox+296,oy+132))
    for pt in [CGPoint(x:321,y:105),CGPoint(x:361,y:111),CGPoint(x:340,y:144),CGPoint(x:318,y:142)] {
        o.mouseDragged(with:event(.leftMouseDragged,ox+pt.x,oy+pt.y))
    }
    o.mouseUp(with:event(.leftMouseUp,ox+318,oy+142))
    precondition(o.marks.count==1 && o.marks[0].points.count==5 && o.marks[0].hit(CGPoint(x:322,y:106),interior:true))
    stripClick(233)
    precondition(o.marks[0].style.mask.tile==15)
    stripClick(92)
    precondition(o.selected==nil && !o.marks[0].style.mask.rectangle && o.strip.style.mask.rectangle)
    drag(128,303,295,336)
    precondition(o.marks.count==2 && o.marks[1].style.mask.rectangle)
    drag(128,303,99,299)
    precondition(o.marks.count==2 && o.marks[1].frame==CGRect(x:99,y:299,width:196,height:37))
    o.performTool(.undo)
    precondition(o.marks[1].frame==CGRect(x:128,y:303,width:167,height:33))
    o.performTool(.mosaic)
    drag(150,311,150,311)
    precondition(o.selected==1)
    let coarse=render(crop,scale:2,marks:o.marks)
    stripClick(181)
    let fine=render(crop,scale:2,marks:o.marks)
    func bytes(_ img:CGImage)->Data {img.dataProvider!.data! as Data}
    precondition(bytes(coarse) != bytes(fine))
    stripClick(207)
    let finalMarks=o.marks
    let masked=render(crop,scale:2,marks:finalMarks)
    try png(masked,tmp+"/masked.png")
    o.done={t,img,_ in precondition(bytes(img!)==bytes(masked))}
    for t:Tool in [.copy,.save,.pin,.text]{o.performTool(t)}
    try snapshot(o,tmp+"/mosaic-rectangle.png")
    stripClick(30)
    o.bar.hover=nil
    try snapshot(o,tmp+"/mosaic.png")
    o.performTool(.mosaic)
    moveUndo(161,325)
    o.performTool(.mosaic)
    o.performTool(.mosaic)
    drag(92,260,173,284)
    o.performTool(.undo)
    precondition(o.marks==finalMarks)
    o.mouseDown(with:event(.leftMouseDown,ox+50,oy+50));o.mouseUp(with:event(.leftMouseUp,ox+50,oy+50))
    precondition(o.marks.count==3 && o.marks[2].mosaicPath.contains(CGPoint(x:50,y:50)))
    o.marks=finalMarks
    o.done={_,_,_ in preconditionFailure("Translation must stay in the selection")}
    o.performTool(.translate)
    precondition(o.translating && o.chosen==r && o.bar.active==nil)
    let host=o.translationHost as! NSHostingView<InlineTranslation>
    precondition(bytes(host.rootView.image)==bytes(masked))
    o.chosen=r.offsetBy(dx:5,dy:0)
    precondition(o.translationHost==nil && !o.translating && o.translated==nil)
    print("Brush, click, rectangle, movable mask, sizes, output, undo, inline masked input and invalidation OK")
    try testBatch(tmp,c,r)
    try testShelf(tmp)
    let d=AppDelegate()

    let home=NSHostingView(rootView:WorkspaceView(app:d,nav:d.nav))
    let hw=NSWindow(contentRect:CGRect(origin:.zero,size:home.fittingSize),styleMask:.borderless,backing:.buffered,defer:false)
    hw.contentView=home
    RunLoop.main.run(until:Date().addingTimeInterval(0.3))
    func press(_ code:UInt16,_ letter:String,_ mods:NSEvent.ModifierFlags){
        let ev=NSEvent.keyEvent(with:.keyDown,location:.zero,modifierFlags:mods,timestamp:0,windowNumber:hw.windowNumber,context:nil,characters:letter,charactersIgnoringModifiers:letter,isARepeat:false,keyCode:code)!
        NSApp.sendEvent(ev)
    }
    let keys=d.keys
    precondition(keys.value == .standard)
    keys.start()
    press(0,"a",[])
    precondition(keys.recording && !keys.warning.isEmpty)
    press(0,"a",[.control])
    print("Control A",keys.value.label,keys.registered,keys.warning)
    precondition(!keys.recording && keys.value == .standard)
    keys.start()
    press(11,"b",[.control,.option,.shift])
    precondition(keys.registered && keys.value.label=="⌃ ⌥ ⇧ B" && Shortcut.saved==keys.value)
    keys.start()
    press(53,"\u{1b}",[])
    precondition(!keys.recording && keys.registered && keys.value.label=="⌃ ⌥ ⇧ B")
    keys.start()
    press(0,"a",[.control])
    precondition(keys.value == .standard || !keys.warning.isEmpty)
    print("Shortcut edit, save, cancel and restore OK",keys.value.label, keys.registered)
    try snapshot(home,tmp+"/home.png")
    print("Home",home.frame)
    let reading=NSHostingView(rootView:Reading(image:crop))
    hw.contentView=reading
    hw.setContentSize(CGSize(width:550,height:510))
    RunLoop.main.run(until:Date().addingTimeInterval(1.5))
    try snapshot(reading,tmp+"/reading.png")
    let result=try recognize(crop)
    print("Vision:",result)
    precondition(result.lowercased().contains("morning"))
    if CommandLine.arguments.count>3,let img=NSImage(contentsOfFile:CommandLine.arguments[3])?.cgImage(forProposedRect:nil,context:nil,hints:nil) {
        let str=try recognize(img)
        print("Photo OCR",["提取文字","翻译","语音输入","发送","睡觉"].filter{str.contains($0)})
    }
    Task {@MainActor in
        let state=await LanguageAvailability().status(from:.init(identifier:"en"),to:.init(identifier:"zh-Hans"))
        print("EN to ZH:",state)
        exit(0)
    }
    RunLoop.main.run(until:Date().addingTimeInterval(5))
}

func testShelf(_ tmp:String)throws{
    let folder=URL(fileURLWithPath:tmp).appendingPathComponent(UUID().uuidString)
    let s=Shelf(folder:folder,limit:20)
    defer {try? FileManager.default.removeItem(at:folder)}
    func data(_ name:String)throws->Data {try Data(contentsOf:URL(fileURLWithPath:tmp+"/"+name+".png"))}
    s.enabled=false
    s.store(try data("card"));precondition(s.entries.isEmpty)
    s.enabled=true
    let samples=["card","overlay","entry","entry-long","mosaic","marked","annotations","composed","masked","entry-multi"]
    var urls=[URL]()
    for name in samples+samples {
        let image=try data(name)
        precondition(s.store(image))
        let newest=s.entries.last!.url
        let saved=try Data(contentsOf:newest)
        precondition(image==saved)
        urls.append(newest)
    }
    // A fresh scan must preserve the sequence, even when timestamps coincide.
    let start=Date(timeIntervalSinceNow:-60)
    for (index,url) in urls.enumerated() {
        let date=start.addingTimeInterval(Double(min(index,17))*3)
        try FileManager.default.setAttributes([.modificationDate:date],ofItemAtPath:url.path)
    }
    let reopened=Shelf(folder:folder)
    reopened.refresh()
    precondition(reopened.entries.map(\.url)==urls)
    s.refresh()
    precondition(s.entries.map(\.url)==urls)
    s.range(4,1,initial:[])
    precondition(s.selection==Array(urls[1...4].reversed()))
    s.range(2,4,initial:s.selection)
    precondition(s.selection==[urls[1]])
    s.range(5,7,initial:s.selection)
    let board=NSPasteboard.withUniqueName()
    defer {board.releaseGlobally()}
    let d=AppDelegate(shelf:s)
    d.nav.library=true
    let view=NSHostingView(rootView:WorkspaceView(app:d,nav:d.nav))
    let w=MainWindow(contentRect:CGRect(origin:.zero,size:view.fittingSize),styleMask:.borderless,backing:.buffered,defer:false)
    w.contentView=view;w.board=board;w.activeShelf=s
    func key(_ c:String,_ code:UInt16)->Bool {
        let event=NSEvent.keyEvent(with:.keyDown,location:.zero,modifierFlags:.command,timestamp:0,windowNumber:w.windowNumber,context:nil,characters:c,charactersIgnoringModifiers:c,isARepeat:false,keyCode:code)!
        return w.performKeyEquivalent(with:event)
    }
    precondition(key("c",8) && board.pasteboardItems?.count==4)
    for (i,item) in board.pasteboardItems!.enumerated(){
        let original=try Data(contentsOf:s.selection[i])
        precondition(item.data(forType:.png)==original && item.string(forType:.fileURL)==s.selection[i].absoluteString)
    }
    s.notice=""

    func settle(){
        view.layoutSubtreeIfNeeded()
        RunLoop.main.run(until:Date().addingTimeInterval(0.2))
    }
    func findGrid(_ v:NSView)->ShotGrid? {
        if let grid=v as? ShotGrid {return grid}
        for child in v.subviews {if let grid=findGrid(child){return grid}}
        return nil
    }
    settle()
    let grid=findGrid(view)!
    func atBottom()->Bool {
        let rect=grid.enclosingScrollView!.documentVisibleRect
        return rect.minY>0 && abs(rect.maxY-grid.bounds.maxY)<1
    }
    precondition(atBottom())
    let chosen=s.selection
    s.range(15,19,initial:[])
    settle()
    precondition(s.selection==Array(urls.suffix(5)) && atBottom())
    try snapshot(view,tmp+"/shelf.png")
    grid.scroll(.zero)
    precondition(key("a",0) && s.selection==urls)
    precondition(key("c",8) && board.pasteboardItems!.map{$0.string(forType:.fileURL)}==urls.map(\.absoluteString))
    let revision=board.changeCount
    settle()
    precondition(grid.enclosingScrollView!.documentVisibleRect.minY==0)
    s.prepareForDisplay()
    settle()
    precondition(atBottom())
    grid.scroll(.zero)
    s.selection=chosen
    let next=try data("card")
    precondition(s.store(next))
    settle()
    precondition(atBottom() && s.entries.count==20 && s.entries.dropLast().map(\.url)==Array(urls.dropFirst()))
    precondition(!FileManager.default.fileExists(atPath:urls[0].path))
    print("Shelf: chronological reload, initial scroll, selection stability, reopen, append at capacity and all-item clipboard order OK")
    w.activeShelf=nil;d.nav.library=false
    _=key("c",8)
    precondition(board.changeCount==revision)
    s.selection=chosen
    print("Command+C, Command+A and settings shortcut isolation OK")
    try FileManager.default.setAttributes([.modificationDate:Date(timeIntervalSinceNow:-9*86400)],ofItemAtPath:urls[1].path)
    s.refresh();precondition(s.entries.count==19 && s.selection.count==3)
    let newest=s.entries.last!
    let small=Shelf(folder:folder,byteCap:newest.bytes)
    small.refresh();precondition(small.entries==[newest])
    s.refresh();precondition(s.selection.isEmpty)
    small.delete(small.entries.map(\.url));small.refresh();precondition(small.entries.isEmpty)
    print("Shelf drag order, pasteboard PNG + file URLs, expiry, count, byte cap, delete OK")
}

func testBatch(_ tmp:String,_ canvas:Canvas,_ region:CGRect)throws{
    let folder=URL(fileURLWithPath:tmp).appendingPathComponent(UUID().uuidString)
    let shelf=Shelf(folder:folder),oldFixed=fixed,oldPixels=lastPixels
    defer {try? FileManager.default.removeItem(at:folder);fixed=oldFixed;lastPixels=oldPixels}
    fixed=false
    let app=AppDelegate(shelf:shelf)
    let boardRevision=NSPasteboard.general.changeCount
    var advances=0
    func attach(_ d:AppDelegate)->Overlay {
        let panel=ScreenPanel(contentRect:canvas.bounds,styleMask:.borderless,backing:.buffered,defer:false)
        panel.isReleasedWhenClosed=false
        let view=Overlay(canvas)
        panel.contentView=view;d.panels.append(panel)
        view.onContinue={[weak view] image,rect in
            d.continueCapture(view!,image,rect){advances+=1}
        }
        return view
    }
    func key(_ repeatKey:Bool=false,_ flags:NSEvent.ModifierFlags = .control)->NSEvent {
        NSEvent.keyEvent(with:.keyDown,location:.zero,modifierFlags:flags,timestamp:0,windowNumber:0,context:nil,characters:"a",charactersIgnoringModifiers:"a",isARepeat:repeatKey,keyCode:0)!
    }
    let first=attach(app)
    first.chosen=region;first.update()
    precondition(!first.continueIfRequested(key(false,.command)) && advances==0 && shelf.entries.isEmpty)
    precondition(first.performKeyEquivalent(with:key(true)) && advances==0)
    precondition(first.performKeyEquivalent(with:key()))
    precondition(app.panels.isEmpty && advances==1 && app.batchCount==1 && shelf.entries.count==1)
    let saved=shelf.entries[0].url
    let firstData=try Data(contentsOf:saved)
    let second=attach(app)
    precondition(second.chosen==nil)
    second.chosen=CGRect(x:52,y:56,width:123,height:98)
    second.batchCount=app.batchCount;second.update()
    try snapshot(second,tmp+"/batch.png")
    second.performTool(.lock)
    shelf.enabled=false
    second.keyDown(with:key())
    let after=try Data(contentsOf:saved)
    precondition(advances==2 && app.batchCount==2 && shelf.entries.count==2 && firstData==after)
    precondition(shelf.entries.first?.url==saved && shelf.entries.last?.url != saved)
    let third=attach(app)
    precondition(third.locked && third.chosen==second.chosen && third.marks.isEmpty)
    third.editCaption(at:CGPoint(x:10,y:10),index:nil)
    precondition(!third.continueIfRequested(key()))
    third.endCaption(false)
    app.dismiss()
    let capped=AppDelegate(shelf:Shelf(folder:folder,byteCap:1))
    let failed=attach(capped)
    failed.chosen=region;failed.keyDown(with:key())
    precondition(!failed.batchError.isEmpty && failed.chosen==region && advances==2 && capped.panels.count==1)
    capped.dismiss()
    precondition(NSPasteboard.general.changeCount==boardRevision)
    print("Quick capture: Control+A, Command+A ignored, two distinct shots, retained first, lock, explicit save, editor, repeat, failed write and unchanged clipboard OK")
}
