import CoreHaptics
import UIKit

/// One designed touch: crisp taps over shaped rumbles.
struct HapticScore {
    struct Tap { var t: Double; var i: Float; var s: Float }
    struct Hum { var t: Double; var d: Double; var i: Float; var s: Float; var env: [(Double, Float)] }

    var taps: [Tap] = []
    var hums: [Hum] = []
    /// Higher priorities hold the floor against weaker touches.
    var priority = 1

    var duration: Double {
        max(taps.map(\.t).max() ?? 0, hums.map { $0.t + $0.d }.max() ?? 0)
    }

    mutating func tap(_ t: Double, _ i: Float, _ s: Float) { taps.append(Tap(t: t, i: i, s: s)) }

    /// A rumble whose level follows `env`, given as (fraction of duration, level).
    mutating func hum(_ t: Double, _ d: Double, _ i: Float, _ s: Float, _ env: [(Double, Float)] = HapticScore.decay) {
        hums.append(Hum(t: t, d: d, i: i, s: s, env: env))
    }

    /// Scattered taps that thin out, like debris or sparks.
    mutating func scatter(_ t: Double, _ d: Double, _ n: Int, _ i: Float, _ s: Float) {
        var seed: UInt32 = UInt32(n * 7919 + Int(d * 1000))
        func rnd() -> Double {
            seed = seed &* 1_664_525 &+ 1_013_904_223
            return Double(seed >> 8) / Double(1 << 24)
        }
        for k in 0..<n {
            let u = pow((Double(k) + rnd() * 0.7) / Double(n), 1.4)
            tap(t + u * d, i * Float(1 - u * 0.7) * Float(0.6 + rnd() * 0.4), min(1, max(0, s + Float(rnd() - 0.5) * 0.3)))
        }
    }

    static let decay: [(Double, Float)] = [(0, 1), (0.25, 0.55), (0.6, 0.2), (1, 0)]
    static let swell: [(Double, Float)] = [(0, 0.1), (0.7, 0.8), (1, 1)]
    static let arch: [(Double, Float)] = [(0, 0.1), (0.3, 1), (0.7, 0.8), (1, 0)]
    static let quake: [(Double, Float)] = [(0, 0.2), (0.12, 1), (0.25, 0.5), (0.38, 0.95), (0.5, 0.45), (0.62, 0.85), (0.78, 0.4), (0.88, 0.5), (1, 0)]
    static let tail: [(Double, Float)] = [(0, 1), (0.1, 0.8), (0.2, 0.95), (0.35, 0.55), (0.45, 0.65), (0.65, 0.3), (0.75, 0.35), (1, 0)]

    func pattern(gain: Float) throws -> CHHapticPattern {
        func params(_ i: Float, _ s: Float) -> [CHHapticEventParameter] {
            [CHHapticEventParameter(parameterID: .hapticIntensity, value: min(1, max(0.05, i * gain))),
             CHHapticEventParameter(parameterID: .hapticSharpness, value: min(1, max(0, s)))]
        }
        var events = taps.map { CHHapticEvent(eventType: .hapticTransient, parameters: params($0.i, $0.s), relativeTime: $0.t) }
        var curves: [CHHapticParameterCurve] = []
        for h in hums {
            events.append(CHHapticEvent(eventType: .hapticContinuous, parameters: params(h.i, h.s), relativeTime: h.t, duration: h.d))
            if h.env.isEmpty { continue }
            // A curve scales every event after it, so it returns to full level once the rumble ends.
            var points = h.env.prefix(15).map { CHHapticParameterCurve.ControlPoint(relativeTime: $0.0 * h.d, value: $0.1) }
            points.append(.init(relativeTime: h.d + 0.005, value: 1))
            curves.append(CHHapticParameterCurve(parameterID: .hapticIntensityControl, controlPoints: points, relativeTime: h.t))
        }
        return try CHHapticPattern(events: events, parameterCurves: curves)
    }
}

enum HapticLibrary {
    static let kinds = [
        "tap", "tick", "detent", "limit", "select", "toggle", "open", "equip", "pick", "deploy", "warn",
        "fire", "launch", "burst", "zap", "laser", "snipe", "rumble", "bounce", "pop",
        "boom", "nuke", "shatter", "shock", "pulse", "splash", "crumble", "crackle",
        "tread", "land", "hit", "crit", "hurt",
        "start", "turn", "final", "heartbeat", "win", "lose", "draw",
    ]

