import Foundation
import Security

/// One thing a widget can play. The liked songs are item zero, "Shuffle Songs".
struct Item: Codable, Identifiable, Hashable {
    var id: String
    var name: String
    var uri: String
    var shuffle = false
    var imageURL: String?
}

/// What the app and its widgets share. It all lives in a shared keychain group rather than an app
/// group, because the team's general-purpose provisioning profile covers that without any setup.
enum Store {
    private struct Note: Codable { var text: String; var at: Date }

    static var items: [Item] {
        get { Keychain.read("items") ?? [] }
        set { Keychain.write("items", newValue) }
    }
    /// The highlighted row in the iPod widget.
    static var index: Int {
        get { let n = items.count; return n == 0 ? 0 : min(max(Keychain.read("index") ?? 0, 0), n - 1) }
        set { Keychain.write("index", newValue) }
    }
    static func step(_ by: Int) {
        let n = items.count
        if n > 0 { index = (index + by + n) % n }
        clearNote()
    }

    /// A short note on the LCD ("Now Playing", "Open Spotify first"), gone after `noteLife` seconds.
    static let noteLife: TimeInterval = 20
    static func say(_ text: String, playing: String? = nil) {
        Keychain.write("note", Note(text: text, at: Date()))
        if let playing { Keychain.write("playing", playing) }
    }
    static func note(at date: Date) -> String? {
        guard let n: Note = Keychain.read("note"), date.timeIntervalSince(n.at) < noteLife else { return nil }
        return n.text
    }
    static func clearNote() { Keychain.delete("note") }
    static var playing: String? { Keychain.read("playing") }

    /// Small cover images (JPEG), kept per playlist.
    static func cover(_ id: String) -> Data? { Keychain.read("cover-\(id)") }
    static func setCover(_ id: String, _ jpeg: Data) { Keychain.write("cover-\(id)", jpeg) }
}

struct Tokens: Codable {
    var access: String
    var refresh: String
    var expires: Date
}

enum Keychain {
    private static func query(_ key: String) -> [String: Any] {
        var q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "tunes", kSecAttrAccount as String: key]
        // Without a signing team (simulator) the group has no prefix; then the default group is used.
        if let g = Bundle.main.object(forInfoDictionaryKey: "KeychainGroup") as? String, !g.hasPrefix("com.") { q[kSecAttrAccessGroup as String] = g }
        return q
    }
    static func read<T: Decodable>(_ key: String) -> T? {
        var q = query(key)
        q[kSecReturnData as String] = true
        var out: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return nil }
        return try? JSONDecoder().decode(T.self, from: d)
    }
    static func write<T: Encodable>(_ key: String, _ value: T) {
        guard let d = try? JSONEncoder().encode(value) else { return }
        // Readable with the phone locked: that's how it is in the car.
        let values: [String: Any] = [kSecValueData as String: d, kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
        if SecItemUpdate(query(key) as CFDictionary, values as CFDictionary) == errSecItemNotFound {
            SecItemAdd(query(key).merging(values) { $1 } as CFDictionary, nil)
        }
    }
    static func delete(_ key: String) { SecItemDelete(query(key) as CFDictionary) }

    static var tokens: Tokens? {
        get { read("tokens") }
        set { if let newValue { write("tokens", newValue) } else { delete("tokens") } }
    }
}
