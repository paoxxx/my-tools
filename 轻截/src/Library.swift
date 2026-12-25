import SwiftUI
import ImageIO
import ApplicationServices

struct Shot:Equatable {
    let url:URL,date:Date,bytes:Int
}
final class Shelf:ObservableObject {
    @Published var entries=[Shot]()
    @Published private(set) var revealRevision=0
    @Published var selection=[URL]()
    @Published var notice=""
    @Published var days=prefs.object(forKey:"shelfDays") as? Int ?? 7
    @Published var enabled = !prefs.bool(forKey:"shelfOff")
    @Published var target:NSRunningApplication?
    let folder:URL
    let limit:Int
    let byteCap:Int
    let fm=FileManager.default
    var total:Int {entries.reduce(0){$0+$1.bytes}}
    init(folder:URL?=nil, limit:Int=100, byteCap:Int=200_000_000){
        self.folder=folder ?? FileManager.default.urls(for:.cachesDirectory,in:.userDomainMask)[0].appendingPathComponent("local.qingjie.snap/Shots")
        self.limit=limit;self.byteCap=byteCap
    }
    func remember(_ app:NSRunningApplication?){
        if let app,app.activationPolicy == .regular,app.processIdentifier != ProcessInfo.processInfo.processIdentifier {target=app}
    }
    func prepareForDisplay(){
        refresh();notice=""
        revealRevision+=1
    }
    @discardableResult func store(_ data:Data,explicit:Bool=false)->Bool {
        guard enabled || explicit else{return false}
        guard data.count<=byteCap else {notice="图片超过容量上限，未缓存";return false}
        do {
            try fm.createDirectory(at:folder,withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
            // Preserve capture order even if the filesystem reports identical modification dates.
            let stamp=Int64(Date().timeIntervalSince1970*1_000_000)
            let file=folder.appendingPathComponent("QJ-T\(stamp)-\(UUID().uuidString).png")
            try data.write(to:file,options:.atomic)
            refresh()
            guard entries.contains(where:{$0.url==file}) else {notice="未能保留截图，请检查仓库容量";return false}
            revealRevision+=1
            return true
        }catch{notice="未能缓存截图："+error.localizedDescription;return false}
    }
    func delete(_ files:[URL]){
        for url in files where url.deletingLastPathComponent().standardizedFileURL.path==folder.standardizedFileURL.path && url.lastPathComponent.hasPrefix("QJ-") {
            do {try fm.removeItem(at:url)} catch {notice="清理失败："+error.localizedDescription}
        }
    }
    func refresh(){
        let keys:Set<URLResourceKey>=[.contentModificationDateKey,.fileSizeKey,.isRegularFileKey,.isSymbolicLinkKey]
        let urls=(try? fm.contentsOfDirectory(at:folder,includingPropertiesForKeys:Array(keys))) ?? []
        let all=urls.compactMap { u -> Shot? in
            guard u.lastPathComponent.hasPrefix("QJ-"),u.pathExtension=="png",
                  let v=try? u.resourceValues(forKeys:keys),v.isRegularFile==true,v.isSymbolicLink != true,
                  let date=v.contentModificationDate,let size=v.fileSize else{return nil}
            return Shot(url:u,date:date,bytes:size)
        }.sorted{
            if $0.date != $1.date {return $0.date>$1.date}
            return $0.url.lastPathComponent>$1.url.lastPathComponent
        }
        // Enforce retention newest first, then present the remaining files oldest first.
        var used=0
        let cutoff=Date().addingTimeInterval(-Double(days)*86400)
        let keep=all.prefix{ s in used+=s.bytes;return s.date>cutoff && used<=byteCap }.prefix(limit)
        let obsolete=all.dropFirst(keep.count).map(\.url)
        delete(obsolete)
        let current=all.reversed().filter{fm.fileExists(atPath:$0.url.path)}
        if entries != current {entries=current}
        let valid=Set(current.map(\.url))
        selection=selection.filter{valid.contains($0)}
    }
    func range(_ start:Int,_ end:Int,initial:[URL]){
        guard entries.indices.contains(start),entries.indices.contains(end) else{return}
        let segment=stride(from:start,through:end,by:start<=end ? 1 : -1).map{entries[$0].url}
        if initial.contains(entries[start].url) {selection=initial.filter{!segment.contains($0)}}
        else {selection=initial+segment.filter{!initial.contains($0)}}
    }
    func selectAll(){selection=entries.map(\.url);notice=""}
    func write(_ board:NSPasteboard)->Bool {
        guard !selection.isEmpty else{return false}
        var items=[NSPasteboardItem]()
        for url in selection {
            guard let data=try? Data(contentsOf:url,options:.mappedIfSafe) else {refresh();notice="部分截图已过期，请重新选择";return false}
            let item=NSPasteboardItem()
            item.setString(url.absoluteString,forType:.fileURL)
            item.setData(data,forType:.png)
            items.append(item)
        }
        board.clearContents()
        guard board.writeObjects(items) else {notice="复制失败，请重试";return false}
        notice="已复制 \(items.count) 张，可按 ⌘V 粘贴"
        return true
    }
    func paste(){
        guard write(.general) else{return}
        guard let dest=target,!dest.isTerminated else {notice="已复制，请切到目标应用按 ⌘V";return}
        guard AXIsProcessTrusted() else {
            let a=NSAlert();a.messageText="已复制 \(selection.count) 张截图"
            a.informativeText="可直接切到目标应用按 ⌘V。若要让轻截代按 ⌘V，请在辅助功能里允许轻截，再回到目标应用选好输入位置。"
            a.addButton(withTitle:"手动粘贴");a.addButton(withTitle:"打开辅助功能设置")
            if a.runModal() == .alertSecondButtonReturn {NSWorkspace.shared.open(URL(string:"x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility")!)}
            return
        }
        let revision=NSPasteboard.general.changeCount
        guard dest.activate(options:[]) else{return}
        DispatchQueue.main.asyncAfter(deadline:.now()+0.28){
            guard NSWorkspace.shared.frontmostApplication?.processIdentifier==dest.processIdentifier,
                  !dest.isTerminated,revision==NSPasteboard.general.changeCount,
                  let down=CGEvent(keyboardEventSource:nil,virtualKey:9,keyDown:true),
                  let up=CGEvent(keyboardEventSource:nil,virtualKey:9,keyDown:false) else{return}
            down.flags = .maskCommand;up.flags = .maskCommand
            down.postToPid(dest.processIdentifier);up.postToPid(dest.processIdentifier)
        }
    }
}
final class ShotGrid:NSView {
    let shelf:Shelf
    let thumbs=NSCache<NSURL,NSImage>()
    var start:Int?,initial=[URL]()
    var last:NSEvent?,timer:Timer?
    let columns=5
    let cell=CGSize(width:150,height:137)
    override var isFlipped:Bool {true}
    override var acceptsFirstResponder:Bool {true}
    override func acceptsFirstMouse(for event:NSEvent?)->Bool {true}
    init(_ shelf:Shelf){
        self.shelf=shelf;super.init(frame:.zero)
        thumbs.countLimit=36;thumbs.totalCostLimit=13_000_000
        toolTip="单击切换选择，拖动连续选择，沿上下边缘自动滚动"
    }
    required init?(coder:NSCoder){fatalError()}
    func reload(){
        setFrameSize(CGSize(width:cell.width*CGFloat(columns),height:cell.height*CGFloat((shelf.entries.count+columns-1)/columns)))
        needsDisplay=true
    }
    func thumb(_ u:URL)->NSImage? {
        if let img=thumbs.object(forKey:u as NSURL){return img}
        guard let src=CGImageSourceCreateWithURL(u as CFURL,nil),let image=CGImageSourceCreateThumbnailAtIndex(src,0,[kCGImageSourceCreateThumbnailFromImageAlways:true,kCGImageSourceThumbnailMaxPixelSize:300,kCGImageSourceShouldCacheImmediately:true] as CFDictionary) else{return nil}
        let img=NSImage(cgImage:image,size:.zero)
        thumbs.setObject(img,forKey:u as NSURL,cost:image.bytesPerRow*image.height)
        return img
    }
    override func draw(_ dirty:NSRect){
        for (i,shot) in shelf.entries.enumerated(){
            let r=CGRect(x:CGFloat(i%columns)*cell.width+4,y:CGFloat(i/columns)*cell.height+4,width:142,height:129)
            guard dirty.intersects(r) else{continue}
            let selected=shelf.selection.firstIndex(of:shot.url)
            roundFill(r,11,.white)
            let area=r.insetBy(dx:6,dy:6).divided(atDistance:96,from:.minYEdge).slice
            roundFill(area,6,NSColor(white:0.94,alpha:1))
            if let img=thumb(shot.url){
                let s=min(area.width/img.size.width,area.height/img.size.height)
                let w=img.size.width*s,h=img.size.height*s
                img.draw(in:CGRect(x:area.midX-w/2,y:area.midY-h/2,width:w,height:h),from:.zero,operation:.sourceOver,fraction:1,respectFlipped:true,hints:nil)
            }
            label(shot.date.formatted(.dateTime.month(.twoDigits).day(.twoDigits).hour(.twoDigits(amPM:.omitted)).minute().second()),CGPoint(x:r.minX+10,y:r.maxY-22),.monospacedDigitSystemFont(ofSize:11,weight:.medium),.darkGray)
            let badge=CGRect(x:r.maxX-29,y:r.minY+7,width:22,height:22)
            roundFill(badge.insetBy(dx:-1,dy:-1),12,.white)
            roundFill(badge,11,selected==nil ? NSColor.black.withAlphaComponent(0.24) : mint)
            if let n=selected {
                let path=NSBezierPath(roundedRect:r,xRadius:11,yRadius:11)
                mint.setStroke();path.lineWidth=2.5;path.stroke()
                let str=String(n+1),font=NSFont.systemFont(ofSize:11,weight:.bold)
                label(str,CGPoint(x:badge.midX-(str as NSString).size(withAttributes:[.font:font]).width/2,y:badge.minY+4),font,.white)
            }
        }
    }
    func index(_ e:NSEvent)->Int{
        let p=convert(e.locationInWindow,from:nil)
        return max(0,Int(p.y/cell.height))*columns+min(columns-1,max(0,Int(p.x/cell.width)))
    }
    override func mouseDown(with e:NSEvent){
        let i=index(e);guard shelf.entries.indices.contains(i) else{return}
        window?.makeFirstResponder(self);initial=shelf.selection;start=i;shelf.notice=""
        shelf.range(i,i,initial:initial);needsDisplay=true
    }
    var endIndex:Int?
    func extend(){
        guard let e=last,let start else{return}
        let y=convert(e.locationInWindow,from:nil).y
        let step:CGFloat=y<visibleRect.minY+22 ? -20 : (y>visibleRect.maxY-22 ? 20 : 0)
        if step != 0 {scroll(CGPoint(x:0,y:visibleRect.minY+step))}
        guard endIndex != index(e) else{return}
        endIndex=index(e)
        shelf.range(start,min(index(e),shelf.entries.count-1),initial:initial)
        needsDisplay=true
    }
    override func mouseDragged(with e:NSEvent){
        last=e;extend()
        if timer==nil {
            let t=Timer(timeInterval:0.08,repeats:true){[weak self] _ in self?.extend()}
            timer=t;RunLoop.main.add(t,forMode:.common)
        }
    }
    override func mouseUp(with e:NSEvent){stop()}
    func stop(){endIndex=nil;timer?.invalidate();timer=nil;last=nil;start=nil;initial=[]}
    override func viewWillMove(toWindow newWindow:NSWindow?){if newWindow==nil {stop()}}
}
final class ShelfScrollView:NSScrollView {
    private var revealedRevision:Int?
    override func layout(){
        super.layout()
        // Wait for the actual viewport. Selection and status changes leave scrolling alone.
        guard let grid=documentView as? ShotGrid,window != nil,contentSize.height>0,
              revealedRevision != grid.shelf.revealRevision else{return}
        revealedRevision=grid.shelf.revealRevision
        contentView.scroll(to:CGPoint(x:0,y:max(0,grid.bounds.height-contentSize.height)))
        reflectScrolledClipView(contentView)
    }
}
struct ShelfGrid:NSViewRepresentable {
    @ObservedObject var shelf:Shelf
    func makeNSView(context:Context)->NSScrollView {
        let sc=ShelfScrollView();sc.hasVerticalScroller=true;sc.autohidesScrollers=true;sc.drawsBackground=false
        let grid=ShotGrid(shelf);sc.documentView=grid;grid.reload();return sc
    }
    func updateNSView(_ v:NSScrollView,context:Context){
        (v.documentView as? ShotGrid)?.reload()
        v.needsLayout=true
    }
}

struct ShelfView:View {
    @ObservedObject var shelf:Shelf
    @State private var pending=[URL]()
    @State private var confirm=false
    var body:some View {
        VStack(spacing:14){
            HStack(spacing:12){
                Image(systemName:"photo.stack").font(.title).foregroundStyle(green)
                VStack(alignment:.leading,spacing:3){
                    Text("截图仓库").font(.title2.bold())
                    Text("\(shelf.entries.count) 张  ·  "+ByteCountFormatter.string(fromByteCount:Int64(shelf.total),countStyle:.file)+"  ·  最多 100 张 / 200 MB").font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                Picker("保留",selection:Binding(get:{shelf.days},set:{n in
                    shelf.days=n;prefs.set(n,forKey:"shelfDays");shelf.refresh()
                })){ForEach([1,3,7,14,30],id:\.self){n in Text("\(n) 天").tag(n)}}.fixedSize()
                Toggle("自动缓存",isOn:Binding(get:{shelf.enabled},set:{v in shelf.enabled=v;prefs.set(!v,forKey:"shelfOff")})).toggleStyle(.switch)
            }
            Divider()
            HStack(spacing:16){
                Text("从旧到新排列，单击或拖动多选，按编号粘贴").foregroundStyle(.secondary)
                Spacer()
                Button("全选"){shelf.selectAll()}.disabled(shelf.entries.isEmpty)
                Button("取消选择"){shelf.selection=[];shelf.notice=""}.disabled(shelf.selection.isEmpty)
                Button("删除所选"){pending=shelf.selection;confirm=true}.disabled(shelf.selection.isEmpty)
                Button("清空仓库"){pending=shelf.entries.map(\.url);confirm=true}.foregroundStyle(.red).disabled(shelf.entries.isEmpty)
            }.buttonStyle(.plain).foregroundStyle(green)
            ZStack {
                ShelfGrid(shelf:shelf)
                if shelf.entries.isEmpty {
                    VStack(spacing:12){
                        Image(systemName:"photo.on.rectangle.angled").font(.system(size:42)).foregroundStyle(green)
                        Text(shelf.enabled ? "还没有截图" : "自动缓存已关闭").font(.headline)
                        Text("开启后，复制、保存、贴图、提取文字和翻译的截图都会出现在这里。").foregroundStyle(.secondary)
                    }
                }
            }.frame(width:770,height:413)
            Divider()
            HStack(spacing:16){
                VStack(alignment:.leading,spacing:5){
                    Text("已选 \(shelf.selection.count) 张").bold()
                    Text(shelf.notice.isEmpty ? "每小时清理过期截图，超限时先删除最早的截图" : shelf.notice).font(.caption).foregroundStyle(.secondary).lineLimit(2)
                }
                Spacer()
                Group{
                    Button("复制所选  ⌘C"){_=shelf.write(.general)}.controlSize(.large)
                    Button {shelf.paste()} label:{Label("粘贴到 "+(shelf.target?.localizedName ?? "上一应用"),systemImage:"doc.on.clipboard").lineLimit(1)}.buttonStyle(Primary()).frame(maxWidth:230).help("将所选图片复制并粘贴到上一个应用，需要辅助功能权限")
                }.disabled(shelf.selection.isEmpty).opacity(shelf.selection.isEmpty ? 0.5 : 1)
            }
        }.frame(width:770).padding(22).background(fog).foregroundStyle(ink).tint(green).environment(\.colorScheme,.light)
        .alert("删除 \(pending.count) 张缓存截图？",isPresented:$confirm){
            Button("取消",role:.cancel){}
            Button("删除",role:.destructive){shelf.notice="";shelf.delete(pending);shelf.refresh()}
        } message:{Text("此操作无法撤销。另存的图片不受影响。")}
    }
}
