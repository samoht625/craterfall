import UIKit

@MainActor
final class Haptics {
    private let light = UIImpactFeedbackGenerator(style: .light)
    private let medium = UIImpactFeedbackGenerator(style: .medium)
    private let heavy = UIImpactFeedbackGenerator(style: .heavy)
    private let rigid = UIImpactFeedbackGenerator(style: .rigid)
    private let selection = UISelectionFeedbackGenerator()
    private let notice = UINotificationFeedbackGenerator()

    func prepare() {
        light.prepare()
        heavy.prepare()
        selection.prepare()
    }

    func play(_ kind: String, strength: Double) {
        switch kind {
        case "tap": light.impactOccurred(intensity: 0.7)
        case "tick": selection.selectionChanged()
        case "select": light.impactOccurred(intensity: 0.5)
        case "fire": rigid.impactOccurred(intensity: 1)
        case "boom":
            let s = CGFloat(max(0, min(1, strength)))
            if s > 0.45 { heavy.impactOccurred(intensity: 0.6 + 0.4 * s) } else { medium.impactOccurred(intensity: 0.5 + s) }
        case "hit": notice.notificationOccurred(.success)
        case "hurt": notice.notificationOccurred(.error)
        case "win": notice.notificationOccurred(.success)
        case "warn": notice.notificationOccurred(.warning)
        default: break
        }
    }
}
