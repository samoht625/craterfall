import AVFoundation
import GameController
import UIKit
import WebKit

/// A web view without the keyboard's form toolbar.
private final class GameWebView: WKWebView {
    override var inputAccessoryView: UIView? { nil }
}

/// What the device can do, told to the game before it starts.
struct DeviceTraits {
    let pad: Bool
    let haptics: Bool

    static func current() -> DeviceTraits {
        let pad = UIDevice.current.userInterfaceIdiom == .pad
        // iPhones keep their feedback fallback; an iPad without a haptic engine goes without.
        return DeviceTraits(pad: pad, haptics: !pad || Haptics.hardwareSupported)
    }
}

/// Invisible view tied to the corner-adapted safe area, so the window controls coming and going is noticed.
private final class CornerProbe: UIView {
    var changed: (() -> Void)?
    override func layoutSubviews() {
        super.layoutSubviews()
        changed?()
    }
}

/// Forwards script messages without retaining the view controller.
private final class MessageRelay: NSObject, WKScriptMessageHandler {
    weak var target: GameViewController?

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any] else { return }
        target?.receive(body)
    }
}

final class GameViewController: UIViewController, WKNavigationDelegate, UIScrollViewDelegate {
    private let store = GameStore()
    private let haptics = Haptics()
    private var webView: WKWebView!
    private let cover = UIView()
    private var match: String?
    private var inMatch = false
    private var active = true
    private var sentInsets: NSDictionary?
    private var lastRecovery = Date.distantPast
    private let traits = DeviceTraits.current()
    private(set) var ready = false
    private var heldKey: String?
    private var keyRepeat: Timer?

    var gameView: WKWebView { webView }

