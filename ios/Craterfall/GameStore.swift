import Foundation

/// Settings and names the game keeps between launches.
struct GameStore {
    private static let key = "game.store"
    let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
    }

    var values: [String: String] {
        defaults.dictionary(forKey: Self.key) as? [String: String] ?? [:]
    }

    func set(_ key: String, _ value: String) {
        guard key.hasPrefix("craterfall-"), value.utf8.count < 64_000 else { return }
        var all = values
        all[key] = value
        defaults.set(all, forKey: Self.key)
    }
}
