import Cocoa

extension Overlay {
    func snapshotMarks(_ before:[Mark]){
        guard marks != before else{return}
        history.append(before)
        if history.count>60 {history.removeFirst()}
    }
    func markAt(_ p:CGPoint,_ r:CGRect)->Int? {
        guard r.contains(p) else{return nil}
        let v=CGPoint(x:p.x-r.minX,y:p.y-r.minY)
        if let i=marks.indices.reversed().first(where:{marks[$0].hit(v,interior:false)}) {return i}
        return marks.indices.reversed().first{(bar.active==nil || selected==$0) && marks[$0].hit(v,interior:true)}
    }
    func positionStrip(){
        guard let t=bar.active,!bar.isHidden else {strip.isHidden=true;return}
        strip.toolTip=t == .mosaic ? "选择涂抹或框选。方块调整颗粒，圆点调整画笔直径。退出工具后可拖动打码区域。" : "选择颜色和粗细，选中标注后可拖动，按 Delete 删除"
        strip.tool=t;strip.style=selected.map{marks[$0].style} ?? InkStyle.saved(t)
        strip.selected=selected != nil
        let b=bar.frame
        let below=b.maxY+6,above=b.minY-6-strip.frame.height
        let top=chosen.map{b.maxY <= $0.minY || $0.contains(b.origin)} ?? false
        let y=(top && above>6) || below+strip.frame.height>bounds.maxY-6 ? above : below
        let x=clamp(b.midX-strip.frame.width/2,6,bounds.width-strip.frame.width-6)
        strip.setFrameOrigin(CGPoint(x:x,y:y))
        strip.isHidden=false;strip.needsDisplay=true
    }
    func hideTools(){bar.isHidden=true;strip.isHidden=true}
    func changeStyle(_ s:InkStyle){
        guard let t=bar.active else {return}
        s.save(t)
        if t == .mosaic && s.mask.rectangle != strip.style.mask.rectangle {
            selected=nil;update();return
        }
        if let editor {
            editor.font=s.font;editor.textColor=s.foreground;editor.backgroundColor=s.filled ? s.ink : (s.colorIndex==7 ? .darkGray : .white)
            editor.insertionPointColor=s.foreground
            strip.style=s;strip.needsDisplay=true
            fitEditor();window?.makeFirstResponder(editor);return
        }
        if let i=selected,let r=chosen {
            let old=marks;marks[i].style=s;if t != .mosaic {marks[i]=marks[i].fit(r.size)};snapshotMarks(old)
        }
        update()
    }
    func deleteMark(){
        if editor != nil {endCaption(false)}
        guard let i=selected else{return}
        let old=marks;marks.remove(at:i);selected=nil;snapshotMarks(old);update()
    }
    func fitEditor(){
        guard let field=editor,let r=chosen,let scroll=field.enclosingScrollView else{return}
        let style=strip.style
        var measured=captionSize(field.string,style:style,limit:editingWidth)
        measured.width=min(editingWidth,max(ceil(style.font.pointSize)+16,measured.width))
        let origin=CGPoint(x:r.minX+editingPoint.x,y:r.minY+editingPoint.y)
        let box=CGRect(origin:origin,size:measured).placed(in:r)
        scroll.frame=box
        field.setFrameSize(CGSize(width:box.width,height:max(box.height,measured.height)))
        if let layout=field.layoutManager,let container=field.textContainer {
            layout.ensureLayout(for:container)
            let bottom=max(layout.usedRect(for:container).maxY,layout.extraLineFragmentRect.maxY)
            let h=max(measured.height,ceil(bottom)+10)
            if h != measured.height {
                measured.height=h
                scroll.frame=CGRect(origin:origin,size:measured).placed(in:r)
                field.setFrameSize(measured)
            }
        }
        scroll.contentView.scroll(to:scroll.contentView.constrainBoundsRect(scroll.contentView.bounds).origin)
        field.scrollRangeToVisible(field.selectedRange())
    }
    func editCaption(at point:CGPoint,index:Int?){
        guard let r=chosen else{return}
        selected=index;bar.active = .caption
        let s=index.map{marks[$0].style} ?? InkStyle.saved(.caption)
        let p=index.map{marks[$0].points[0]} ?? point
        let limit=min(r.width,index.map{marks[$0].wrap} ?? max(120,r.width-p.x))
        let frame=CGRect(x:r.minX+p.x,y:r.minY+p.y,width:min(36,limit),height:34).placed(in:r)
        let scroll=NSScrollView(frame:frame)
        scroll.borderType = .noBorder;scroll.hasVerticalScroller=false;scroll.hasHorizontalScroller=false
        scroll.drawsBackground=false;scroll.autohidesScrollers=true
        scroll.wantsLayer=true;scroll.layer?.borderWidth=1.5;scroll.layer?.borderColor=mint.cgColor
        scroll.layer?.cornerRadius=5;scroll.layer?.masksToBounds=true
        let field=CaptionEditor(frame:CGRect(origin:.zero,size:frame.size))
        field.isRichText=false;field.allowsUndo=true;field.isVerticallyResizable=false
        field.isHorizontallyResizable=false;field.minSize = .zero
        field.maxSize=CGSize(width:1000000,height:1000000)
        field.textContainer?.widthTracksTextView=true;field.textContainer?.heightTracksTextView=false
        field.textContainer?.lineFragmentPadding=0
        field.textContainerInset=CGSize(width:7,height:5)
        let para=NSMutableParagraphStyle();para.lineBreakMode = .byCharWrapping
        field.defaultParagraphStyle=para
        scroll.documentView=field
        field.string=index.map{marks[$0].text} ?? ""
        field.font=s.font;field.textColor=s.foreground;field.insertionPointColor=s.foreground
        field.backgroundColor=s.filled ? s.ink : (s.colorIndex==7 ? .darkGray : .white)
        field.resizeHandler={[weak self] in self?.fitEditor()}
        field.toolTip="回车完成，Shift + 回车换行，Esc 取消"
        field.complete={[weak self] save in self?.endCaption(save)}
        editingPoint=p;editingWidth=limit
        editor=field;addSubview(scroll,positioned:.below,relativeTo:bar)
        window?.makeFirstResponder(field)
        field.setSelectedRange(NSRange(location:(field.string as NSString).length,length:0))
        update();fitEditor()
    }
    func endCaption(_ commit:Bool){
        guard let field=editor,let r=chosen else{return}
        let value=field.string.trimmingCharacters(in:.whitespacesAndNewlines)
        editor=nil;field.resizeHandler=nil;field.enclosingScrollView?.removeFromSuperview();window?.makeFirstResponder(self)
        if commit {
            let old=marks
            if !value.isEmpty {
                let m=Mark(tool:.caption,points:[editingPoint],style:strip.style,text:value,wrap:editingWidth).fit(r.size)
                if let i=selected {marks[i]=m} else {marks.append(m);selected=marks.count-1}
            } else if let i=selected {marks.remove(at:i);selected=nil}
            snapshotMarks(old)
        }
        update()
    }
}