    /// `k` runs from 0 (faint) to 1 (full force).
    static func score(_ kind: String, _ k: Float) -> HapticScore? {
        var h = HapticScore()
        let d = Double(k)
        switch kind {
        // Interface
        case "tap": h.priority = 0; h.tap(0, 0.5, 0.55)
        case "tick": h.priority = 0; h.tap(0, 0.22 + 0.3 * k, 0.6 + 0.35 * k)
        case "detent": h.priority = 0; h.tap(0, 0.7, 0.9); h.tap(0.03, 0.25, 0.5)
        case "limit": h.priority = 0; h.tap(0, 0.85, 0.3); h.hum(0.005, 0.05, 0.5, 0.2)
        case "select": h.priority = 0; h.tap(0, 0.45, 0.7)
        case "toggle": h.priority = 0; h.tap(0, 0.4, 0.8); h.tap(0.045, 0.65, 0.6)
        case "open": h.priority = 0; h.hum(0, 0.09, 0.3, 0.3, HapticScore.swell); h.tap(0.1, 0.45, 0.5)
        case "equip": h.priority = 0; h.tap(0, 0.4, 0.9); h.tap(0.06, 0.8, 0.6)
        case "pick": h.tap(0, 0.8, 0.5); h.tap(0.08, 0.5, 0.9); h.tap(0.14, 0.35, 1)
        case "deploy":
            h.priority = 3
            h.tap(0, 1, 0.5); h.hum(0.01, 0.25, 0.8, 0.2)
            h.hum(0.3, 0.35, 0.5, 0.4, HapticScore.swell); h.tap(0.66, 0.9, 0.8)
        case "warn": h.tap(0, 0.7, 0.4); h.tap(0.11, 0.7, 0.4)

        // Weapons
        case "fire":
            h.priority = 2
            h.tap(0, 0.75 + 0.25 * k, 0.85)
            h.hum(0.01, 0.12 + 0.16 * d, 0.6 + 0.4 * k, 0.25)
            h.tap(0.14 + 0.16 * d, 0.3, 0.6)
        case "launch":
            h.priority = 2
            h.tap(0, 0.7, 0.6); h.hum(0.02, 0.45, 0.55, 0.5, [(0, 0.5), (0.25, 1), (1, 0)])
        case "burst": h.tap(0, 0.6, 0.8); h.tap(0.025, 0.25, 0.4)
        case "zap":
            h.priority = 2
            h.hum(0, 0.4, 0.6, 1, [(0, 1), (0.1, 0.2), (0.2, 1), (0.3, 0.1), (0.42, 0.9), (0.55, 0.2), (0.65, 0.8), (0.8, 0.2), (1, 0)])
            h.scatter(0, 0.4, 7, 0.8, 1)
        case "laser":
            h.priority = 2
            h.tap(0, 0.8, 1); h.hum(0.01, 0.4, 0.6, 0.75, [(0, 1), (0.7, 0.7), (1, 0)])
        case "snipe":
            h.priority = 2
            h.tap(0, 1, 1); h.hum(0.01, 0.1, 0.9, 0.5); h.tap(0.2, 0.3, 0.3); h.tap(0.34, 0.18, 0.2)
        case "rumble":
            h.priority = 2
            h.hum(0, 1.2, 0.85, 0.1, HapticScore.quake); h.scatter(0.1, 0.9, 6, 0.6, 0.2)
        case "bounce": h.tap(0, 0.35 + 0.3 * k, 0.45); h.tap(0.07, 0.2, 0.6)
        case "pop": h.tap(0, 0.5, 0.9)

        // Impacts
        case "boom":
            h.priority = k > 0.6 ? 3 : 2
            h.tap(0, 0.45 + 0.55 * k, 0.75 - 0.4 * k)
            h.hum(0.01, 0.1 + 0.75 * d * d + 0.1 * d, 0.35 + 0.65 * k, 0.35 - 0.25 * k, k > 0.6 ? HapticScore.tail : HapticScore.decay)
            if k > 0.45 { h.scatter(0.2 + 0.6 * d, 0.4, Int(3 + 5 * k), 0.35, 0.5) }
        case "nuke":
            h.priority = 5
            h.tap(0, 1, 1); h.tap(0.12, 1, 0.3)
            h.hum(0.13, 2.6, 1, 0.15, [(0, 1), (0.15, 0.85), (0.25, 1), (0.4, 0.7), (0.5, 0.8), (0.7, 0.4), (0.8, 0.45), (1, 0)])
            h.scatter(0.3, 1.8, 14, 1, 0.4)
        case "shatter":
            h.priority = 2
            h.tap(0, 0.6 + 0.4 * k, 1); h.scatter(0.03, 0.25 + 0.3 * d, 6 + Int(8 * k), 0.7, 0.95)
        case "shock":
            h.priority = 2
            h.tap(0, 1, 1)
            h.hum(0.01, 0.25 + 0.3 * d, 0.5 + 0.4 * k, 0.9, [(0, 1), (0.15, 0.15), (0.3, 0.9), (0.45, 0.1), (0.6, 0.7), (0.75, 0.1), (0.85, 0.5), (1, 0)])
        case "pulse":
            h.priority = 2
            h.hum(0, 0.12, 0.6, 0.6, HapticScore.swell); h.tap(0.13, 0.6 + 0.4 * k, 0.6)
            h.hum(0.14, 0.2 + 0.35 * d, 0.5 + 0.4 * k, 0.5)
        case "splash":
            h.priority = 2
            h.tap(0, 0.4 + 0.4 * k, 0.3); h.hum(0.01, 0.3 + 0.3 * d, 0.4 + 0.4 * k, 0.3, HapticScore.arch)
            h.scatter(0.35 + 0.3 * d, 0.3, 5, 0.3, 0.7)
        case "crumble":
            h.tap(0, 0.4 + 0.4 * k, 0.25); h.scatter(0.04, 0.35, 8, 0.5, 0.35)
        case "crackle":
            h.priority = 2
            h.tap(0, 0.8, 0.7); h.scatter(0.2, 0.7, 14, 0.55, 1)

        // Tanks
        case "tread":
            h.hum(0, 0.42, 0.35, 0.15, HapticScore.arch)
            for n in 0..<7 { h.tap(Double(n) * 0.06, 0.55, 0.6) }
        case "land": h.tap(0, 0.5 + 0.5 * k, 0.3); h.tap(0.08, 0.3 * k + 0.1, 0.5)
        case "hit":
            h.priority = 3
            h.tap(0, 0.7 + 0.3 * k, 1); h.tap(0.07, 0.5 + 0.3 * k, 0.8)
        case "crit":
            h.priority = 4
            h.tap(0, 1, 1); h.tap(0.07, 0.8, 0.9); h.tap(0.14, 1, 0.6)
            h.hum(0.15, 0.5, 0.9, 0.3, HapticScore.tail)
            h.tap(0.7, 0.5, 1); h.tap(0.78, 0.7, 1)
        case "hurt":
            h.priority = 3
            h.tap(0, 1, 0.3); h.hum(0.01, 0.18, 0.9, 0.15); h.tap(0.22, 0.9, 0.2); h.hum(0.23, 0.25, 0.7, 0.1)

        // Match flow
        case "start":
            h.priority = 4
            h.tap(0, 0.6, 0.4); h.tap(0.15, 0.7, 0.4); h.tap(0.3, 1, 0.5); h.hum(0.31, 0.6, 0.8, 0.2)
        case "turn": h.tap(0, 0.4, 0.5); h.tap(0.09, 0.65, 0.7)
        case "final":
            h.priority = 4
            h.tap(0, 0.8, 0.3); h.tap(0.28, 0.9, 0.3); h.tap(0.56, 1, 0.4); h.hum(0.57, 0.8, 0.9, 0.15, HapticScore.tail)
        case "heartbeat": h.priority = 0; h.tap(0, 0.55, 0.15); h.tap(0.16, 0.35, 0.1)
        case "win":
            h.priority = 6
            for (t, i) in [(0.0, 0.6), (0.15, 0.65), (0.3, 0.7), (0.45, 1.0), (0.95, 0.7), (1.15, 0.8), (1.35, 1.0)] { h.tap(t, Float(i), 0.7) }
            h.hum(0.46, 0.35, 0.6, 0.4); h.hum(1.36, 0.9, 0.8, 0.4, HapticScore.tail)
            h.scatter(1.5, 1.0, 10, 0.6, 1)
        case "lose":
            h.priority = 6
            for (n, t) in [0.0, 0.4, 0.8].enumerated() { h.tap(t, 0.8 - Float(n) * 0.15, 0.3) }
            h.tap(1.2, 0.7, 0.15); h.hum(1.21, 0.9, 0.6, 0.05)
        case "draw":
            h.priority = 6
            h.tap(0, 0.7, 0.5); h.tap(0.5, 0.7, 0.5); h.hum(0.51, 0.5, 0.5, 0.3)
        default: return nil
        }
        return h
    }

