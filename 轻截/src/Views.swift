import SwiftUI
import Translation
import NaturalLanguage
import ServiceManagement

let green = Color(nsColor:mint)
let ink = Color(red:0.09,green:0.17,blue:0.17)
let fog = Color(red:0.956,green:0.967,blue:0.966)
struct Primary:ButtonStyle {
    func makeBody(configuration:Configuration)->some View {
        configuration.label.font(.system(size:14,weight:.semibold))
            .foregroundStyle(.white).padding(.horizontal,18).frame(height:36)
            .background(green.opacity(configuration.isPressed ? 0.7 : 1),in:RoundedRectangle(cornerRadius:10))
    }
}
struct Tile<Content:View>:View {
    @ViewBuilder var content:()->Content
    var body:some View {
        VStack(alignment:.leading,spacing:12,content:content).padding(18)
            .frame(maxWidth:.infinity,alignment:.leading)
            .background(.white,in:RoundedRectangle(cornerRadius:16))
            .overlay(RoundedRectangle(cornerRadius:16).stroke(.black.opacity(0.05)))
    }
}
struct Home:View {
    let app:AppDelegate
    @State var version = 0
    private var allowed:Bool {app.lastCaptureOK || CGPreflightScreenCaptureAccess()}
    @State var hint = "拖动按钮调整顺序，截图时拖动左侧六个点可移动整条工具栏。"
    var body:some View {
        VStack(alignment:.leading,spacing:24) {
            HStack(spacing:10) {
                Label("截图设置",systemImage:"slider.horizontal.3").font(.title2.bold())
                Spacer()
                Button("练习一下"){app.begin(true)}.foregroundStyle(green)
            }
            Tile {
                HStack {
                    Label("截图工具栏",systemImage:"slider.horizontal.3").font(.headline)
                    Spacer()
                    Button("恢复默认"){Tool.order=Tool.allCases;prefs.removeObject(forKey:"barOffset");version+=1;hint="已恢复默认按钮顺序和工具栏位置。"}.buttonStyle(.plain).foregroundStyle(green)
                }
                SampleBar(version:version){tool in
                    if tool == .lock {fixed.toggle(); version+=1}
                    hint="\(tool.details.1)   ·   \(tool.details.2)     在「练习一下」里试用，拖动这里的按钮即可排序。"
                }.frame(width:Bar.size.width,height:48).padding(.vertical,4)
                Text(hint).foregroundStyle(.secondary).font(.system(size:12))
            }
            Tile {
                HStack(spacing:12) {
                    Image(systemName:fixed ? "lock.fill" : "macwindow").frame(width:32,height:32).foregroundStyle(green).background(green.opacity(0.09),in:RoundedRectangle(cornerRadius:8))
                    VStack(alignment:.leading,spacing:4){
                        HStack {
                            Text("固定上次尺寸").font(.headline)
                            if let r=lastPixels {Text(sizeLabel(r)+" px").font(.system(size:12,design:.monospaced)).foregroundStyle(green)}
                        }
                        Text(fixed ? (lastPixels == nil ? "先框选一次，下一张沿用相同宽高。" : "沿用上次选框，拖动可换位置。按 L 解锁后可调整大小。") : "自动吸附鼠标下的窗口，也可按住鼠标自由框选。").foregroundStyle(.secondary)
                    }
                    Spacer()
                    Toggle("",isOn:Binding(get:{fixed},set:{fixed=$0;version+=1})).labelsHidden().toggleStyle(.switch)
                }
                Divider()
                ShortcutEditor(keys:app.keys)
                Divider()
                HStack(spacing:12){
                    Image(systemName:"square.stack.3d.up").frame(width:32).foregroundStyle(green)
                    VStack(alignment:.leading,spacing:3){
                        Text("快速连截").font(.headline)
                        Text("框选后再按一次截图快捷键，保存到仓库并继续截图。按 Esc 结束。").font(.system(size:12)).foregroundStyle(.secondary)
                    }
                }
                Divider()
                HStack {
                    Image(systemName:"power").frame(width:32).foregroundStyle(.secondary)
                    Text("登录时自动启动").font(.headline)
                    if SMAppService.mainApp.status == .requiresApproval {
                        Button("在系统设置中允许"){SMAppService.openSystemSettingsLoginItems()}.buttonStyle(.plain).foregroundStyle(green)
                    }
                    Spacer()
                    Toggle("登录时自动启动",isOn:Binding(get:{SMAppService.mainApp.status == .enabled},set:{app.setLogin($0);version+=1})).labelsHidden().toggleStyle(.switch)
                }
            }
            HStack(spacing:7){
                Image(systemName:allowed ? "checkmark.circle.fill" : "info.circle").foregroundStyle(allowed ? green : Color.orange)
                Text(allowed ? "已允许屏幕录制　·　文字识别在本机完成" :
                    (app.waitingForPermission ? "轻截还未取得屏幕访问权限。已开启时，请退出并重新打开轻截。" : "首次截图时，请在系统提示中允许轻截录制屏幕。"))
                    .font(.system(size:12)).foregroundStyle(.secondary)
                Spacer()
                if !allowed && app.waitingForPermission {Button("重新检测"){app.retryCapture()}.buttonStyle(.plain).foregroundStyle(green)}
                if !allowed {Button("打开系统设置"){app.privacy()}.buttonStyle(.plain).foregroundStyle(green)}
            }.padding(.horizontal,4)
        }
        .padding(.horizontal,22).padding(.vertical,26)
        .foregroundStyle(ink).background(fog).tint(green).environment(\.colorScheme,.light)
        .onReceive(NotificationCenter.default.publisher(for:NSApplication.didBecomeActiveNotification)){_ in version+=1}
    }
}
let languages = [("zh-Hans","简体中文"),("en","英语"),("zh-Hant","繁體中文"),("ja","日语"),("ko","韩语"),("fr","法语"),("de","德语"),("es","西班牙语"),("ru","俄语"),("it","意大利语"),("pt","葡萄牙语")]
func detected(_ text:String)->String? {
    guard let lang=NLLanguageRecognizer.dominantLanguage(for:text) else{return nil}
    return lang.rawValue
}
func translateLines(_ parts:[String],_ session:TranslationSession) async throws -> [String] {
    let requests=parts.enumerated().compactMap{ i,s -> TranslationSession.Request? in
        guard s.rangeOfCharacter(from:.letters) != nil else{return nil}
        return .init(sourceText:s,clientIdentifier:String(i))
    }
    var output=parts
    if !requests.isEmpty {
        let replies=try await session.translations(from:requests)
        for reply in replies {
            if let key=reply.clientIdentifier,let i=Int(key),output.indices.contains(i) {
                output[i]=reply.targetText
            }
        }
    }
    return output
}
struct Reading:View {
    let image:CGImage
    @State var lines=[TextRegion]()
    @State var translated:CGImage?
    @State var mode=2
    @State var text=""
    @State var translation=""
    @State var status="正在识别选区文字…"
    @State var source="auto"
    @State var target="zh-Hans"
    @State var config:TranslationSession.Configuration?
    @State var busy=true
    @State var copied=""
    @State var generation=0
    func copy(_ value:String,_ kind:String){
        let pb=NSPasteboard.general;pb.clearContents();pb.setString(value,forType:.string)
        copied=kind
        DispatchQueue.main.asyncAfter(deadline:.now()+1.4){copied=""}
    }
    func start(){
        let from=source=="auto" ? detected(text) : source
        guard let from else {status="未识别出语言，请手动选择原文语言。";return}
        if from==target {status="原文和译文语言相同，请更换目标语言。";return}
        generation+=1;busy=true;translation="";translated=nil;status="正在翻译，首次使用可能需要下载语言包…"
        var c=TranslationSession.Configuration(source:Locale.Language(identifier:from),target:Locale.Language(identifier:target))
        if c.source == config?.source && c.target == config?.target {c=config!;c.invalidate()}
        config=c
    }
    func editor(_ title:String,_ value:Binding<String>)->some View {
        VStack(spacing:8) {
            HStack {
                Text(title).font(.headline)
                Spacer()
                Button {copy(value.wrappedValue,title)} label:{
                    Label(copied==title ? "已复制" : "复制"+title, systemImage:copied==title ? "checkmark" : "doc.on.doc")
                }.buttonStyle(.plain).foregroundStyle(green).disabled(value.wrappedValue.isEmpty)
            }
            TextEditor(text:value).disabled(busy).font(.system(size:15)).lineSpacing(4).scrollContentBackground(.hidden)
                .padding(10).background(.white,in:RoundedRectangle(cornerRadius:10))
                .overlay(RoundedRectangle(cornerRadius:10).stroke(.black.opacity(0.06)))
        }
    }
    var body:some View {
        VStack(alignment:.leading,spacing:16) {
            HStack {
                Picker("",selection:$source){
                    Text("自动检测").tag("auto")
                    ForEach(languages,id:\.0){Text($0.1).tag($0.0)}
                }.labelsHidden().frame(width:124)
                Image(systemName:"arrow.right").foregroundStyle(.secondary)
                Picker("",selection:$target){ForEach(languages,id:\.0){Text($0.1).tag($0.0)}}.labelsHidden().frame(width:124)
                Spacer()
                Button {start()} label:{Label("翻译",systemImage:"translate")}.buttonStyle(Primary()).disabled(busy || text.isEmpty)
            }
            Picker("视图",selection:$mode){
                Text("译图").tag(0)
                Text("原图").tag(1)
                Text("文字").tag(2)
            }.pickerStyle(.segmented).labelsHidden()
            if mode==2 {
                editor("原文",$text)
                if !translation.isEmpty {editor("译文",$translation)}
            } else {
                PicturePreview(picture:mode==0 ? translated ?? image : image,translated:mode==0 && translated != nil)
            }
            HStack {
                if busy {ProgressView().controlSize(.small)}
                Text(mode==0 && translated==nil && !busy && !text.isEmpty && translation.isEmpty && status.hasPrefix("已识别") ? "点击右上角翻译后查看译图" : status).font(.system(size:12)).foregroundStyle(.secondary).textSelection(.enabled)
                Spacer()
                Text("Esc 关闭").font(.caption).foregroundStyle(.secondary)
            }
        }
        .frame(minWidth:460,minHeight:330).padding(22).background(fog).tint(green).environment(\.colorScheme,.light)
        .task {
            do {
                let regionsFound=try await Task.detached(priority:.userInitiated){try regions(image)}.value
                if Task.isCancelled {return}
                lines=regionsFound
                let result=lines.map(\.text).joined(separator:"\n")
                busy=false;text=result
                if result.isEmpty {status="没有识别到文字，请放大内容后重新框选。";return}
                if detected(result)?.hasPrefix("zh")==true {target="en"}
                status="已识别 \(result.count) 个字符，可直接编辑。"
            } catch {busy=false;status="识别失败：\(error.localizedDescription)"}
        }
        .translationTask(config){session in
            let n=generation
            do {
                try await session.prepareTranslation()
                let parts=text.components(separatedBy:"\n")
                if parts.count==lines.count && !lines.isEmpty {
                    let output=try await translateLines(parts,session)
                    guard generation==n,!Task.isCancelled else{return}
                    let frozen=output,boxes=lines,original=image
                    let rendered=await Task.detached(priority:.userInitiated){translatedImage(original,lines:boxes,strings:frozen)}.value
                    guard generation==n,!Task.isCancelled else{return}
                    translated=rendered;translation=output.joined(separator:"\n")
                    mode=0;status="翻译完成 · 可切换原图和文字对照"
                } else {
                    let result=try await session.translate(text)
                    guard generation==n,!Task.isCancelled else{return}
                    translation=result.targetText;mode=2;status="原文行数已改变，已切换为文字对照"
                }
            } catch {
                status="翻译未完成，请检查语言包或手动选择原文语言。\(error.localizedDescription)"
            }
            busy=false
        }
    }
}