    override var prefersStatusBarHidden: Bool { true }
    override var prefersHomeIndicatorAutoHidden: Bool { inMatch }
    override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { inMatch ? .bottom : [] }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .all }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .launch

        let config = WKWebViewConfiguration()
        let root = Bundle.main.resourceURL!.appendingPathComponent("Game", isDirectory: true)
        config.setURLSchemeHandler(GameBundle(root: root), forURLScheme: GameBundle.scheme)
        config.websiteDataStore = .nonPersistent()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.dataDetectorTypes = []
        config.preferences.isTextInteractionEnabled = true
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        config.defaultWebpagePreferences.preferredContentMode = .mobile
        let relay = MessageRelay()
        relay.target = self
        config.userContentController.add(relay, name: "craterfall")

        let web = GameWebView(frame: view.bounds, configuration: config)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.isOpaque = false
        web.backgroundColor = .launch
        web.underPageBackgroundColor = .launch
        web.allowsLinkPreview = false
        web.allowsBackForwardNavigationGestures = false
        web.navigationDelegate = self
        #if DEBUG
        web.isInspectable = true
        #endif

        let scroll = web.scrollView
        scroll.backgroundColor = .launch
        scroll.contentInsetAdjustmentBehavior = .never
        scroll.isScrollEnabled = false
        scroll.bounces = false
        scroll.alwaysBounceVertical = false
        scroll.alwaysBounceHorizontal = false
        scroll.bouncesZoom = false
        scroll.minimumZoomScale = 1
        scroll.maximumZoomScale = 1
        scroll.pinchGestureRecognizer?.isEnabled = false
        scroll.showsVerticalScrollIndicator = false
        scroll.showsHorizontalScrollIndicator = false
        scroll.delaysContentTouches = false
        scroll.canCancelContentTouches = false
        scroll.delegate = self
        view.addSubview(web)
        webView = web

        cover.frame = view.bounds
        cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        cover.backgroundColor = .launch
        let logo = UIImageView(image: UIImage(named: "LaunchLogo"))
        logo.translatesAutoresizingMaskIntoConstraints = false
        cover.addSubview(logo)
        NSLayoutConstraint.activate([
            logo.centerXAnchor.constraint(equalTo: cover.centerXAnchor),
            logo.centerYAnchor.constraint(equalTo: cover.centerYAnchor),
        ])
        view.addSubview(cover)

        if traits.pad {
            watchWindowControls()
            NotificationCenter.default.addObserver(self, selector: #selector(hardwareKeyboard), name: .GCKeyboardDidConnect, object: nil)
            NotificationCenter.default.addObserver(self, selector: #selector(hardwareKeyboard), name: .GCKeyboardDidDisconnect, object: nil)
        } else if #available(iOS 27.1, *) {
            view.addInteraction(UIHingeInteraction { [weak self] _, _ in
                DispatchQueue.main.async { self?.sendInsets() }
            })
        }

        NotificationCenter.default.addObserver(self, selector: #selector(interrupted(_:)), name: AVAudioSession.interruptionNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(keyboard(_:)), name: UIResponder.keyboardWillChangeFrameNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(keyboard(_:)), name: UIResponder.keyboardWillHideNotification, object: nil)
        load()
    }

    private func load() {
        let boot: [String: Any] = [
            "store": store.values,
            "match": match ?? NSNull(),
            "insets": insets(),
            "device": traits.pad ? "pad" : "phone",
            "haptics": traits.haptics,
            "keys": traits.pad && GCKeyboard.coalesced != nil,
        ]
        ready = false
        let controller = webView.configuration.userContentController
        controller.removeAllUserScripts()
        controller.addUserScript(WKUserScript(source: "window.__craterfallBoot = \(Self.json(boot));", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        sentInsets = nil
        webView.load(URLRequest(url: GameBundle.start))
        // Never leave the launch cover up if the page fails to report in.
        DispatchQueue.main.asyncAfter(deadline: .now() + 8) { [weak self] in self?.reveal() }
    }

    private func reveal() {
        guard cover.superview != nil, cover.alpha == 1 else { return }
        UIView.animate(withDuration: 0.25, animations: { self.cover.alpha = 0 }, completion: { _ in self.cover.removeFromSuperview() })
    }

    // MARK: Layout

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        sendInsets()
    }

    override func viewSafeAreaInsetsDidChange() {
        super.viewSafeAreaInsetsDidChange()
        sendInsets()
    }

    override func viewWillTransition(to size: CGSize, with coordinator: UIViewControllerTransitionCoordinator) {
        super.viewWillTransition(to: size, with: coordinator)
        coordinator.animate(alongsideTransition: nil) { [weak self] _ in self?.sendInsets() }
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        takeKeys()
    }

    private func watchWindowControls() {
        guard #available(iOS 26.0, *) else { return }
        let probe = CornerProbe()
        probe.isUserInteractionEnabled = false
        probe.translatesAutoresizingMaskIntoConstraints = false
        view.insertSubview(probe, at: 0)
        let guide = view.layoutGuide(for: .safeArea(cornerAdaptation: .vertical))
        NSLayoutConstraint.activate([
            probe.topAnchor.constraint(equalTo: guide.topAnchor),
            probe.bottomAnchor.constraint(equalTo: guide.bottomAnchor),
            probe.leadingAnchor.constraint(equalTo: guide.leadingAnchor),
            probe.trailingAnchor.constraint(equalTo: guide.trailingAnchor),
        ])
        probe.changed = { [weak self] in
            DispatchQueue.main.async { self?.sendInsets() }
        }
    }

    /// Windowed iPad apps have controls over their top corner that the plain safe area leaves out.
    private func safeInsets() -> UIEdgeInsets {
        var i = view.safeAreaInsets
        guard traits.pad, #available(iOS 26.0, *), let window = view.window, let scene = window.windowScene else { return i }
        let screen = scene.screen.bounds.size
        let size = window.bounds.size
        let fills = abs(min(size.width, size.height) - min(screen.width, screen.height)) < 1
            && abs(max(size.width, size.height) - max(screen.width, screen.height)) < 1
        if fills { return i }
        let down = view.edgeInsets(for: .safeArea(cornerAdaptation: .vertical))
        let across = view.edgeInsets(for: .safeArea(cornerAdaptation: .horizontal))
        // Rounded display corners are symmetric; window controls sit on one side only.
        if down.top > i.top, abs(across.left - across.right) > 1 { i.top = down.top }
        return i
    }

    private func insets() -> [String: Any] {
        let i = safeInsets()
        var out: [String: Any] = ["top": i.top, "right": i.right, "bottom": i.bottom, "left": i.left]
        if !traits.pad, #available(iOS 27.1, *), let hinge = view.reservedRegions(kind: .division, options: .includeInactive).first {
            let f = hinge.frame
            out["fold"] = ["x": f.midX, "y": f.midY, "size": min(f.width, f.height)]
        }
        return out
    }

    private func sendInsets() {
        guard webView != nil, !webView.isLoading else { return }
        let next = insets()
        let dict = next as NSDictionary
        if let sentInsets, sentInsets.isEqual(dict) { return }
        sentInsets = dict
        webView.evaluateJavaScript("window.__craterfallShell && window.__craterfallShell.insets(\(Self.json(next)))")
    }

    // MARK: Lifecycle

    func setActive(_ on: Bool) {
        active = on
        UIApplication.shared.isIdleTimerDisabled = on && inMatch
        guard let webView else { return }
        if on {
            try? AVAudioSession.sharedInstance().setActive(true)
            haptics.prepare()
            takeKeys()
        } else {
            haptics.suspend()
            releaseKey()
        }
        webView.evaluateJavaScript("window.__craterfallShell && window.__craterfallShell.pause(\(!on))")
        if !on {
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        }
    }

    @objc private func keyboard(_ note: Notification) {
        var height: CGFloat = 0
        if note.name != UIResponder.keyboardWillHideNotification,
           let frame = note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect,
           let screen = view.window?.windowScene?.screen {
            let local = view.convert(frame, from: screen.coordinateSpace)
            height = max(0, view.bounds.maxY - local.minY)
            if traits.pad { height = Self.dockedOverlap(keyboard: local, in: view.bounds) }
        }
        webView.evaluateJavaScript("window.__craterfallShell && window.__craterfallShell.keyboard(\(height))")
    }

    /// How much of the view a docked keyboard covers. Floating and undocked iPad keyboards cover none of it for good.
    static func dockedOverlap(keyboard k: CGRect, in bounds: CGRect) -> CGFloat {
        let overlap = k.intersection(bounds)
        guard !overlap.isNull, overlap.width > 0, k.maxY >= bounds.maxY - 1, k.width >= bounds.width - 1 else { return 0 }
        return max(0, bounds.maxY - k.minY)
    }

    // MARK: Hardware keyboard

    // Until the first touch, WebKit holds no focus, so this controller passes keys on to the game.
    override var canBecomeFirstResponder: Bool { traits.pad }

    private func takeKeys() {
        guard traits.pad, view.window != nil, !isFirstResponder else { return }
        if let web = webView, Self.holdsFocus(web) { return }
        becomeFirstResponder()
    }

    private static func holdsFocus(_ v: UIView) -> Bool {
        v.isFirstResponder || v.subviews.contains { holdsFocus($0) }
    }

    @objc private func hardwareKeyboard() {
        DispatchQueue.main.async { [weak self] in
            let on = GCKeyboard.coalesced != nil
            self?.webView?.evaluateJavaScript("window.__craterfallShell && window.__craterfallShell.keys(\(on))")
        }
    }

    /// The DOM name of a game key, or nil for keys the system keeps.
    static func keyName(_ code: UIKeyboardHIDUsage, _ characters: String) -> String? {
        switch code {
        case .keyboardLeftArrow: return "ArrowLeft"
        case .keyboardRightArrow: return "ArrowRight"
        case .keyboardUpArrow: return "ArrowUp"
        case .keyboardDownArrow: return "ArrowDown"
        case .keyboardSpacebar: return " "
        case .keyboardEscape: return "Escape"
        case .keyboardReturnOrEnter, .keypadEnter: return "Enter"
        default:
            let c = characters.lowercased()
            return c.count == 1 && "abcdefghijklmnopqrstuvwxyz0123456789,./".contains(c) ? c : nil
        }
    }

    private func gameKey(_ presses: Set<UIPress>) -> (String, Bool)? {
        guard traits.pad, isFirstResponder, let key = presses.first?.key,
              key.modifierFlags.isDisjoint(with: [.command, .control, .alternate]),
              let name = Self.keyName(key.keyCode, key.charactersIgnoringModifiers) else { return nil }
        return (name, key.modifierFlags.contains(.shift))
    }

    private func sendKey(_ name: String, shift: Bool, again: Bool) {
        let args = Self.json([name, shift, again])
        webView?.evaluateJavaScript("window.__craterfallShell && window.__craterfallShell.key.apply(null, \(args))")
    }

    private func releaseKey() {
        keyRepeat?.invalidate()
        keyRepeat = nil
        heldKey = nil
    }

    override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        guard let (name, shift) = gameKey(presses) else { return super.pressesBegan(presses, with: event) }
        releaseKey()
        heldKey = name
        sendKey(name, shift: shift, again: false)
        guard name.hasPrefix("Arrow") else { return }
        let timer = Timer(fire: Date(timeIntervalSinceNow: 0.4), interval: 0.06, repeats: true) { [weak self] _ in
            self?.sendKey(name, shift: shift, again: true)
        }
        RunLoop.main.add(timer, forMode: .common)
        keyRepeat = timer
    }

    override func pressesEnded(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        guard let (name, _) = gameKey(presses) else { return super.pressesEnded(presses, with: event) }
        if name == heldKey { releaseKey() }
    }

    override func pressesCancelled(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        releaseKey()
        super.pressesCancelled(presses, with: event)
    }

    override func resignFirstResponder() -> Bool {
        releaseKey()
        return super.resignFirstResponder()
    }

    @objc private func interrupted(_ note: Notification) {
        guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: raw) else { return }
        if type == .ended, active {
            try? AVAudioSession.sharedInstance().setActive(true)
            webView.evaluateJavaScript("window.__craterfallShell && (window.__craterfallShell.pause(true), window.__craterfallShell.pause(false))")
        }
    }

    // MARK: Bridge

    fileprivate func receive(_ body: [String: Any]) {
        switch body["t"] as? String {
        case "ready":
            ready = true
            reveal()
            sentInsets = nil
            sendInsets()
            if !active { setActive(false) }
        case "store":
            if let key = body["key"] as? String, let value = body["value"] as? String { store.set(key, value) }
        case "haptic":
            if active, traits.haptics, let kind = body["kind"] as? String {
                haptics.play(kind, strength: (body["strength"] as? NSNumber)?.doubleValue ?? 1)
            }
        case "hapticLevel":
            haptics.setLevel((body["level"] as? NSNumber)?.doubleValue ?? 1)
        case "match":
            inMatch = body["on"] as? Bool ?? false
            UIApplication.shared.isIdleTimerDisabled = active && inMatch
            setNeedsUpdateOfHomeIndicatorAutoHidden()
            setNeedsUpdateOfScreenEdgesDeferringSystemGestures()
            if inMatch { haptics.prepare() }
        case "save":
            match = body["data"] as? String
        case "reload":
            // At most one recovery every 30 seconds, so a failing GPU cannot loop.
            guard Date().timeIntervalSince(lastRecovery) > 30 else { return }
            lastRecovery = Date()
            load()
        case "open":
            if let page = body["page"] as? String, let url = GameBundle.pages[page] {
                UIApplication.shared.open(url)
            }
        case "log":
            NSLog("Craterfall: %@", body["text"] as? String ?? "")
        default:
            break
        }
    }

    // MARK: Navigation

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        action.request.url?.scheme == GameBundle.scheme ? .allow : .cancel
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        sendInsets()
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        // Reload and hand the running match back to the game.
        load()
    }

    func scrollViewDidScroll(_ scrollView: UIScrollView) {
        if scrollView.contentOffset != .zero { scrollView.contentOffset = .zero }
    }

    func viewForZooming(in scrollView: UIScrollView) -> UIView? { nil }

    static func json(_ value: Any) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: value), let s = String(data: data, encoding: .utf8) else { return "{}" }
        return s
    }
}
