import Cocoa

struct MosaicOptions:Codable,Equatable {
    var rectangle=false
    var density=1
    var radiusIndex=1
    var tile:CGFloat {[5,9,15,24][max(0,min(3,density))]}
    var diameter:CGFloat {[14,28,46,72][max(0,min(3,radiusIndex))]}
}
extension InkStyle {
    var mask:MosaicOptions {
        get {mosaic ?? MosaicOptions()}
        set {mosaic=newValue}
    }
}
extension Mark {
    var freehand:Bool {tool == .pen || (tool == .mosaic && !style.mask.rectangle)}
    var mosaicPath:CGPath {
        if style.mask.rectangle {return CGPath(rect:between(points[0],points.last!),transform:nil)}
        let diameter=style.mask.diameter
        if points.count==1 {
            return CGPath(ellipseIn:CGRect(x:points[0].x-diameter/2,y:points[0].y-diameter/2,width:diameter,height:diameter),transform:nil)
        }
        return line.cgPath.copy(strokingWithWidth:diameter,lineCap:.round,lineJoin:.round,miterLimit:1)
    }
}

// Only keep the small, averaged grids for the current selection. Moving the
// selection changes the source, while moving a mask only changes the clip.
final class MosaicRenderer {
    private var grids=[Int:CGImage]()
    private var region=CGRect.null
    private func average(_ image:CGImage,_ side:Int)->CGImage? {
        let w=image.width,h=image.height
        let cols=(w+side-1)/side, rows=(h+side-1)/side
        let space=CGColorSpace(name:CGColorSpace.sRGB)!
        let fmt=CGImageAlphaInfo.premultipliedLast.rawValue
        guard let source=CGContext(data:nil,width:w,height:h,bitsPerComponent:8,bytesPerRow:0,space:space,bitmapInfo:fmt),
              let grid=CGContext(data:nil,width:cols,height:rows,bitsPerComponent:8,bytesPerRow:0,space:space,bitmapInfo:fmt),
              let pixels=source.data?.assumingMemoryBound(to:UInt8.self),
              let bytes=grid.data?.assumingMemoryBound(to:UInt8.self) else {return nil}
        source.draw(image,in:CGRect(x:0,y:0,width:w,height:h))
        for j in 0..<rows {
            let y0=j*side,y1=min(h,y0+side)
            for i in 0..<cols {
                let x0=i*side,x1=min(w,x0+side)
                var r=0,g=0,b=0
                for y in y0..<y1 {
                    var p=y*source.bytesPerRow+4*x0
                    for _ in x0..<x1 {
                        r+=Int(pixels[p]);g+=Int(pixels[p+1]);b+=Int(pixels[p+2]);p+=4
                    }
                }
                let count=(x1-x0)*(y1-y0),offset=j*grid.bytesPerRow+i*4
                bytes[offset]=UInt8(r/count);bytes[offset+1]=UInt8(g/count)
                bytes[offset+2]=UInt8(b/count);bytes[offset+3]=255
            }
        }
        return grid.makeImage()
    }
    func paint(_ mark:Mark,image:CGImage,pixels:CGRect,scale:CGFloat){
        guard pixels.width>=1,pixels.height>=1,!mark.points.isEmpty else{return}
        if region != pixels {grids.removeAll();region=pixels}
        let side=max(2,Int((mark.style.mask.tile*scale).rounded()))
        if grids[side]==nil,let crop=image.cropping(to:pixels){grids[side]=average(crop,side)}
        let ctx=NSGraphicsContext.current!.cgContext
        ctx.saveGState();defer{ctx.restoreGState()}
        ctx.setShouldAntialias(false);ctx.addPath(mark.mosaicPath);ctx.clip()
        ctx.interpolationQuality = .none
        if let grid=grids[side] {
            paintImage(grid,in:CGRect(x:0,y:0,width:CGFloat(grid.width*side)/scale,height:CGFloat(grid.height*side)/scale))
        } else {
            ctx.setFillColor(NSColor.darkGray.cgColor)
            ctx.fill(CGRect(x:0,y:0,width:pixels.width/scale,height:pixels.height/scale))
        }
    }
}
extension StyleStrip {
    func drawMosaic(){
        let opt=style.mask
        for i in 0...1 {
            let on=opt.rectangle == (i==1),x=CGFloat(7+i*60)
            let c:NSColor=on ? .white : .darkGray
            roundFill(CGRect(x:x,y:6,width:58,height:30),7,on ? mint : .init(white:0.95,alpha:1))
            symbol(i==0 ? "paintbrush.pointed" : "rectangle.dashed",CGPoint(x:x+13,y:21),c,12)
            label(i==0 ? "涂抹" : "框选",CGPoint(x:x+24,y:12),.systemFont(ofSize:13,weight:.medium),c)
        }
        label("颗粒",CGPoint(x:137,y:12),.systemFont(ofSize:12),.darkGray)
        label("笔径",CGPoint(x:285,y:12),.systemFont(ofSize:12),opt.rectangle ? .lightGray : .darkGray)
        for i in 0...3 {
            let x=181+CGFloat(i)*26,d=CGFloat(5+i*3)
            for brush in [false,true] {
                let active=brush ? (opt.radiusIndex==i && !opt.rectangle) : opt.density==i
                let center=x+(brush ? 148 : 0)
                if active {roundFill(CGRect(x:center-12,y:7,width:24,height:28),6,mint.withAlphaComponent(0.14))}
                let col:NSColor=active ? mint : (brush && opt.rectangle ? .lightGray : .darkGray)
                roundFill(CGRect(x:center-d/2,y:21-d/2,width:d,height:d),brush ? d/2 : 1,col)
            }
        }
        symbol("trash",CGPoint(x:448,y:21),selected ? .systemRed : .lightGray,15)
    }
    func clickMosaic(_ x:CGFloat){
        var s=style
        switch x {
        case 7..<127:s.mask.rectangle = x>=67
        case 168..<272:s.mask.density=Int((x-168)/26)
        case 316..<420 where !s.mask.rectangle:s.mask.radiusIndex=Int((x-316)/26)
        case 429...472 where selected:remove?();return
        default:return
        }
        if s != style {change?(s)}
    }
}
final class MosaicCursors {
    private var cache=[CGFloat:NSCursor]()
    func apply(_ diameter:CGFloat){
        if let cursor=cache[diameter]{cursor.set();return}
        let side=diameter+6
        let img=NSImage(size:CGSize(width:side,height:side),flipped:false){rect in
            let ring=NSBezierPath(ovalIn:rect.insetBy(dx:3,dy:3))
            NSColor.black.withAlphaComponent(0.7).setStroke();ring.lineWidth=3;ring.stroke()
            NSColor.white.setStroke();ring.lineWidth=1.5;ring.stroke()
            return true
        }
        let cursor=NSCursor(image:img,hotSpot:CGPoint(x:side/2,y:side/2))
        cache[diameter]=cursor;cursor.set()
    }
}

extension Overlay {
    func maskCorner(_ p:CGPoint,in r:CGRect)->Int? {
        guard let i=selected,marks[i].tool == .mosaic,marks[i].style.mask.rectangle else{return nil}
        let local=CGPoint(x:p.x-r.minX,y:p.y-r.minY)
        let corners=handles(marks[i].frame)
        return [0,2,4,6].first{abs(corners[$0].x-local.x)<=6 && abs(corners[$0].y-local.y)<=6}
    }
    func drawMaskHandles(_ mark:Mark){
        guard mark.tool == .mosaic && mark.style.mask.rectangle else{return}
        let corners=handles(mark.frame)
        for index in [0,2,4,6] {
            let c=corners[index]
            roundFill(CGRect(x:c.x-4,y:c.y-4,width:8,height:8),2,.white)
            roundFill(CGRect(x:c.x-3,y:c.y-3,width:6,height:6),1,mint)
        }
    }
}
