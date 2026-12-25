import Cocoa

struct InkStyle:Codable,Equatable {
    static let colors:[NSColor] = [0xF23832,0xFF8918,0xFFCF19,0x0ABD68,0x1179FF,0x894BF6,0x191C20,0xFFFFFF].map { hex in
        NSColor(srgbRed:CGFloat(hex>>16)/255,green:CGFloat((hex>>8)&255)/255,blue:CGFloat(hex&255)/255,alpha:1)
    }
    static let widths:[CGFloat]=[1.5,3,5,8]
    static let sizes:[CGFloat]=[14,19,26,36]
    var mosaic:MosaicOptions?
    var colorIndex=0
    var weight=1
    var filled=false
    var ink:NSColor {Self.colors[colorIndex]}
    var width:CGFloat {Self.widths[weight]}
    var font:NSFont {.systemFont(ofSize:Self.sizes[weight],weight:.semibold)}
    var foreground:NSColor {filled ? ([1,2,3,7].contains(colorIndex) ? .black : .white) : ink}
    static func saved(_ tool:Tool)->Self {
        if let d=prefs.data(forKey:"style."+tool.rawValue),let s=try? JSONDecoder().decode(Self.self,from:d),
           colors.indices.contains(s.colorIndex),widths.indices.contains(s.weight) {return s}
        return Self()
    }
    func save(_ tool:Tool){prefs.set(try? JSONEncoder().encode(self),forKey:"style."+tool.rawValue)}
}
struct Mark:Equatable {
    let tool:Tool
    var points:[CGPoint]
    var style:InkStyle=InkStyle()
    var text=""
    var wrap:CGFloat=500
    var line:NSBezierPath {
        let p=NSBezierPath()
        guard let a=points.first,let b=points.last else{return p}
        p.lineWidth=style.width;p.lineCapStyle = .round;p.lineJoinStyle = .round
        switch tool {
        case .box:p.appendRect(between(a,b))
        case .oval:p.appendOval(in:between(a,b))
        case .arrow:
            p.move(to:a);p.line(to:b)
            let angle=atan2(b.y-a.y,b.x-a.x)
            let len=min(10+style.width*2.5,hypot(b.x-a.x,b.y-a.y)*0.48)
            for t in [angle-0.49,angle+0.49] {
                p.move(to:b);p.line(to:CGPoint(x:b.x-len*cos(t),y:b.y-len*sin(t)))
            }
        case .pen,.mosaic:
            p.move(to:a)
            for pt in points.dropFirst(){p.line(to:pt)}
            if points.count==1 {p.line(to:CGPoint(x:a.x+0.01,y:a.y))}
        default:break
        }
        return p
    }
    var attrs:[NSAttributedString.Key:Any] {
        let para=NSMutableParagraphStyle();para.lineBreakMode = .byCharWrapping
        return [.font:style.font,.foregroundColor:style.foreground,.paragraphStyle:para]
    }
    var frame:CGRect {
        if tool == .mosaic {return mosaicPath.boundingBoxOfPath}
        if tool == .caption {
            return CGRect(origin:points[0],size:captionSize(text,style:style,limit:wrap))
        }
        return line.bounds.insetBy(dx:-style.width/2,dy:-style.width/2)
    }
    func hit(_ p:CGPoint,interior:Bool)->Bool {
        guard frame.insetBy(dx:-6,dy:-6).contains(p) else{return false}
        if tool == .mosaic {return mosaicPath.contains(p)}
        if tool == .caption {return true}
        let path=line
        if interior && (tool == .oval || tool == .box) && path.contains(p){return true}
        return path.cgPath.copy(strokingWithWidth:style.width+11,lineCap:.round,lineJoin:.round,miterLimit:1).contains(p)
    }
    func offset(_ dx:CGFloat,_ dy:CGFloat)->Mark {
        var m=self;m.points=points.map{CGPoint(x:$0.x+dx,y:$0.y+dy)};return m
    }
    func fit(_ size:CGSize)->Mark {
        let r=frame
        return offset(clamp(r.minX,0,size.width-r.width)-r.minX,clamp(r.minY,0,size.height-r.height)-r.minY)
    }
    func paint(){
        if tool == .caption {
            let rect=frame
            if style.filled {roundFill(rect,6,style.ink)}
            (text as NSString).draw(with:rect.insetBy(dx:7,dy:4),options:[.usesLineFragmentOrigin,.usesFontLeading],attributes:attrs)
        } else {style.ink.setStroke();line.stroke()}
    }
    func selection(){
        let r=frame.insetBy(dx:-4,dy:-4)
        let path=NSBezierPath(roundedRect:r,xRadius:4,yRadius:4)
        NSColor.white.withAlphaComponent(0.85).setStroke();path.lineWidth=2;path.stroke()
        mint.setStroke();path.lineWidth=1.3;path.setLineDash([4,3],count:2,phase:0);path.stroke()
    }
}
// Use the same line wrapping, font and margins in the editor and the exported mark.
func captionSize(_ text:String,style:InkStyle,limit:CGFloat)->CGSize {
    let paragraph=NSMutableParagraphStyle()
    paragraph.lineBreakMode = .byCharWrapping
    let sample=text.isEmpty || text.hasSuffix("\n") ? text+"\u{200B}" : text
    let measured=(sample as NSString).boundingRect(
        with:CGSize(width:max(1,limit-16),height:1000000),
        options:[.usesLineFragmentOrigin,.usesFontLeading],
        attributes:[.font:style.font,.paragraphStyle:paragraph])
    let line=ceil(style.font.ascender-style.font.descender+style.font.leading)
    return CGSize(width:min(limit,max(18,ceil(measured.width)+16)),height:max(ceil(measured.height),line)+10)
}
final class CaptionEditor:NSTextView {
    var resizeHandler:(()->Void)?
    override func didChangeText(){
        super.didChangeText();resizeHandler?()
    }
    override func setMarkedText(_ string:Any,selectedRange:NSRange,replacementRange:NSRange){
        super.setMarkedText(string,selectedRange:selectedRange,replacementRange:replacementRange)
        resizeHandler?()
    }
    var complete:((Bool)->Void)?
    override func keyDown(with e:NSEvent){
        if !hasMarkedText() {
            if e.keyCode==53 {complete?(false);return}
            if e.keyCode==36 || e.keyCode==76 {
                if e.modifierFlags.contains(.shift) {insertNewline(nil)}
                else {complete?(true)}
                return
            }
        }
        super.keyDown(with:e)
    }
}
final class StyleStrip:NSView {
    override var isFlipped:Bool {true}
    var tool=Tool.pen,style=InkStyle(),selected=false
    var change:((InkStyle)->Void)?
    var remove:(()->Void)?
    init(){
        super.init(frame:CGRect(x:0,y:0,width:472,height:42))
        wantsLayer=true;layer?.shadowOpacity=0.19;layer?.shadowRadius=6;layer?.shadowOffset=CGSize(width:0,height:-2)
        toolTip="选择颜色和粗细，选中标注后可拖动，按 Delete 删除"
    }
    required init?(coder:NSCoder){fatalError()}
    override func resetCursorRects(){addCursorRect(bounds,cursor:.pointingHand)}
    override func draw(_ dirtyRect:NSRect) {
        roundFill(bounds,11,.white)
        if tool == .mosaic {drawMosaic();return}
        for (i,c) in InkStyle.colors.enumerated(){
            let r=CGRect(x:13+CGFloat(i)*27,y:12,width:18,height:18)
            if i==style.colorIndex {roundFill(r.insetBy(dx:-4,dy:-4),13,mint);roundFill(r.insetBy(dx:-2,dy:-2),11,.white)}
            roundFill(r,9,c)
            NSColor(white:0,alpha:0.14).setStroke();NSBezierPath(ovalIn:r).stroke()
        }
        roundFill(CGRect(x:235,y:10,width:1,height:22),0,.lightGray)
        for i in 0..<4 {
            let x=256+CGFloat(i)*31
            if style.weight==i {roundFill(CGRect(x:x-14,y:7,width:28,height:28),7,mint.withAlphaComponent(0.14))}
            let col:NSColor=style.weight==i ? mint : .darkGray
            if tool == .caption {
                label(String(Int(InkStyle.sizes[i])),CGPoint(x:x-8,y:13),.systemFont(ofSize:12,weight:.semibold),col)
            } else {
                let h=InkStyle.widths[i]
                roundFill(CGRect(x:x-9,y:21-h/2,width:18,height:h),h/2,col)
            }
        }
        if tool == .caption {
            roundFill(CGRect(x:372,y:7,width:50,height:28),7,style.filled ? mint : .init(white:0.94,alpha:1))
            label("底色",CGPoint(x:384,y:12),.systemFont(ofSize:13),style.filled ? .white : .darkGray)
        } else {
            label(tool.details.1,CGPoint(x:382,y:12),.systemFont(ofSize:13),.darkGray)
        }
        symbol("trash",CGPoint(x:448,y:21),selected ? .systemRed : .lightGray,15)
    }
    override func mouseDown(with e:NSEvent){
        let p=convert(e.locationInWindow,from:nil)
        if tool == .mosaic {clickMosaic(p.x);return}
        var s=style
        switch p.x {
        case 8..<224:s.colorIndex=Int((p.x-8)/27)
        case 241..<365:s.weight=Int((p.x-241)/31)
        case 370..<424 where tool == .caption:s.filled.toggle()
        case 429...472 where selected:remove?();return
        default:return
        }
        if s != style {change?(s)}
    }
}
