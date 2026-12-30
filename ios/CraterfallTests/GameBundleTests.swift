import XCTest
@testable import Craterfall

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
        XCTAssertNil(bundle.file(for: URL(string: "craterfall://app/../Info.plist")!))
    }

    func testOnlySitePagesOpenOutside() {
        XCTAssertEqual(Set(GameBundle.pages.keys), ["privacy", "support"])
        XCTAssertTrue(GameBundle.pages.values.allSatisfy { $0.scheme == "https" && $0.host == "craterfall.tido.site" })
    }

    func testStoreKeepsGameSettings() {
        let defaults = UserDefaults(suiteName: "GameBundleTests")!
        defaults.removePersistentDomain(forName: "GameBundleTests")
        let store = GameStore(defaults: defaults)
        store.set("craterfall-name", "Tido")
        store.set("other", "x")
        XCTAssertEqual(store.values, ["craterfall-name": "Tido"])
    }
}

final class HapticsTests: XCTestCase {
    func testEveryPatternBuilds() throws {
        for kind in HapticLibrary.kinds {
            for k: Float in [0, 0.4, 1] {
                let score = try XCTUnwrap(HapticLibrary.score(kind, k), kind)
                XCTAssertFalse(score.taps.isEmpty && score.hums.isEmpty, kind)
                XCTAssertNoThrow(try score.pattern(gain: 1), kind)
            }
        }
        XCTAssertNil(HapticLibrary.score("unknown", 1))
    }
}