    /// A seamless one-second loop for each continuous texture. The level is stepped
    /// in segments because a live intensity control replaces any curve.
    static func texture(_ kind: String) -> HapticScore? {
        var h = HapticScore()
        func steps(_ levels: [Float], _ s: Float) {
            let d = 1 / Double(levels.count)
            for (n, l) in levels.enumerated() { h.hum(Double(n) * d, d, l, s, []) }
        }
        switch kind {
        case "flight": steps([0.5], 0.35)
        case "dig":
            steps([0.5, 0.7, 0.4, 0.65, 0.45, 0.7, 0.5, 0.6], 0.2)
            h.scatter(0, 0.95, 10, 0.7, 0.5)
        case "beam": steps([0.7, 0.45, 0.7, 0.45, 0.7, 0.45, 0.7, 0.45, 0.7, 0.45], 0.85)
        case "burn":
            steps([0.35, 0.45, 0.3, 0.4], 0.3)
            h.scatter(0, 0.95, 12, 0.6, 0.9)
        default: return nil
        }
        return h
    }
}

@MainActor
final class Haptics {
    private var engine: CHHapticEngine?
    private var running = false
    private var gain: Float = 1
    private var cache: [String: CHHapticPattern] = [:]
    private var floorUntil = 0.0
    private var floorPriority = 0
    private var texture: (kind: String, player: CHHapticAdvancedPatternPlayer)?
    private var watchdog: Timer?
    private let supported = CHHapticEngine.capabilitiesForHardware().supportsHaptics

