// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "ClipMemory",
    defaultLocalization: "zh-Hans",
    platforms: [
        .macOS(.v14)
    ],
    products: [
        .executable(name: "ClipMemory", targets: ["ClipMemory"])
    ],
    targets: [
        .executableTarget(
            name: "ClipMemory",
            path: "Sources/ClipMemory",
            linkerSettings: [
                .linkedFramework("AppKit"),
                .linkedFramework("SwiftUI"),
                .linkedFramework("Carbon"),
                .linkedFramework("ServiceManagement"),
                .linkedFramework("QuickLookThumbnailing"),
                .linkedLibrary("sqlite3")
            ]
        )
    ]
)
