import Foundation

// Extracts Apple's official macOS Unicode Emoji categories + Chinese & English search names
// into a compact JSON file bundled with the app.

guard CommandLine.arguments.count >= 2 else {
    fputs("Usage: swift generate_emoji.swift <output.json>\n", stderr)
    exit(1)
}
let outputPath = CommandLine.arguments[1]

dlopen("/System/Library/PrivateFrameworks/EmojiFoundation.framework/EmojiFoundation", RTLD_NOW)

guard let catClass = NSClassFromString("EMFEmojiCategory") as? NSObject.Type else {
    fputs("Failed to load EMFEmojiCategory\n", stderr)
    exit(1)
}

func loadStrings(_ path: String) -> [String: String] {
    guard let dict = NSDictionary(contentsOfFile: path) as? [String: String] else {
        return [:]
    }
    return dict
}

let zhNames = loadStrings("/System/Library/PrivateFrameworks/CoreEmoji.framework/Versions/A/Resources/zh_CN.lproj/AppleName.strings")
let enNames = loadStrings("/System/Library/PrivateFrameworks/CoreEmoji.framework/Versions/A/Resources/en.lproj/AppleName.strings")

func stripVS(_ s: String) -> String {
    return s.replacingOccurrences(of: "\u{FE0F}", with: "")
}

func lookupName(_ emoji: String, in dict: [String: String]) -> String {
    if let v = dict[emoji] { return v }
    let stripped = stripVS(emoji)
    if let v = dict[stripped] { return v }
    let withVS = stripped + "\u{FE0F}"
    if let v = dict[withVS] { return v }
    return ""
}

func flagFromCountryCode(_ code: String) -> String {
    let base: UInt32 = 0x1F1E6
    var scalars = String.UnicodeScalarView()
    for u in code.uppercased().unicodeScalars {
        guard u.value >= 65 && u.value <= 90 else { continue }
        if let s = UnicodeScalar(base + (u.value - 65)) {
            scalars.append(s)
        }
    }
    return String(scalars)
}

struct CategorySpec {
    let id: String
    let name: String
    let icon: String
    let selector: String
}

let specs: [CategorySpec] = [
    CategorySpec(id: "people", name: "笑脸与人物", icon: "😀", selector: "PeopleEmoji"),
    CategorySpec(id: "nature", name: "动物与自然", icon: "🐻", selector: "NatureEmoji"),
    CategorySpec(id: "food", name: "食物与饮料", icon: "🍎", selector: "FoodAndDrinkEmoji"),
    CategorySpec(id: "activity", name: "活动", icon: "⚽️", selector: "ActivityEmoji"),
    CategorySpec(id: "travel", name: "旅行与地点", icon: "🚗", selector: "TravelAndPlacesEmoji"),
    CategorySpec(id: "objects", name: "物品", icon: "💡", selector: "ObjectsEmoji"),
    CategorySpec(id: "symbols", name: "符号", icon: "❤️", selector: "SymbolsEmoji"),
    CategorySpec(id: "flags", name: "旗帜", icon: "🏳️", selector: "FlagsEmoji"),
]

var categoriesJSON: [[String: Any]] = []
var totalCount = 0

for spec in specs {
    let sel = NSSelectorFromString(spec.selector)
    var emojis: [String] = []
    if catClass.responds(to: sel),
       let arr = catClass.perform(sel)?.takeUnretainedValue() as? [String] {
        emojis.append(contentsOf: arr)
    }

    if spec.id == "flags" {
        let ccSel = NSSelectorFromString("flagEmojiCountryCodesCommon")
        if catClass.responds(to: ccSel),
           let codes = catClass.perform(ccSel)?.takeUnretainedValue() as? [String] {
            // Put CN right after standard flags for convenience, then the rest
            var ordered = codes
            if let cnIdx = ordered.firstIndex(of: "CN") {
                ordered.remove(at: cnIdx)
                ordered.insert("CN", at: 0)
            }
            for code in ordered {
                let flag = flagFromCountryCode(code)
                if !flag.isEmpty && !emojis.contains(flag) {
                    emojis.append(flag)
                }
            }
        }
    }

    var seen = Set<String>()
    var items: [[String: String]] = []
    for raw in emojis {
        if seen.contains(raw) { continue }
        seen.insert(raw)
        let zh = lookupName(raw, in: zhNames)
        let en = lookupName(raw, in: enNames)
        var entry: [String: String] = ["e": raw]
        if !zh.isEmpty { entry["z"] = zh }
        if !en.isEmpty { entry["n"] = en }
        items.append(entry)
    }

    totalCount += items.count
    categoriesJSON.append([
        "id": spec.id,
        "name": spec.name,
        "icon": spec.icon,
        "items": items
    ])
}

let payload: [String: Any] = [
    "version": "macOS-15-Unicode-16",
    "total": totalCount,
    "categories": categoriesJSON
]

let data = try JSONSerialization.data(withJSONObject: payload, options: [])
try data.write(to: URL(fileURLWithPath: outputPath))
print("Generated \(totalCount) official emojis across \(categoriesJSON.count) categories -> \(outputPath)")
