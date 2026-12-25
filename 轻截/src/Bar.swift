import Cocoa
import SwiftUI

func roundFill(_ r: CGRect,_ radius: CGFloat,_ color: NSColor) {
    color.setFill(); NSBezierPath(roundedRect:r,xRadius:radius,yRadius:radius).fill()
}
func label(_ s:String,_ p:CGPoint,_ font:NSFont,_ color:NSColor) {
    (s as NSString).draw(at:p,withAttributes:[.font:font,.foregroundColor:color])
}
func symbol(_ name:String,_ center:CGPoint,_ color:NSColor,_ size:CGFloat = 16) {
    let config = NSImage.SymbolConfiguration(pointSize:size,weight:.medium).applying(.init(paletteColors:[color]))
    guard let img = (NSImage(systemSymbolName:name,accessibilityDescription:nil) ?? NSImage(systemSymbolName:"globe",accessibilityDescription:nil))?.withSymbolConfiguration(config) else {return}
    img.draw(in:CGRect(x:center.x-img.size.width/2,y:center.y-img.size.height/2,width:img.size.width,height:img.size.height),from:.zero,operation:.sourceOver,fraction:1,respectFlipped:true,hints:nil)
}

final class Bar:NSView {
    static let size = CGSize(width:Tool.allCases.reduce(CGFloat(38)){$0+$1.width},height:48)
    override var isFlipped:Bool {true}
    var preview = false
    var action: ((Tool)->Void)?
    var moved: ((CGPoint)->Void)?
    var active:Tool? {didSet{needsDisplay=true}}
    var showingTranslation=false {didSet{needsDisplay=true}}
    var canUndo = false {didSet{needsDisplay=true}}
    var hover:Tool? {didSet{needsDisplay=true}}
    var down:Tool?
    var start = CGPoint.zero, current = CGPoint.zero
    var dragging = false
    private var layout:[(Tool,CGRect)] {
        var x:CGFloat = 30
        return Tool.order.map { t in
            defer{x += t.width}
            return (t,CGRect(x:x,y:6,width:t.width,height:36))
        }
    }
    init(preview:Bool = false){
        super.init(frame:CGRect(origin:.zero,size:Self.size))
        self.preview = preview
        wantsLayer = true
        layer?.shadowColor = NSColor.black.cgColor
        layer?.shadowOpacity = preview ? 0.09 : 0.28
        layer?.shadowRadius = preview ? 5 : 9
        layer?.shadowOffset = CGSize(width:0,height:-2)
        addTrackingArea(NSTrackingArea(rect:.zero,options:[.mouseMoved,.mouseEnteredAndExited,.activeAlways,.inVisibleRect],owner:self))
        refresh()
    }
    required init?(coder:NSCoder){fatalError()}
    override var intrinsicContentSize:NSSize {Self.size}
    func refresh(){
        removeAllToolTips()
        for (_,r) in layout {
            addToolTip(r,owner:self,userData:nil)
        }
        needsDisplay=true
    }
    @objc(view:stringForToolTip:point:userData:) func view(_ view:NSView,stringForToolTip tag:NSView.ToolTipTag,point p:NSPoint,userData data:UnsafeMutableRawPointer?) -> String {
        guard let t = item(p) else {return ""}
        return "\(t.details.1)  \(t.details.2)  ·  拖动调整顺序"
    }
    func item(_ p:CGPoint)->Tool? {layout.first{$0.1.contains(p)}?.0}
    override func draw(_ dirtyRect:NSRect){
        roundFill(bounds,13,.white)
        for i in 0..<2 {for j in 0..<3 {
            roundFill(CGRect(x:CGFloat(11+5*i),y:CGFloat(17+6*j),width:2.6,height:2.6),1.3,NSColor(white:0.66,alpha:1))
        }}
        for (t,r) in layout where !(dragging && t == down){drawTool(t,r)}
        if dragging,let t=down {
            let r = CGRect(x:clamp(current.x-t.width/2,0,bounds.width-t.width),y:4,width:t.width,height:36)
            roundFill(r,9,NSColor(white:0.90,alpha:1)); drawTool(t,r)
        }
    }
    private func drawTool(_ t:Tool,_ r:CGRect){
        let on = (t == .translate && showingTranslation) || (t == .lock && fixed) || active == t || t == .copy
        var color = NSColor(white:0.18,alpha:1)
        if t == .translate || t == .text {color = mint}
        if t == .cancel {color = .systemRed}
        if t == .undo && !canUndo {color = .lightGray}
        if on {color = .white}
        let bg:NSColor = on ? mint : (hover == t ? mint.withAlphaComponent(0.12) : .clear)
        roundFill(r.insetBy(dx:1,dy:1),8,bg)
        let wide = t.width > 40
        if t == .caption {
            label("T",CGPoint(x:r.midX-6,y:r.midY-12),.systemFont(ofSize:19,weight:.semibold),color)
        } else {
            symbol(t.details.0, CGPoint(x:wide ? r.minX+18 : r.midX,y:r.midY),color,wide ? 15 : 16)
        }
        if wide {label(t == .translate && showingTranslation ? "原图" : t.details.1,CGPoint(x:r.minX+32,y:r.midY-9),.systemFont(ofSize:13,weight:.semibold),color)}
    }
    override func mouseMoved(with e:NSEvent){
        let p=convert(e.locationInWindow,from:nil)
        hover=item(p)
        if p.x<30 {NSCursor.openHand.set()} else {NSCursor.pointingHand.set()}
    }
    override func mouseExited(with e:NSEvent){hover=nil; NSCursor.arrow.set()}
    override func mouseDown(with e:NSEvent){
        start = convert(e.locationInWindow,from:nil)
        down=item(start); dragging=false
    }
    override func mouseDragged(with e:NSEvent){
        current = convert(e.locationInWindow,from:nil)
        let dx=current.x-start.x, dy=current.y-start.y
        guard dragging || hypot(dx,dy)>4 else {return}
        dragging=true; NSCursor.closedHand.set()
        guard let t=down else {
            if !preview {moved?(CGPoint(x:frame.minX+dx,y:frame.minY+dy))}
            return
        }
        var list = Tool.order
        if let i=list.firstIndex(of:t),let j=layout.firstIndex(where:{$0.1.minX<=current.x && current.x<$0.1.maxX}),i != j {
            let r=layout[j].1
            if (i<j && current.x>=r.midX) || (i>j && current.x<=r.midX) {
                list.remove(at:i); list.insert(t,at:j); Tool.order=list
            }
        }
        needsDisplay=true
    }
    override func mouseUp(with e:NSEvent){
        let t=down, click = !dragging
        dragging=false; down=nil; refresh(); mouseMoved(with:e)
        if click,let t,hover == t {action?(t)}
    }
}
struct SampleBar:NSViewRepresentable {
    var version:Int
    var click:(Tool)->Void
    func makeNSView(context:Context)->Bar {Bar(preview:true)}
    func updateNSView(_ v:Bar,context:Context){v.action=click; v.refresh()}
}
