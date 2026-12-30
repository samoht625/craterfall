import XCTest
@testable import PocketTanks

final class GameBundleTests: XCTestCase {
    private var root: URL { Bundle.main.resourceURL!.appendingPathComponent("Game", isDirectory: true) }

    func testBundledGameIsOffline() throws {
        let bundle = GameBundle(root: root)
        let page = try XCTUnwrap(bundle.file(for: GameBundle.start))
        let html = try String(contentsOf: page, encoding: .utf8)
        XCTAssertFalse(html.contains("https://"))

        let assets = try FileManager.default.contentsOfDirectory(at: root.appendingPathComponent("assets"), includingPropertiesForKeys: nil)
        let scripts = assets.filter { $0.pathExtension == "js" }
        XCTAssertFalse(scripts.isEmpty)
        XCTAssertTrue(assets.contains { $0.pathExtension == "woff2" })
        for script in scripts {
            let js = try String(contentsOf: script, encoding: .utf8)
            XCTAssertFalse(js.contains("Online Match"))
            XCTAssertFalse(js.contains("/ws"))
        }
    }

    func testBundleRejectsEscapingPaths() {
        let bundle = GameBundle(root: root)
        XCTAssertNil(bundle.file(for: URL(string: "pockettanks://app/../Info.plist")!))
    }

    func testStoreKeepsGameSettings() {
        let defaults = UserDefaults(suiteName: "GameBundleTests")!
        defaults.removePersistentDomain(forName: "GameBundleTests")
        let store = GameStore(defaults: defaults)
        store.set("pt-name", "Tido")
        store.set("other", "x")
        XCTAssertEqual(store.values, ["pt-name": "Tido"])
    }
}
