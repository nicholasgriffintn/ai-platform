// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "PolychatAPI",
    platforms: [.iOS(.v18), .watchOS(.v11), .tvOS(.v18), .macOS(.v14)],
    products: [.library(name: "PolychatAPI", targets: ["PolychatAPI"])],
    dependencies: [
        .package(url: "https://github.com/apple/swift-openapi-runtime", from: "1.13.4"),
        .package(url: "https://github.com/apple/swift-openapi-urlsession", from: "1.1.0"),
        .package(url: "https://github.com/apple/swift-http-types", from: "1.9.0")
    ],
    targets: [
        .target(
            name: "PolychatAPI",
            dependencies: [
                .product(name: "OpenAPIRuntime", package: "swift-openapi-runtime"),
                .product(name: "OpenAPIURLSession", package: "swift-openapi-urlsession"),
                .product(name: "HTTPTypes", package: "swift-http-types")
            ]
        )
    ]
)
