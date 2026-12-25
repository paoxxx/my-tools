import Cocoa

let args=CommandLine.arguments
if args.contains("--icon"){try makeIcon(args.last!);exit(0)}
let app=NSApplication.shared
if args.contains("--test"){try test();exit(0)}
let delegate=AppDelegate()
app.delegate=delegate
app.run()
