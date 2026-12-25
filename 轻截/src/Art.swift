import Cocoa

func png(_ image:CGImage,_ path:String)throws{
    try NSBitmapImageRep(cgImage:image).representation(using:.png,properties:[:])!.write(to:URL(fileURLWithPath:path))
}
func makeIcon(_ dir:String)throws{
    try FileManager.default.createDirectory(atPath:dir,withIntermediateDirectories:true)
    for n in [16,32,128,256,512] {for s in [1,2] {
        let img=bitmap(CGSize(width:1024,height:1024),scale:CGFloat(n*s)/1024){
            let bg=NSBezierPath(roundedRect:CGRect(x:90,y:80,width:844,height:844),xRadius:192,yRadius:192)
            NSGraphicsContext.saveGraphicsState()
            let sh=NSShadow();sh.shadowOffset=CGSize(width:0,height:-CGFloat(n*s)/50);sh.shadowBlurRadius=CGFloat(n*s)/28
            sh.shadowColor=NSColor(white:0,alpha:0.3);sh.set();mint.setFill();bg.fill()
            NSGraphicsContext.restoreGraphicsState()
            NSGradient(starting:NSColor(srgbRed:0.14,green:0.81,blue:0.64,alpha:1),ending:NSColor(srgbRed:0,green:0.38,blue:0.34,alpha:1))!.draw(in:bg,angle:70)
            let ctx=NSGraphicsContext.current!.cgContext
            ctx.translateBy(x:512,y:502)
            NSColor.white.setStroke()
            for _ in 0..<4 {
                let p=NSBezierPath();p.lineWidth=58;p.lineCapStyle = .round
                p.move(to:CGPoint(x:-104,y:-244));p.line(to:CGPoint(x:-172,y:-244))
                p.curve(to:CGPoint(x:-244,y:-172),controlPoint1:CGPoint(x:-216,y:-244),controlPoint2:CGPoint(x:-244,y:-216))
                p.line(to:CGPoint(x:-244,y:-104));p.stroke();ctx.rotate(by:.pi/2)
            }
            for (y,w) in [(-70,260),(28,182)] {
                roundFill(CGRect(x:-130,y:y,width:w,height:50),25,.white)
            }
        }
        try png(img,dir+"/icon_\(n)x\(n)"+(s==2 ? "@2x" : "")+".png")
    }}
}
func sample(_ size:CGSize)->Canvas {
    let bounds=CGRect(origin:.zero,size:size)
    let card=CGRect(x:floor((size.width-480)/2),y:floor((size.height-432)/2),width:480,height:432)
    let img=bitmap(size,scale:2){
        NSColor(srgbRed:0.81,green:0.88,blue:0.86,alpha:1).setFill();bounds.fill()
        NSGraphicsContext.current?.cgContext.translateBy(x:card.minX,y:card.minY)
        roundFill(CGRect(origin:.zero,size:card.size),18,.white)
        label("轻截    /    练习卡片",CGPoint(x:32,y:25),.systemFont(ofSize:15,weight:.semibold),mint)
        let area=CGRect(x:28,y:64,width:424,height:166)
        let clip=NSBezierPath(roundedRect:area,xRadius:10,yRadius:10);clip.addClip()
        NSGradient(starting:NSColor(srgbRed:0.63,green:0.85,blue:0.86,alpha:1),ending:NSColor(srgbRed:1,green:0.91,blue:0.76,alpha:1))!.draw(in:area,angle:90)
        NSColor(srgbRed:1,green:0.96,blue:0.76,alpha:1).setFill()
        NSBezierPath(ovalIn:CGRect(x:295,y:85,width:74,height:74)).fill()
        for i in 0..<3 {
            let t=CGFloat(i)
            let p=NSBezierPath();p.move(to:CGPoint(x:18,y:250))
            for x in 18...460 {
                let u=CGFloat(x)
                let y=151+t*28+sin(u/64+t*4)*20+cos(u/31+t)*6
                p.line(to:CGPoint(x:u,y:y))
            }
            p.line(to:CGPoint(x:460,y:250));p.close()
            NSColor(srgbRed:0.35-t*0.15,green:0.68-t*0.12,blue:0.61-t*0.11,alpha:1).setFill();p.fill()
        }
        NSBezierPath(rect:CGRect(origin:.zero,size:card.size)).setClip()
        label("A quiet morning",CGPoint(x:30,y:253),.systemFont(ofSize:31,weight:.bold),.black)
        label("The sun rises over the hills.",CGPoint(x:31,y:307),.systemFont(ofSize:21),.darkGray)
        label("A new day begins.",CGPoint(x:31,y:340),.systemFont(ofSize:21),.darkGray)
        label("01    /    MORNING LIGHT",CGPoint(x:32,y:392),.monospacedSystemFont(ofSize:12,weight:.medium),mint)
    }
    return Canvas(image:img,bounds:bounds,windows:[card])
}
