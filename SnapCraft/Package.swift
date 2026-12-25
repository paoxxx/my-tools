// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "SnapCraft",
    defaultLocalization: "zh-Hans",
    platforms: [
        .macOS(.v15)
    ],
    products: [
        .executable(name: "SnapCraft", targets: ["SnapCraft"])
    ],
    targets: [
        .executableTarget(
            name: "SnapCraft",
            path: "Sources/SnapCraft",
            linkerSettings: [
                .linkedFramework("Carbon"),
                .linkedFramework("ScreenCaptureKit"),
                .linkedFramework("Vision"),
                .linkedFramework("Translation"),
                .linkedFramework("AppKit"),
                .linkedFramework("SwiftUI")
            ]
        ),
        .testTarget(
            name: "SnapCraftTests",
            dependencies: ["SnapCraft"],
            path: "Tests/SnapCraftTests"
        )
    ],
    swiftLanguageModes: [.v5]
)
