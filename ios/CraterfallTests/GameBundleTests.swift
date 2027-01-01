import UIKit
import WebKit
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

final class TabletShellTests: XCTestCase {
    func testAppAllowsEveryOrientationAndWindowing() {
        let info = Bundle.main.infoDictionary ?? [:]
        XCTAssertEqual(info["UIRequiresFullScreen"] as? Bool, false)
        let turns = (info["UISupportedInterfaceOrientations~ipad"] ?? info["UISupportedInterfaceOrientations"]) as? [String]
        XCTAssertEqual(turns?.count, 4)
    }

    @MainActor
    func testTraitsFollowTheDevice() {
        let traits = DeviceTraits.current()
        XCTAssertEqual(traits.pad, UIDevice.current.userInterfaceIdiom == .pad)
        XCTAssertEqual(traits.haptics, !traits.pad || Haptics.hardwareSupported)
        // Playing on a device without an engine must be harmless.
        let haptics = Haptics()
        haptics.prepare()
        haptics.play("crit", strength: 1)
        haptics.suspend()
    }

    @MainActor
    func testOnlyDockedKeyboardsMoveThePage() {
        let bounds = CGRect(x: 0, y: 0, width: 1180, height: 820)
        XCTAssertEqual(GameViewController.dockedOverlap(keyboard: CGRect(x: 0, y: 420, width: 1180, height: 400), in: bounds), 400)
        // A Stage Manager window narrower than the screen's keyboard.
        XCTAssertEqual(GameViewController.dockedOverlap(keyboard: CGRect(x: -100, y: 700, width: 1400, height: 400), in: bounds), 120)
        // Floating, undocked and hidden keyboards.
        XCTAssertEqual(GameViewController.dockedOverlap(keyboard: CGRect(x: 500, y: 400, width: 320, height: 260), in: bounds), 0)
        XCTAssertEqual(GameViewController.dockedOverlap(keyboard: CGRect(x: 0, y: 200, width: 1180, height: 300), in: bounds), 0)
        XCTAssertEqual(GameViewController.dockedOverlap(keyboard: CGRect(x: 0, y: 820, width: 1180, height: 400), in: bounds), 0)
    }

    @MainActor
    func testHardwareKeysMapToGameKeys() {
        XCTAssertEqual(GameViewController.keyName(.keyboardLeftArrow, UIKeyCommand.inputLeftArrow), "ArrowLeft")
        XCTAssertEqual(GameViewController.keyName(.keyboardSpacebar, " "), " ")
        XCTAssertEqual(GameViewController.keyName(.keyboardEscape, UIKeyCommand.inputEscape), "Escape")
        XCTAssertEqual(GameViewController.keyName(.keyboardW, "W"), "w")
        XCTAssertNil(GameViewController.keyName(.keyboardTab, "\t"))
        XCTAssertNil(GameViewController.keyName(.keyboardLeftShift, ""))
    }
}

/// Drives the running game on an iPad through window sizes and keeps screenshots.
@MainActor
final class TabletLayoutTests: XCTestCase {
    private var game: GameViewController!
    private var web: WKWebView { game.gameView }

    private struct Size {
        let name: String
        let size: CGSize
        let layout: String
    }

    private func sizes(in screen: CGSize) -> [Size] {
        let long = max(screen.width, screen.height)
        let short = min(screen.width, screen.height)
        return [
            Size(name: "portrait", size: CGSize(width: short, height: long), layout: "tall"),
            Size(name: "landscape", size: CGSize(width: long, height: short), layout: "wide"),
            Size(name: "split-view", size: CGSize(width: (long / 2 - 5).rounded(), height: short), layout: long / 2 - 5 >= 560 ? "tall" : "compact"),
            Size(name: "slide-over", size: CGSize(width: 375, height: short), layout: "compact"),
        ]
    }

