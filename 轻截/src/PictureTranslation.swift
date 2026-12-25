import SwiftUI

final class ReadingWindow:NSWindow {
    override func sendEvent(_ event:NSEvent){
        if event.type == .keyDown,event.keyCode==53,attachedSheet==nil,
           (firstResponder as? NSTextView)?.hasMarkedText() != true {
            performClose(nil);return
        }
        super.sendEvent(event)
    }
}
private struct LineImage {
    let cover:CGRect
    let background:NSColor
    let text:NSAttributedString
    let rect:CGRect
}
private func paper(_ r:CGRect,_ source:CGContext)->(NSColor,NSColor) {
    guard let bytes=source.data?.assumingMemoryBound(to:UInt8.self) else{return (.white,.black)}
    var reds=[Int](),greens=[Int](),blues=[Int]()
    for row in 0...8 {
        for col in 0...16 {
            let x=Int(clamp(r.minX+CGFloat(col)*r.width/16,0,CGFloat(source.width-1)))
            let y=Int(clamp(r.minY+CGFloat(row)*r.height/8,0,CGFloat(source.height-1)))
            let k=y*source.bytesPerRow+x*4
            reds.append(Int(bytes[k]));greens.append(Int(bytes[k+1]));blues.append(Int(bytes[k+2]))
        }
    }
    let mid=reds.count/2
    let red=CGFloat(reds.sorted()[mid])/255,green=CGFloat(greens.sorted()[mid])/255,blue=CGFloat(blues.sorted()[mid])/255
    let bg=NSColor(srgbRed:red,green:green,blue:blue,alpha:1)
    return (bg,red*0.299+green*0.587+blue*0.114>0.53 ? .init(white:0.08,alpha:1) : .white)
}

func translatedImage(_ image:CGImage,lines:[TextRegion],strings:[String])->CGImage {
    let w=CGFloat(image.width),h=CGFloat(image.height),page=CGRect(x:0,y:0,width:w,height:h)
    guard let ctx=CGContext(data:nil,width:image.width,height:image.height,bitsPerComponent:8,bytesPerRow:0,space:CGColorSpace(name:CGColorSpace.sRGB)!,bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue) else{return image}
    ctx.draw(image,in:page)
    var out=[LineImage]()
    for (i,line) in lines.enumerated() {
        guard i<strings.count,!strings[i].isEmpty,strings[i] != line.text else{continue}
        let box=line.box.intersection(page)
        if box.isEmpty {continue}
        let pad=max(1,box.height*0.065)
        let mask=box.insetBy(dx:-pad,dy:-pad).intersection(page)
        let (bg,ink)=paper(mask,ctx)
        let para=NSMutableParagraphStyle();para.lineBreakMode = .byCharWrapping
        let text=strings[i].replacingOccurrences(of:"\n",with:" ")
        var right=min(w,box.maxX+max(box.width*0.55,box.height*2))
        for (j,l) in lines.enumerated() where j != i && l.box.minX>=box.maxX-1 && l.box.minY<box.maxY && l.box.maxY>box.minY {
            right=min(right,l.box.minX-2*pad)
        }
        let available=max(box.width,right-box.minX)
        var size=max(5,box.height*0.84)
        func attributed(_ fontSize:CGFloat)->NSAttributedString {
            NSAttributedString(string:text,attributes:[.font:NSFont.systemFont(ofSize:fontSize,weight:.medium),.foregroundColor:ink,.paragraphStyle:para])
        }
        var value=attributed(size)
        while size>4 && (value.size().width>available || value.size().height>mask.height) {
            size*=0.95;value=attributed(size)
        }
        let width=min(available,ceil(value.size().width)+2)
        let rect=CGRect(x:box.minX,y:box.midY-value.size().height*0.5,width:width,height:ceil(value.size().height)+1)
        out.append(LineImage(cover:mask.union(rect).intersection(page),background:bg,text:value,rect:rect))
    }
    return bitmap(page.size){
        paintImage(image,in:page)
        for item in out {roundFill(item.cover,1,item.background)}
        for item in out {
            NSGraphicsContext.saveGraphicsState()
            NSBezierPath(rect:item.cover).addClip()
            let context=NSGraphicsContext.current!.cgContext
            context.translateBy(x:item.rect.minX,y:item.rect.minY)
            context.scaleBy(x:min(1,item.rect.width/max(1,item.text.size().width)),y:1)
            item.text.draw(at:.zero)
            NSGraphicsContext.restoreGraphicsState()
        }
    }
}

struct PicturePreview:View {
    let picture:CGImage
    let translated:Bool
    @State var zoom:CGFloat=1
    @State var copied=false
    @State var failure=""
    func save(){
        let panel=NSSavePanel()
        panel.allowedContentTypes=[.png];panel.nameFieldStringValue=translated ? "轻截-译图.png" : "轻截-原图.png"
        panel.begin{response in
            if response == .OK,let path=panel.url?.path {
                do {try png(picture,path)} catch {failure=error.localizedDescription}
            }
        }
    }
    var body:some View {
        VStack(spacing:10){
            GeometryReader { g in
                let w=CGFloat(picture.width),h=CGFloat(picture.height)
                let fit=min(g.size.width/w,g.size.height/h)
                ScrollView([.horizontal,.vertical]){
                    Image(decorative:picture,scale:1).resizable().interpolation(.high)
                        .frame(width:w*fit*zoom,height:h*fit*zoom)
                        .frame(minWidth:g.size.width,minHeight:g.size.height)
                }
            }.background(Color.black.opacity(0.055)).clipShape(RoundedRectangle(cornerRadius:10))
            HStack(spacing:14){
                Button {zoom=max(1,zoom-0.5)} label:{Image(systemName:"minus.magnifyingglass")}.disabled(zoom<=1)
                Button(zoom==1 ? "适应窗口" : "×"+String(format:"%.1f",zoom)){zoom=1}
                Button {zoom=min(6,zoom+0.5)} label:{Image(systemName:"plus.magnifyingglass")}.disabled(zoom>=6)
                Spacer()
                Button {save()} label:{Label("保存",systemImage:"square.and.arrow.down")}
                Button {
                    let pb=NSPasteboard.general
                    if let data=NSBitmapImageRep(cgImage:picture).representation(using:.png,properties:[:]) {
                        pb.clearContents();copied=pb.setData(data,forType:.png)
                        DispatchQueue.main.asyncAfter(deadline:.now()+1.2){copied=false}
                    }
                } label:{Label(copied ? "已复制" : (translated ? "复制译图" : "复制原图"),systemImage:"doc.on.doc")}
            }.foregroundStyle(green).buttonStyle(.plain)
            if !failure.isEmpty {Text(failure).foregroundStyle(.red)}
        }
    }
}
