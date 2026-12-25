import SwiftUI
import Translation

// Keep the system translation session attached to the capture panel.
struct InlineTranslation:View {
    let image:CGImage
    let report:(String,CGImage?,Bool)->Void
    @State private var lines=[TextRegion]()
    @State private var config:TranslationSession.Configuration?
    var body:some View {
        Color.clear.frame(width:1,height:1).task {
            do {
                let found=try await Task.detached(priority:.userInitiated){try regions(image)}.value
                guard !Task.isCancelled else{return}
                let text=found.map(\.text).joined(separator:"\n")
                guard !text.isEmpty,let source=detected(text) else {
                    report("未识别到可翻译的文字，可重新框选",nil,false);return
                }
                let target=source.hasPrefix("zh") ? "en" : "zh-Hans"
                lines=found
                report("正在翻译…  ·  T 取消",nil,true)
                config=TranslationSession.Configuration(source:.init(identifier:source),target:.init(identifier:target))
            } catch {
                if !Task.isCancelled {report("文字识别失败，请重新框选",nil,false)}
            }
        }.translationTask(config){ session in
            do {
                try await session.prepareTranslation()
                let output=try await translateLines(lines.map(\.text),session)
                try Task.checkCancellation()
                let boxes=lines
                let result=await Task.detached(priority:.userInitiated){translatedImage(image,lines:boxes,strings:output)}.value
                if !Task.isCancelled {report("译图  ·  T 查看原图  ·  单击复制",result,false)}
            } catch {
                if !Task.isCancelled {report("翻译失败，请检查语言包或按 O 手动选语言",nil,false)}
            }
        }
    }
}
extension Overlay {
    func clearTranslation(){
        translationID=nil
        translationHost?.removeFromSuperview();translationHost=nil
        translated=nil;translationStatus="";translating=false
        bar.showingTranslation=false;needsDisplay=true
    }
    func toggleTranslation(_ r:CGRect) {
        if translating || translated != nil {clearTranslation();return}
        clearTranslation()
        guard let crop=canvas.image.cropping(to:canvas.pixels(r)) else{return}
        let input=render(crop,scale:canvas.sx,marks:marks.filter{$0.tool == .mosaic})
        let token=UUID()
        translationID=token;translating=true;translationStatus="正在识别文字…  ·  T 取消"
        selected=nil;bar.active=nil;bar.showingTranslation=true
        let host=NSHostingView(rootView:InlineTranslation(image:input){[weak self] status,result,busy in
            guard let self,self.translationID==token,self.chosen==r else{return}
            self.translationStatus=status;self.translated=result;self.translating=busy
            self.bar.showingTranslation=busy || result != nil
            self.needsDisplay=true
        })
        host.frame=CGRect(x:0,y:0,width:1,height:1)
        translationHost=host;addSubview(host,positioned:.below,relativeTo:bar)
        window?.makeFirstResponder(self);update()
    }
}
