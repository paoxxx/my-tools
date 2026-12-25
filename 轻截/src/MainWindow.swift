import SwiftUI

final class Navigation:ObservableObject {
    @Published var library=false
    @Published var revision=0
}

final class MainWindow:NSWindow {
    var activeShelf:Shelf?
    var board=NSPasteboard.general
    override func performKeyEquivalent(with event:NSEvent)->Bool {
        if event.type == .keyDown, attachedSheet==nil,NSApp.modalWindow==nil,
           !(firstResponder is NSTextView),let shelf=activeShelf,
           event.modifierFlags.intersection([.command,.control,.shift,.option]) == .command {
            switch event.charactersIgnoringModifiers?.lowercased(){
            case "c" where !shelf.selection.isEmpty:
                if !event.isARepeat { _=shelf.write(board) }
                return true
            case "a":
                shelf.selectAll();return true
            default:break
            }
        }
        return super.performKeyEquivalent(with:event)
    }
    override func sendEvent(_ event:NSEvent){
        if event.type == .keyDown,event.keyCode==53,activeShelf != nil,attachedSheet==nil {
            performClose(nil);return
        }
        super.sendEvent(event)
    }
}

struct WorkspaceView:View {
    let app:AppDelegate
    @ObservedObject var nav:Navigation
    func tab(_ title:String,_ icon:String,_ library:Bool)->some View {
        let selected=nav.library==library
        return Button {
            if library {app.showShelf()} else {app.showHome()}
        } label:{
            HStack(spacing:9){
                Image(systemName:icon).frame(width:19)
                Text(title).fontWeight(selected ? .semibold : .regular)
                Spacer()
            }.padding(.horizontal,12).frame(height:38)
                .foregroundStyle(selected ? green : ink)
                .background(selected ? green.opacity(0.11) : Color.clear,in:RoundedRectangle(cornerRadius:9))
                .contentShape(Rectangle())
        }.buttonStyle(.plain).accessibilityAddTraits(selected ? .isSelected : [])
    }
    var body:some View {
        HStack(spacing:0){
            VStack(spacing:6){
                HStack(spacing:6){
                    Image(nsImage:Bundle.main.image(forResource:"Icon") ?? NSApp.applicationIconImage).resizable().frame(width:42,height:42)
                    Text("轻截").font(.title2.bold())
                    Spacer()
                }.padding(.bottom,18)
                tab("截图设置","slider.horizontal.3",false)
                tab("截图仓库","photo.stack",true)
                Spacer()
                Button {app.begin(false)} label:{Label("开始截图",systemImage:"viewfinder")}.buttonStyle(Primary())
            }.padding(.horizontal,12).padding(.vertical,24).frame(width:158).background(.white)
            Divider()
            Group{
                if nav.library {ShelfView(shelf:app.shelf)}
                else {Home(app:app).id(nav.revision)}
            }.frame(width:814,height:622,alignment:.top).background(fog)
        }.frame(height:622).foregroundStyle(ink).tint(green).environment(\.colorScheme,.light)
    }
}