    func testGameFollowsWindowResizes() async throws {
        try XCTSkipUnless(UIDevice.current.userInterfaceIdiom == .pad, "Runs on iPad simulators")
        game = try await host()
        game.setActive(true)
        let screen = game.view.bounds.size
        let all = sizes(in: screen)

        try await until("!!document.querySelector('[data-testid=title]')")
        let device = try await js("document.documentElement.dataset.device")
        XCTAssertEqual(device, "pad")
        _ = try await js("window.__sameLoad = 'yes'")

        for s in all { try await visit(s, "1-menu", controls: ".top-tools .icon-btn") }

        try await press("s")
        try await until("!!document.querySelector('.prefs-card')")
        let haptics = try await js("String(!!document.querySelector('[data-testid=haptics]'))")
        XCTAssertEqual(haptics, DeviceTraits.current().haptics ? "true" : "false")
        try await press("Escape")
        try await until("!document.querySelector('.prefs-card')")

        // Pass & Play, so either side may act.
        try await press("2")
        try await pause(0.3)
        try await press("Enter")
        try await until("!!document.querySelector('[data-testid=draft]')")
        _ = try await js("document.querySelector('.shop-actions .btn-ghost').click()")
        try await until("document.querySelectorAll('.lslot.filled').length === 1")
        for s in all {
            try await visit(s, "2-draft", controls: ".shop-actions .btn")
            let picked = try await js("String(document.querySelectorAll('.lslot.filled').length)")
            XCTAssertEqual(picked, "1", s.name)
        }

        _ = try await js("document.querySelector('.shop-actions .btn-primary').click()")
        try await until("!!document.querySelector('.fire.ready')", timeout: 60)
        try await press("ArrowUp")
        try await pause(0.5)
        let power = try await js("document.querySelector('[data-testid=power]').textContent")
        for s in all {
            try await visit(s, "3-battle", controls: ".fire, .corner, .sys .icon-btn")
            let now = try await js("document.querySelector('[data-testid=power]').textContent")
            XCTAssertEqual(now, power, s.name)
            try await until("(() => { const c = document.querySelector('.stage-cam > canvas.touch-none'); return !!c && c.width * c.height <= 3300000 && Math.abs(c.clientWidth - innerWidth) <= 1 })()")
        }

        let same = try await js("window.__sameLoad")
        XCTAssertEqual(same, "yes", "Resizing reloaded the game")
        web.frame = game.view.bounds
    }

    private func host() async throws -> GameViewController {
        for _ in 0..<240 {
            for scene in UIApplication.shared.connectedScenes {
                if let game = (scene.delegate as? SceneDelegate)?.window?.rootViewController as? GameViewController, game.ready { return game }
            }
            try await pause(0.5)
        }
        XCTFail("The game never became ready")
        throw CancellationError()
    }

    private func pause(_ seconds: Double) async throws {
        try await Task.sleep(nanoseconds: UInt64(seconds * 1_000_000_000))
    }

    private func js(_ source: String) async throws -> String {
        let value = try await web.evaluateJavaScript("(() => { const v = (\(source)); return v === undefined || v === null ? '' : String(v) })()")
        return value as? String ?? ""
    }

    private func press(_ key: String) async throws {
        _ = try await js("window.__craterfallShell.key('\(key)', false, false)")
    }

    private func until(_ condition: String, timeout: Double = 30) async throws {
        let end = Date().addingTimeInterval(timeout)
        while Date() < end {
            if (try? await js(condition)) == "true" { return }
            try await pause(0.25)
        }
        XCTFail("Timed out waiting for \(condition)")
        throw CancellationError()
    }

    private func visit(_ s: Size, _ screen: String, controls: String) async throws {
        web.frame = CGRect(origin: .zero, size: s.size)
        let w = Int(s.size.width.rounded())
        let h = Int(s.size.height.rounded())
        try await until("Math.abs(innerWidth - \(w)) <= 1 && Math.abs(innerHeight - \(h)) <= 1")
        try await until("document.documentElement.dataset.layout === '\(s.layout)'")
        try await pause(screen.contains("battle") ? 2.5 : 1)
        let outside = try await js("[...document.querySelectorAll('\(controls)')].filter((e) => { const r = e.getBoundingClientRect(); return r.width === 0 || r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1 }).map((e) => e.className).join(', ')")
        XCTAssertEqual(outside, "", "\(screen) \(s.name)")
        try await snap("\(screen)-\(s.name)")
    }

    private func snap(_ name: String) async throws {
        let config = WKSnapshotConfiguration()
        config.snapshotWidth = NSNumber(value: Double(web.bounds.width / 2))
        guard let image = try? await web.takeSnapshot(configuration: config) else { return }
        let attachment = XCTAttachment(image: image)
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
        if let dir = ProcessInfo.processInfo.environment["SHOTS_DIR"], let data = image.jpegData(compressionQuality: 0.8) {
            try? data.write(to: URL(fileURLWithPath: dir).appendingPathComponent("\(name).jpg"))
        }
    }
}
