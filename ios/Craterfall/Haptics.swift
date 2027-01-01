import CoreHaptics
import UIKit

/// One designed touch: taps over short, fading rumbles.
struct HapticScore {
    struct Tap { var t: Double; var i: Float; var s: Float }
    struct Hum { var t: Double; var d: Double; var i: Float; var s: Float }

    var taps: [Tap] = []
    var hums: [Hum] = []
    /// The end of a match holds the floor against damage pulses.
    var closing = false

    var duration: Double {
        max(taps.map(\.t).max() ?? 0, hums.map { $0.t + $0.d }.max() ?? 0)
    }

    mutating func tap(_ t: Double, _ i: Float, _ s: Float) { taps.append(Tap(t: t, i: i, s: s)) }

    /// A rumble that fades out over `d` seconds.
    mutating func hum(_ t: Double, _ d: Double, _ i: Float, _ s: Float) {
        hums.append(Hum(t: t, d: d, i: i, s: s))
    }

    private static let decay: [(Double, Float)] = [(0, 1), (0.25, 0.55), (0.6, 0.2), (1, 0)]

    func pattern(gain: Float) throws -> CHHapticPattern {
        func params(_ i: Float, _ s: Float) -> [CHHapticEventParameter] {
            [CHHapticEventParameter(parameterID: .hapticIntensity, value: min(1, max(0.05, i * gain))),
             CHHapticEventParameter(parameterID: .hapticSharpness, value: min(1, max(0, s)))]
        }
        var events = taps.map { CHHapticEvent(eventType: .hapticTransient, parameters: params($0.i, $0.s), relativeTime: $0.t) }
        var curves: [CHHapticParameterCurve] = []
        for h in hums {
            events.append(CHHapticEvent(eventType: .hapticContinuous, parameters: params(h.i, h.s), relativeTime: h.t, duration: h.d))
            // A curve scales every event after it, so it returns to full level once the rumble ends.
            var points = Self.decay.map { CHHapticParameterCurve.ControlPoint(relativeTime: $0.0 * h.d, value: $0.1) }
            points.append(.init(relativeTime: h.d + 0.005, value: 1))
            curves.append(CHHapticParameterCurve(parameterID: .hapticIntensityControl, controlPoints: points, relativeTime: h.t))
        }
        return try CHHapticPattern(events: events, parameterCurves: curves)
    }
}

enum HapticLibrary {
    static let kinds = ["hit", "crit", "hurt", "win", "lose"]

    /// `k` runs from 0 (a graze) to 1 (a heavy hit).
    static func score(_ kind: String, _ k: Float) -> HapticScore? {
        var h = HapticScore()
        let d = Double(k)
        switch kind {
        case "hit":
            // Damage dealt: one clean knock.
            h.tap(0, 0.5 + 0.35 * k, 0.55)
            if k >= 0.4 { h.hum(0.01, 0.06 + 0.08 * d, 0.2 + 0.25 * k, 0.3) }
        case "crit":
            // A big hit: a firm double knock.
            h.tap(0, 0.9, 0.6)
            h.tap(0.1, 0.7, 0.45)
            h.hum(0.11, 0.25, 0.5, 0.25)
        case "hurt":
            // Damage taken: a duller, rounder thud.
            h.tap(0, 0.55 + 0.3 * k, 0.2)
            h.hum(0.01, 0.12 + 0.1 * d, 0.3 + 0.25 * k, 0.15)
        case "win":
            // Follows the rhythm of the victory fanfare.
            h.closing = true
            for (t, i) in [(0.0, 0.45), (0.15, 0.5), (0.3, 0.55), (0.45, 0.8), (0.95, 0.55), (1.15, 0.65), (1.35, 0.9)] { h.tap(t, Float(i), 0.5) }
            h.hum(0.46, 0.25, 0.4, 0.3)
            h.hum(1.36, 0.6, 0.55, 0.3)
        case "lose":
            h.closing = true
            h.tap(0, 0.4, 0.15)
            h.tap(0.4, 0.3, 0.1)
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
    private var quietUntil = 0.0
    nonisolated static var hardwareSupported: Bool { CHHapticEngine.capabilitiesForHardware().supportsHaptics }
    private let supported = Haptics.hardwareSupported

    private lazy var impact = UIImpactFeedbackGenerator(style: .medium)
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
                Task { @MainActor in self?.running = false }
            }
            e.resetHandler = { [weak self] in
                Task { @MainActor in
                    self?.running = false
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
        guard running else { return }
        running = false
        engine?.stop(completionHandler: nil)
    }

    func play(_ kind: String, strength: Double) {
        guard gain > 0 else { return }
        let step = Int((max(0, min(1, strength)) * 5).rounded())
        guard let score = HapticLibrary.score(kind, Float(step) / 5) else { return }
        let now = CACurrentMediaTime()
        // Damage pulses never overlap, however fast the game sends them.
        if now < quietUntil, !score.closing { return }
        quietUntil = now + (score.closing ? score.duration : 0.25)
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

    private func fallback(_ kind: String, _ score: HapticScore) {
        if kind == "win" { return notice.notificationOccurred(.success) }
        let i = CGFloat((score.taps.first?.i ?? 0.5) * gain)
        impact.impactOccurred(intensity: i)
    }
}