    private lazy var light = UIImpactFeedbackGenerator(style: .light)
    private lazy var heavy = UIImpactFeedbackGenerator(style: .heavy)
    private lazy var notice = UINotificationFeedbackGenerator()

    func setLevel(_ level: Double) {
        let g = Float(max(0, min(1, level)))
        guard g != gain else { return }
        gain = g
        cache.removeAll()
        if g == 0 { suspend() } else { prepare() }
    }

    func prepare() {
        guard supported, gain > 0, !running else { return }
        if engine == nil {
            guard let e = try? CHHapticEngine() else { return }
            e.playsHapticsOnly = true
            e.isAutoShutdownEnabled = false
            e.stoppedHandler = { [weak self] _ in
                Task { @MainActor in self?.lost() }
            }
            e.resetHandler = { [weak self] in
                Task { @MainActor in
                    self?.lost()
                    self?.prepare()
                }
            }
            engine = e
        }
        do {
            try engine?.start()
            running = true
        } catch {
            running = false
        }
    }

    func suspend() {
        endTexture()
        guard running else { return }
        running = false
        engine?.stop(completionHandler: nil)
    }

    private func lost() {
        running = false
        texture = nil
        watchdog?.invalidate()
    }

    func play(_ kind: String, strength: Double) {
        guard gain > 0 else { return }
        let step = Int((max(0, min(1, strength)) * 5).rounded())
        guard let score = HapticLibrary.score(kind, Float(step) / 5) else { return }
        let now = CACurrentMediaTime()
        // Big moments keep the stage; faint touches wait them out.
        if now < floorUntil, score.priority < floorPriority, floorPriority >= 3 { return }
        if score.priority >= 3 {
            floorPriority = score.priority
            floorUntil = now + min(score.duration, score.priority >= 6 ? 2.5 : 0.6)
        }
        prepare()
        guard running, let engine else { return fallback(kind, score) }
        let key = "\(kind)\(step)"
        do {
            let pattern = try cache[key] ?? score.pattern(gain: gain)
            cache[key] = pattern
            try engine.makePlayer(with: pattern).start(atTime: CHHapticTimeImmediate)
        } catch {
            fallback(kind, score)
        }
    }

    func setTexture(_ kind: String, level: Double) {
        guard gain > 0, level > 0 else { return endTexture() }
        prepare()
        guard running, let engine else { return }
        do {
            if texture?.kind != kind {
                endTexture()
                guard let score = HapticLibrary.texture(kind) else { return }
                let player = try engine.makeAdvancedPlayer(with: score.pattern(gain: gain))
                player.loopEnabled = true
                player.loopEnd = 1
                try player.sendParameters([CHHapticDynamicParameter(parameterID: .hapticIntensityControl, value: 0, relativeTime: 0)], atTime: CHHapticTimeImmediate)
                try player.start(atTime: CHHapticTimeImmediate)
                texture = (kind, player)
            }
            let v = Float(min(1, level))
            try texture?.player.sendParameters([CHHapticDynamicParameter(parameterID: .hapticIntensityControl, value: v, relativeTime: 0)], atTime: CHHapticTimeImmediate)
            // The game refreshes a live texture; silence it if updates stop.
            watchdog?.invalidate()
            watchdog = Timer.scheduledTimer(withTimeInterval: 0.6, repeats: false) { [weak self] _ in
                Task { @MainActor in self?.endTexture() }
            }
        } catch {
            endTexture()
        }
    }

    func endTexture() {
        watchdog?.invalidate()
        watchdog = nil
        try? texture?.player.stop(atTime: CHHapticTimeImmediate)
        texture = nil
    }

    private func fallback(_ kind: String, _ score: HapticScore) {
        let g = CGFloat(gain)
        switch kind {
        case "win", "crit": notice.notificationOccurred(.success)
        case "hurt", "lose": notice.notificationOccurred(.error)
        case "warn": notice.notificationOccurred(.warning)
        default:
            let i = CGFloat(score.taps.first?.i ?? 0.5)
            (score.priority >= 2 ? heavy : light).impactOccurred(intensity: i * g)
        }
    }
}
