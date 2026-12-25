import Cocoa

final class ScreenPanel:NSPanel {
    override var canBecomeKey:Bool {true}
    override var canBecomeMain:Bool {true}
}
final class Overlay:NSView {
    override var isFlipped:Bool {true}
    override var acceptsFirstResponder:Bool {true}
    override func acceptsFirstMouse(for event:NSEvent?)->Bool {true}
    let canvas:Canvas
    let bar=Bar()
    let strip=StyleStrip()
    let mosaicRenderer=MosaicRenderer()
    let brushCursors=MosaicCursors()
    var history=[[Mark]]()
    var selected:Int?
    var editor:CaptionEditor?
    var editingPoint=CGPoint.zero
    var editingWidth:CGFloat=0
    var done:((Tool,CGImage?,CGRect)->Void)?
    var translationHost:NSView?
    var translationID:UUID?
    var translated:CGImage?
    var translating=false
    var translationStatus=""
    var quickClick=false
    var onContinue:((CGImage,CGRect)->Void)?
    let captureKey=Shortcut.saved
    var batchCount=0
    var batchError=""
    var chosen:CGRect? {
        didSet {if translationID != nil && chosen != oldValue {clearTranslation()}}
    }
    var hover:CGRect?
    var anchor=CGPoint.zero, original=CGRect.zero
    var originalMarks=[Mark]()
    var marks=[Mark]() {
        didSet {
            if translationID != nil && marks.filter({$0.tool == .mosaic}) != oldValue.filter({$0.tool == .mosaic}) {clearTranslation()}
        }
    }
    var drawing:Mark?
    var locked = false
    static var demoPixels:CGRect?
    var demo = false
    var remembered:CGRect? {demo ? Self.demoPixels : lastPixels}
    var tooLarge = false
    enum Mode {case idle, create, move, resize(Int), draw, shiftMark(Int), resizeMask(Int,Int)}
    var mode:Mode = .idle
    var offset:CGPoint {
        get {NSPointFromString(prefs.string(forKey:"barOffset") ?? "")}
        set {prefs.set(NSStringFromPoint(newValue),forKey:"barOffset")}
    }
    init(_ canvas:Canvas,demo:Bool = false){
        self.canvas=canvas; self.demo=demo
        super.init(frame:canvas.bounds)
        addSubview(bar);addSubview(strip)
        strip.change={[weak self] s in self?.changeStyle(s)}
        strip.remove={[weak self] in self?.deleteMark()}
        bar.action = {[weak self] in self?.performTool($0)}
        bar.moved = {[weak self] p in
            guard let self,let r=self.chosen else{return}
            let new=self.fit(p),base=self.defaultBar(r)
            self.offset=CGPoint(x:new.x-base.x,y:new.y-base.y)
            self.bar.setFrameOrigin(new);self.positionStrip()
        }
        addTrackingArea(NSTrackingArea(rect:.zero,options:[.mouseEnteredAndExited,.mouseMoved,.activeAlways,.inVisibleRect],owner:self))
        if fixed,let last=remembered {
            if canvas.fits(last) {chosen=canvas.points(last); locked=true}
            else {tooLarge=true}
        }
        update()
    }
    required init?(coder:NSCoder){fatalError()}
    func fit(_ p:CGPoint)->CGPoint {
        CGRect(origin:p,size:bar.frame.size).placed(in:bounds.insetBy(dx:8,dy:8)).origin
    }
    func defaultBar(_ r:CGRect)->CGPoint {
        let h=bar.frame.height, w=bar.frame.width
        let y = r.maxY+h+18 <= bounds.height ? r.maxY+10 : (r.minY>h+18 ? r.minY-h-10 : r.maxY-h-12)
        return fit(CGPoint(x:r.maxX-w,y:y))
    }
    func update(){
        bar.isHidden = chosen == nil
        if let r=chosen {
            let base=defaultBar(r)
            bar.setFrameOrigin(fit(CGPoint(x:base.x+offset.x,y:base.y+offset.y)))
        }
        positionStrip()
        bar.canUndo = !history.isEmpty
        bar.needsDisplay=true
        needsDisplay=true
    }
    func handles(_ r:CGRect)->[CGPoint] {
        [CGPoint(x:r.minX,y:r.minY),CGPoint(x:r.midX,y:r.minY),CGPoint(x:r.maxX,y:r.minY),
         CGPoint(x:r.maxX,y:r.midY),CGPoint(x:r.maxX,y:r.maxY),CGPoint(x:r.midX,y:r.maxY),
         CGPoint(x:r.minX,y:r.maxY),CGPoint(x:r.minX,y:r.midY)]
    }
    func handle(_ p:CGPoint,_ r:CGRect)->Int? {
        if locked || bar.active != nil {return nil}
        return handles(r).firstIndex{abs($0.x-p.x)<=7 && abs($0.y-p.y)<=7}
    }
    override func draw(_ dirtyRect:NSRect){
        paintImage(canvas.image,in:bounds)
        NSColor.black.withAlphaComponent(0.46).setFill()
        let shade=NSBezierPath(rect:bounds)
        let region=chosen ?? hover
        if let r=region {shade.appendRect(r)}
        shade.windingRule = .evenOdd; shade.fill()
        if let r=region {
            NSGraphicsContext.saveGraphicsState()
            NSBezierPath(rect:r).addClip()
            NSGraphicsContext.current?.cgContext.translateBy(x:r.minX,y:r.minY)
            if let translated {paintImage(translated,in:CGRect(origin:.zero,size:r.size))}
            func drawMark(_ m:Mark){
                if m.tool == .mosaic {
                    mosaicRenderer.paint(m,image:canvas.image,pixels:canvas.pixels(r),scale:canvas.sx)
                } else {m.paint()}
            }
            for (i,m) in marks.enumerated() where (i != selected || editor==nil) && (translated==nil || m.tool != .mosaic) {drawMark(m)}
            if let i=selected,editor==nil {marks[i].selection();drawMaskHandles(marks[i])}
            if let m=drawing {drawMark(m)}
            NSGraphicsContext.restoreGraphicsState()
            let border=NSBezierPath(rect:r.insetBy(dx:1,dy:1))
            edge.setStroke(); border.lineWidth=2; border.stroke()
            if chosen != nil && !locked && bar.active == nil {
                for p in handles(r) {
                    roundFill(CGRect(x:p.x-4,y:p.y-4,width:8,height:8),2,.white)
                    roundFill(CGRect(x:p.x-3,y:p.y-3,width:6,height:6),1,mint)
                }
            }
            let info = editor != nil ? "回车完成   ·   Shift + 回车换行   ·   Esc 取消" : (locked ? "已固定   " : "") + sizeLabel(canvas.pixels(r)) + " px"
            let hint=translationStatus.isEmpty ? captureKey.label+" 保存并继续" : translationStatus
            let suffix=editor != nil || chosen==nil ? "" : "   ·   "+hint
            let count=batchCount>0 && chosen != nil ? "   ·   已连截 \(batchCount) 张" : ""
            badge(batchError.isEmpty ? info+suffix+count : batchError,x:r.minX,y:r.minY>=36 ? r.minY-34 : r.minY+10)
        }
        if chosen == nil {
            let tip = tooLarge ? "上次尺寸超出屏幕，按 L 解除固定或按 Esc 退出" :
                (demo ? "练习模式   ·   点击卡片或拖动框选   ·   Esc 退出" :
                (fixed ? "拖动框选首次尺寸   ·   L 取消固定   ·   Esc 退出" : "单击选窗口   ·   拖动框选   ·   L 固定尺寸   ·   Esc 退出"))
            let saved=demo ? "练习连截 \(batchCount) 张（不入库）" : "已存入仓库 \(batchCount) 张"
            badge(batchCount>0 ? saved+"  ·  继续框选后按 "+captureKey.label+"  ·  Esc 结束" : tip,x:bounds.midX,y:bounds.maxY-62,center:true)
        }
    }
    func badge(_ text:String,x:CGFloat,y:CGFloat,center:Bool=false){
        let font=NSFont.monospacedDigitSystemFont(ofSize:12,weight:.medium)
        let w=ceil((text as NSString).size(withAttributes:[.font:font]).width)+24
        let r=CGRect(x:center ? x-w/2 : x,y:y,width:w,height:27).placed(in:bounds.insetBy(dx:6,dy:6))
        roundFill(r,8,NSColor(white:0.09,alpha:0.88))
        label(text,CGPoint(x:r.minX+12,y:r.minY+5),font,.white)
    }
    func point(_ e:NSEvent)->CGPoint {
        let p=convert(e.locationInWindow,from:nil)
        return CGPoint(x:clamp(p.x,0,bounds.width),y:clamp(p.y,0,bounds.height))
    }
    override func mouseEntered(with e:NSEvent){mouseMoved(with:e)}
    override func mouseExited(with e:NSEvent){hover=nil; needsDisplay=true}
    override func mouseMoved(with e:NSEvent){
        let p=point(e)
        if (!bar.isHidden && bar.frame.contains(p)) || (!strip.isHidden && strip.frame.contains(p)){return}
        if window?.isKeyWindow == false {window?.makeKey();window?.makeFirstResponder(self)}
        if let r=chosen {
            if maskCorner(p,in:r) != nil {NSCursor.crosshair.set()}
            else if bar.active == .mosaic && r.contains(p) {
                if strip.style.mask.rectangle {NSCursor.crosshair.set()}
                else {brushCursors.apply(strip.style.mask.diameter)}
            } else if markAt(p,r) != nil {NSCursor.openHand.set()}
            else if let i=handle(p,r) {
                if i%2 == 0 {NSCursor.crosshair.set()} else if i%4==1 {NSCursor.resizeUpDown.set()} else {NSCursor.resizeLeftRight.set()}
            } else if (r.contains(p) || locked) && bar.active == nil {NSCursor.openHand.set()}
            else {NSCursor.crosshair.set()}
        } else {
            let next=canvas.snap(p)
            if next != hover {hover=next;needsDisplay=true}
            NSCursor.crosshair.set()
        }
    }
    func local(_ p:CGPoint)->CGPoint {
        CGPoint(x:p.x-original.minX,y:p.y-original.minY)
    }
    override func mouseDown(with e:NSEvent){
        quickClick=false;batchError=""
        guard !tooLarge else {NSSound.beep();return}
        if editor != nil {endCaption(true);return}
        window?.makeFirstResponder(self)
        anchor=point(e); original=chosen ?? .zero
        if let r=chosen {
            if let i=selected,let corner=maskCorner(anchor,in:r),!e.modifierFlags.contains(.option) {
                originalMarks=marks;mode = .resizeMask(i,corner);hideTools();return
            }
            if bar.active != .mosaic,let i=markAt(anchor,r),!e.modifierFlags.contains(.option){
                selected=i;bar.active=marks[i].tool
                if e.clickCount==2 && marks[i].tool == .caption {editCaption(at:local(anchor),index:i);return}
                originalMarks=marks;mode = .shiftMark(i);hideTools();needsDisplay=true;NSCursor.closedHand.set();return
            }
            selected=nil
            if let i=handle(anchor,r){originalMarks=marks;mode = .resize(i);hideTools();return}
            if r.contains(anchor),let tool=bar.active {
                if tool == .caption {editCaption(at:local(anchor),index:nil);return}
                let style=tool == .mosaic ? strip.style : InkStyle.saved(tool)
                drawing=Mark(tool:tool,points:[local(anchor)],style:style);mode = .draw;hideTools();needsDisplay=true;return
            }
            if r.contains(anchor) || locked {
                quickClick=r.contains(anchor) && bar.active==nil && !translating
                if !r.contains(anchor){
                    original=CGRect(x:anchor.x-r.width/2,y:anchor.y-r.height/2,width:r.width,height:r.height).placed(in:bounds)
                    chosen=original
                }
                mode = .move; NSCursor.closedHand.set(); hideTools();needsDisplay=true;return
            }
        }
        marks=[];history=[];selected=nil;bar.active=nil; chosen=nil; hover=canvas.snap(anchor);mode = .create;update()
    }
    override func mouseDragged(with e:NSEvent){
        let p=point(e)
        let dx=p.x-anchor.x,dy=p.y-anchor.y
        switch mode {
        case .idle:return
        case .create:
            if hypot(dx,dy)>3 {chosen=between(anchor,p);hover=nil}
        case .move:
            if quickClick && hypot(dx,dy)<3 {return}
            quickClick=false
            chosen=original.offsetBy(dx:dx,dy:dy).placed(in:bounds)
        case .resize(let i):
            var x1=original.minX,x2=original.maxX,y1=original.minY,y2=original.maxY
            if [0,6,7].contains(i){x1=min(p.x,x2-3)}
            if [2,3,4].contains(i){x2=max(p.x,x1+3)}
            if [0,1,2].contains(i){y1=min(p.y,y2-3)}
            if [4,5,6].contains(i){y2=max(p.y,y1+3)}
            chosen=CGRect(x:x1,y:y1,width:x2-x1,height:y2-y1).placed(in:bounds)
            let shift=CGPoint(x:original.minX-(chosen?.minX ?? x1),y:original.minY-(chosen?.minY ?? y1))
            marks=originalMarks.map{$0.offset(shift.x,shift.y)}
        case .resizeMask(let i,let corner):
            let corners=handles(originalMarks[i].frame)
            let opposite=corners[(corner+4)%8]
            let q=CGPoint(x:clamp(corners[corner].x+dx,0,original.width),y:clamp(corners[corner].y+dy,0,original.height))
            if abs(q.x-opposite.x)>=1 && abs(q.y-opposite.y)>=1 {marks[i].points=[opposite,q]}
        case .shiftMark(let i):
            marks[i]=originalMarks[i].offset(dx,dy).fit(original.size)
        case .draw:
            var q=local(p)
            q.x=clamp(q.x,0,original.width);q.y=clamp(q.y,0,original.height)
            if e.modifierFlags.contains(.shift),let m=drawing,(m.tool == .oval || m.tool == .box),let a=m.points.first {
                let d=min(abs(q.x-a.x),abs(q.y-a.y))
                q=CGPoint(x:a.x+(q.x<a.x ? -d:d),y:a.y+(q.y<a.y ? -d:d))
            }
            if drawing?.freehand == false,let a=drawing?.points.first {drawing?.points=[a,q]}
            else {drawing?.points.append(q)}
        }
        needsDisplay=true
    }
    override func mouseUp(with e:NSEvent){
        let end=point(e)
        if case .move=mode,quickClick,original.contains(end),hypot(end.x-anchor.x,end.y-anchor.y)<3 {
            quickClick=false;mode = .idle;update();performTool(.copy);return
        }
        quickClick=false
        if case .create=mode {
            if chosen == nil {chosen=canvas.snap(anchor)}
            if let r=chosen,(r.width<3 || r.height<3){chosen=nil}
            if chosen != nil {locked=fixed}
        }
        if case .shiftMark=mode {snapshotMarks(originalMarks)}
        if case .resizeMask=mode {snapshotMarks(originalMarks)}
        if case .resize=mode,let r=chosen {
            let dx=original.minX-r.minX,dy=original.minY-r.minY
            history=history.map{$0.map{$0.offset(dx,dy)}}
        }
        if let mark=drawing,(mark.points.count>1 || mark.freehand),
           !(mark.tool == .mosaic && mark.style.mask.rectangle && mark.frame.isEmpty) {
            let old=marks;marks.append(mark);selected=marks.count-1;snapshotMarks(old)
        }
        drawing=nil;mode = .idle;hover=nil;originalMarks=[]
        if let r=chosen {chosen=canvas.points(canvas.pixels(r))}
        update();mouseMoved(with:e)
    }
    override func rightMouseDown(with e:NSEvent){performTool(.cancel)}
    func continueIfRequested(_ e:NSEvent)->Bool {
        guard editor==nil,e.type == .keyDown,UInt32(e.keyCode)==captureKey.code,
              Shortcut.bits(e.modifierFlags)==captureKey.modifiers else{return false}
        if !e.isARepeat {saveAndContinue()}
        return true
    }
    func saveAndContinue(){
        guard case .idle=mode,editor==nil,!translating,chosen != nil else {NSSound.beep();return}
        batchError=""
        performTool(.copy,continuing:true)
    }
    override func performKeyEquivalent(with e:NSEvent)->Bool {
        if continueIfRequested(e){return true}
        if editor==nil,e.modifierFlags.contains(.command),["c","s","z"].contains(e.charactersIgnoringModifiers?.lowercased() ?? "") {
            keyDown(with:e);return true
        }
        return super.performKeyEquivalent(with:e)
    }
    override func keyDown(with e:NSEvent){
        if continueIfRequested(e){return}
        guard case .idle=mode else {if e.keyCode==53 {performTool(.cancel)};return}
        switch e.keyCode {
        case 51,117:deleteMark()
        case 53:performTool(.cancel)
        case 36,76:performTool(.copy)
        case 123...126:
            if let r=chosen {
                let n:CGFloat=e.modifierFlags.contains(.shift) ? 10 : 1
                let dx:CGFloat=e.keyCode==123 ? -n : (e.keyCode==124 ? n : 0)
                let dy:CGFloat=e.keyCode==126 ? -n : (e.keyCode==125 ? n : 0)
                if let i=selected {
                    let old=marks;marks[i]=marks[i].offset(dx/canvas.sx,dy/canvas.sy).fit(r.size);snapshotMarks(old)
                } else {chosen=canvas.points(canvas.pixels(r).offsetBy(dx:dx,dy:dy))}
                update()
            }
        default:
            let key=e.charactersIgnoringModifiers?.lowercased()
            if e.modifierFlags.contains(.command) {
                if key=="z"{performTool(.undo)}
                if key=="c"{performTool(.copy)}
                if key=="s"{performTool(.save)}
            } else if let t=Tool.allCases.first(where:{$0.details.2.lowercased()==key}) {performTool(t)}
        }
    }
    func performTool(_ t:Tool,continuing:Bool=false){
        if t == .cancel {done?(t,nil,.zero);return}
        guard case .idle=mode else {return}
        endCaption(true)
        if t == .lock {
            fixed.toggle(); tooLarge=false
            if fixed,chosen==nil,let last=remembered {
                if canvas.fits(last){chosen=canvas.points(last)} else {tooLarge=true}
            }
            locked=fixed && chosen != nil
            if locked,let r=chosen {
                if demo {Self.demoPixels=canvas.pixels(r)} else {lastPixels=canvas.pixels(r)}
            }
            update();return
        }
        guard let r=chosen else {return}
        switch t {
        case .translate:toggleTranslation(r)
        case .pen,.box,.oval,.caption,.arrow,.mosaic:selected=nil;bar.active=bar.active == t ? nil : t;update()
        case .undo:if let old=history.popLast(){marks=old;selected=nil;update()}
        default:
            let pixels=canvas.pixels(r)
            guard let crop=canvas.image.cropping(to:pixels) else {return}
            if translating && t != .text {NSSound.beep();return}
            let base=t == .text ? crop : translated ?? crop
            let outputMarks=marks.filter{m in
                if t == .text {return m.tool == .mosaic}
                return translated==nil || m.tool != .mosaic
            }
            let result = render(base,scale:canvas.sx,marks:outputMarks)
            if continuing {onContinue?(result,pixels)} else {done?(t,result,pixels)}
        }
    }
}
