import Cocoa
import Vision

let mint = NSColor(srgbRed: 0.02, green: 0.51, blue: 0.39, alpha: 1)
let edge = NSColor(srgbRed: 0.06, green: 0.89, blue: 0.57, alpha: 1)
let prefs = CommandLine.arguments.contains("--test") ? UserDefaults(suiteName:"local.qingjie.tests")! : UserDefaults.standard

enum Tool: String, CaseIterable {
    case translate, text, lock, box, oval, arrow, pen, caption, mosaic, undo, pin, save, cancel, copy
    var details: (String,String,String) {
        switch self {
        case .translate: return ("translate","翻译","T")
        case .text: return ("text.viewfinder","提取文字","O")
        case .lock: return (fixed ? "lock.fill" : "lock.open","固定尺寸","L")
        case .box: return ("rectangle","矩形","R")
        case .oval: return ("circle","圆圈","E")
        case .caption: return ("textformat","文字块","X")
        case .arrow: return ("arrow.up.right","箭头","A")
        case .pen: return ("pencil.tip","画笔","B")
        case .mosaic: return ("square.grid.3x3.fill","马赛克","M")
        case .undo: return ("arrow.uturn.backward","撤销","⌘Z")
        case .pin: return ("pin","贴图置顶","P")
        case .save: return ("square.and.arrow.down","存储 PNG","⌘S")
        case .cancel: return ("xmark","取消","Esc")
        case .copy: return ("checkmark","复制截图","↩")
        }
    }
    var width: CGFloat {
        switch self {case .translate: return 70; case .text,.lock: return 98; default: return 36}
    }
    static var order: [Tool] {
        get {
            var seen = Set<Tool>()
            var list=(prefs.stringArray(forKey:"order") ?? []).compactMap(Tool.init(rawValue:))
            for (item,neighbor) in [(Tool.oval,Tool.box),(.caption,.pen),(.mosaic,.caption)] where !list.contains(item) {
                if let i=list.firstIndex(of:neighbor){list.insert(item,at:i+1)}
            }
            return (list + allCases).filter{seen.insert($0).inserted}
        }
        set {prefs.set(newValue.map(\.rawValue), forKey:"order")}
    }
}

var fixed: Bool {
    get {prefs.bool(forKey:"fixed")}
    set {prefs.set(newValue,forKey:"fixed")}
}
var lastPixels: CGRect? {
    get {
        let r = NSRectFromString(prefs.string(forKey:"pixels") ?? "")
        return r.width >= 2 && r.height >= 2 ? r : nil
    }
    set {prefs.set(newValue.map(NSStringFromRect),forKey:"pixels")}
}
func sizeLabel(_ r: CGRect) -> String { "\(Int(r.width.rounded())) × \(Int(r.height.rounded()))" }
func clamp(_ value: CGFloat,_ lo: CGFloat,_ hi: CGFloat) -> CGFloat { max(lo,min(value,hi)) }
extension CGRect {
    func placed(in b: CGRect) -> CGRect {
        let w = min(width,b.width), h = min(height,b.height)
        return CGRect(x:clamp(minX,b.minX,b.maxX-w), y:clamp(minY,b.minY,b.maxY-h),width:w,height:h)
    }
    func scaled(_ x: CGFloat, _ y: CGFloat) -> CGRect {
        CGRect(x:minX*x, y:minY*y, width:width*x, height:height*y)
    }
}
struct Canvas {
    let image: CGImage
    let bounds: CGRect
    let windows: [CGRect]
    var sx: CGFloat {CGFloat(image.width)/bounds.width}
    var sy: CGFloat {CGFloat(image.height)/bounds.height}
    func pixels(_ rect: CGRect) -> CGRect {
        let r = rect.scaled(sx,sy)
        return CGRect(x:r.minX.rounded(),y:r.minY.rounded(),width:r.width.rounded(),height:r.height.rounded()).placed(in:CGRect(x:0,y:0,width:image.width,height:image.height))
    }
    func points(_ pixels: CGRect) -> CGRect {pixels.scaled(1/sx,1/sy).placed(in:bounds)}
    func snap(_ p: CGPoint) -> CGRect {windows.first{$0.contains(p)}?.intersection(bounds) ?? bounds}
    func fits(_ r: CGRect) -> Bool {r.width <= CGFloat(image.width) && r.height <= CGFloat(image.height)}
}
func between(_ a: CGPoint,_ b: CGPoint) -> CGRect {
    CGRect(x:min(a.x,b.x),y:min(a.y,b.y),width:abs(a.x-b.x),height:abs(a.y-b.y))
}
func bitmap(_ size: CGSize, scale: CGFloat = 1, _ paint: () -> Void) -> CGImage {
    let w = Int((size.width*scale).rounded()), h = Int((size.height*scale).rounded())
    let ctx = CGContext(data:nil,width:w,height:h,bitsPerComponent:8,bytesPerRow:0,space:CGColorSpace(name:CGColorSpace.sRGB)!,bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue)!
    ctx.translateBy(x:0,y:CGFloat(h)); ctx.scaleBy(x:scale,y:-scale)
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(cgContext:ctx,flipped:true)
    paint()
    NSGraphicsContext.restoreGraphicsState()
    return ctx.makeImage()!
}
func paintImage(_ img: CGImage, in rect: CGRect){
    let c = NSGraphicsContext.current!.cgContext
    c.saveGState(); c.translateBy(x:rect.minX,y:rect.maxY); c.scaleBy(x:1,y:-1)
    c.draw(img,in:CGRect(origin:.zero,size:rect.size)); c.restoreGState()
}
func render(_ image: CGImage, scale: CGFloat, marks:[Mark]) -> CGImage {
    if marks.isEmpty {return image}
    let size = CGSize(width:CGFloat(image.width)/scale,height:CGFloat(image.height)/scale)
    return bitmap(size,scale:scale){
        paintImage(image,in:CGRect(origin:.zero,size:size))
        let renderer=MosaicRenderer()
        let source=CGRect(x:0,y:0,width:image.width,height:image.height)
        for m in marks {
            if m.tool == .mosaic {renderer.paint(m,image:image,pixels:source,scale:scale)}
            else {m.paint()}
        }
    }
}
struct TextRegion {
    let text:String
    let box:CGRect
}
func recognize(_ image:CGImage)throws -> String {
    try regions(image).map(\.text).joined(separator:"\n")
}
func regions(_ image: CGImage) throws -> [TextRegion] {
    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = true
    request.automaticallyDetectsLanguage = true
    let langs = try request.supportedRecognitionLanguages()
    request.recognitionLanguages = ["zh-Hans","en-US","zh-Hant","ja-JP","ko-KR","fr-FR","de-DE","es-ES"].filter{langs.contains($0)}
    try VNImageRequestHandler(cgImage:image,orientation:.up).perform([request])
    let w=CGFloat(image.width),h=CGFloat(image.height)
    return (request.results ?? []).compactMap { observation -> TextRegion? in
        guard let text=observation.topCandidates(1).first?.string,!text.isEmpty else{return nil}
        let r=observation.boundingBox
        return TextRegion(text:text,box:CGRect(x:r.minX*w,y:(1-r.maxY)*h,width:r.width*w,height:r.height*h))
    }
}
