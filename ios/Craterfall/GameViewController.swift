import AVFoundation
import UIKit
import WebKit

/// A web view without the keyboard's form toolbar.
private final class GameWebView: WKWebView {
    override var inputAccessoryView: UIView? { nil }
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

        if #available(iOS 27.1, *) {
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
        ]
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

    private func insets() -> [String: Any] {
        let i = view.safeAreaInsets
        var out: [String: Any] = ["top": i.top, "right": i.right, "bottom": i.bottom, "left": i.left]
        if #available(iOS 27.1, *), let hinge = view.reservedRegions(kind: .division, options: .includeInactive).first {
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
        } else {
            haptics.suspend()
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
        }
        webView.evaluateJavaScript("window.__craterfallShell && window.__craterfallShell.keyboard(\(height))")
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
            reveal()
            sentInsets = nil
            sendInsets()
            if !active { setActive(false) }
        case "store":
            if let key = body["key"] as? String, let value = body["value"] as? String { store.set(key, value) }
        case "haptic":
            if active, let kind = body["kind"] as? String {
                haptics.play(kind, strength: (body["strength"] as? NSNumber)?.doubleValue ?? 1)
            }
        case "texture":
            if active, let kind = body["kind"] as? String {
                haptics.setTexture(kind, level: (body["level"] as? NSNumber)?.doubleValue ?? 0)
            }
        case "hapticLevel":
            haptics.setLevel((body["level"] as? NSNumber)?.doubleValue ?? 1)
        case "match":
            inMatch = body["on"] as? Bool ?? false
            UIApplication.shared.isIdleTimerDisabled = active && inMatch
            setNeedsUpdateOfHomeIndicatorAutoHidden()
            setNeedsUpdateOfScreenEdgesDeferringSystemGestures()
            if inMatch { haptics.prepare() } else { haptics.endTexture() }
        case "save":
            match = body["data"] as? String
        case "reload":
            // At most one recovery every 30 seconds, so a failing GPU cannot loop.
            guard Date().timeIntervalSince(lastRecovery) > 30 else { return }
            lastRecovery = Date()
            load()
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
        haptics.endTexture()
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
