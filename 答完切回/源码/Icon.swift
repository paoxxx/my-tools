import AppKit

func icon(_ active: Bool) -> NSImage {
    NSImage(size: NSSize(width:1024,height:1024),flipped:false) { _ in
        func color(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat) -> NSColor {
            NSColor(srgbRed:r/255,green:g/255,blue:b/255,alpha:1)
        }
        let shape = NSBezierPath(roundedRect:NSRect(x:90,y:90,width:844,height:844),xRadius:195,yRadius:195)
        NSGraphicsContext.saveGraphicsState()
        let shadow = NSShadow()
        shadow.shadowColor = NSColor.black.withAlphaComponent(0.32)
        shadow.shadowOffset = NSSize(width:0,height:-16)
        shadow.shadowBlurRadius = 30
        shadow.set()
        NSColor.black.setFill()
        shape.fill()
        NSGraphicsContext.restoreGraphicsState()
        let shades = active ? [color(62,220,255),color(31,122,255),color(59,49,222)] : [color(95,102,117),color(57,62,74),color(36,40,47)]
        NSGradient(colors:shades)!.draw(in:shape,angle:-65)
        NSColor.white.withAlphaComponent(0.22).setStroke()
        shape.lineWidth = 5
        shape.stroke()
        let bubble = NSBezierPath()
        bubble.move(to:NSPoint(x:364,y:779))
        bubble.line(to:NSPoint(x:660,y:779))
        bubble.curve(to:NSPoint(x:814,y:625),controlPoint1:NSPoint(x:749,y:779),controlPoint2:NSPoint(x:814,y:713))
        bubble.line(to:NSPoint(x:814,y:468))
        bubble.curve(to:NSPoint(x:660,y:314),controlPoint1:NSPoint(x:814,y:381),controlPoint2:NSPoint(x:749,y:314))
        bubble.line(to:NSPoint(x:491,y:314))
        bubble.line(to:NSPoint(x:354,y:212))
        bubble.curve(to:NSPoint(x:313,y:232),controlPoint1:NSPoint(x:335,y:198),controlPoint2:NSPoint(x:313,y:204))
        bubble.line(to:NSPoint(x:313,y:323))
        bubble.curve(to:NSPoint(x:210,y:468),controlPoint1:NSPoint(x:244,y:345),controlPoint2:NSPoint(x:210,y:401))
        bubble.line(to:NSPoint(x:210,y:625))
        bubble.curve(to:NSPoint(x:364,y:779),controlPoint1:NSPoint(x:210,y:713),controlPoint2:NSPoint(x:274,y:779))
        bubble.close()
        bubble.windingRule = .evenOdd
        if active {
            bubble.move(to:NSPoint(x:422,y:646))
            bubble.curve(to:NSPoint(x:466,y:672),controlPoint1:NSPoint(x:422,y:674),controlPoint2:NSPoint(x:442,y:686))
            bubble.line(to:NSPoint(x:643,y:572))
            bubble.curve(to:NSPoint(x:643,y:518),controlPoint1:NSPoint(x:670,y:557),controlPoint2:NSPoint(x:670,y:533))
            bubble.line(to:NSPoint(x:466,y:418))
            bubble.curve(to:NSPoint(x:422,y:444),controlPoint1:NSPoint(x:442,y:404),controlPoint2:NSPoint(x:422,y:416))
            bubble.close()
        } else {
            for x in [411,542] { bubble.appendRoundedRect(NSRect(x:x,y:427,width:71,height:236),xRadius:22,yRadius:22) }
        }
        (active ? NSColor.white : color(164,171,185)).setFill()
        bubble.fill()
        return true
    }
}
