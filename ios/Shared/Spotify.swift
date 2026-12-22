import CryptoKit
import Foundation

struct SpotifyError: LocalizedError {
    var status: Int
    var text: String
    var errorDescription: String? { text }
}

/// The few Spotify Web API calls the widgets need.
enum Spotify {
    static let clientID = Bundle.main.object(forInfoDictionaryKey: "SpotifyClientID") as? String ?? ""
    static let redirect = "https://ben4mn.github.io/tunes-app/app/" // hands the code to tunes-player://auth; only this app can use it
    static let scopes = "user-read-private user-library-read playlist-read-private playlist-read-collaborative user-read-playback-state user-modify-playback-state"

    // MARK: sign-in (PKCE)

    static func authorizeURL(verifier: String) -> URL {
        let hash = Data(SHA256.hash(data: Data(verifier.utf8))).base64EncodedString()
            .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
        var c = URLComponents(string: "https://accounts.spotify.com/authorize")!
        c.queryItems = ["client_id": clientID, "response_type": "code", "redirect_uri": redirect, "code_challenge_method": "S256", "code_challenge": hash, "scope": scopes, "state": "ios-app"]
            .map { URLQueryItem(name: $0.key, value: $0.value) }
        return c.url!
    }
    static func finishSignIn(code: String, verifier: String) async throws {
        try await token(["grant_type": "authorization_code", "code": code, "redirect_uri": redirect, "client_id": clientID, "code_verifier": verifier], old: nil)
    }
    @discardableResult
    private static func token(_ body: [String: String], old: Tokens?) async throws -> Tokens {
        struct Reply: Decodable { var access_token: String; var refresh_token: String?; var expires_in: Double }
        var r = URLRequest(url: URL(string: "https://accounts.spotify.com/api/token")!)
        r.httpMethod = "POST"
        r.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        var ok = CharacterSet.alphanumerics
        ok.insert(charactersIn: "-._~")
        r.httpBody = Data(body.map { "\($0)=\($1.addingPercentEncoding(withAllowedCharacters: ok) ?? "")" }.joined(separator: "&").utf8)
        let (d, res) = try await URLSession.shared.data(for: r)
        let status = (res as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200 else { throw SpotifyError(status: status, text: "Sign in again in Tunes") }
        let j = try JSONDecoder().decode(Reply.self, from: d)
        let t = Tokens(access: j.access_token, refresh: j.refresh_token ?? old?.refresh ?? "", expires: Date().addingTimeInterval(j.expires_in - 60))
        Keychain.tokens = t
        return t
    }
    private static func access() async throws -> String {
        guard let t = Keychain.tokens else { throw SpotifyError(status: 401, text: "Sign in in Tunes") }
        if t.expires > Date() { return t.access }
        return try await token(["grant_type": "refresh_token", "refresh_token": t.refresh, "client_id": clientID], old: t).access
    }

    // MARK: requests

    @discardableResult
    static func call(_ method: String = "GET", _ path: String, body: [String: Any]? = nil) async throws -> Data {
        var r = URLRequest(url: URL(string: path.hasPrefix("http") ? path : "https://api.spotify.com/v1" + path)!, timeoutInterval: 10)
        r.httpMethod = method
        r.setValue("Bearer \(try await access())", forHTTPHeaderField: "Authorization")
        if let body {
            r.httpBody = try JSONSerialization.data(withJSONObject: body)
            r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        let (d, res) = try await URLSession.shared.data(for: r)
        let status = (res as? HTTPURLResponse)?.statusCode ?? 0
        guard (200 ..< 300).contains(status) else {
            throw SpotifyError(status: status, text: status == 429 ? "Spotify is busy" : status == 404 ? "Open Spotify first" : "Spotify error \(status)")
        }
        return d
    }

    /// Playlists for the widgets, with "Shuffle Songs" first. One or two requests.
    static func loadItems() async throws -> [Item] {
        struct Me: Decodable { var id: String }
        struct Page: Decodable {
            struct Image: Decodable { var url: String }
            struct Playlist: Decodable { var id: String; var name: String; var uri: String; var images: [Image]? }
            var items: [Playlist?]
            var next: String?
        }
        let me = try JSONDecoder().decode(Me.self, from: try await call("GET", "/me"))
        var out = [Item(id: "liked", name: "Shuffle Songs", uri: "spotify:user:\(me.id):collection", shuffle: true)]
        var next: String? = "/me/playlists?limit=50"
        while let path = next {
            let page = try JSONDecoder().decode(Page.self, from: try await call("GET", path))
            out += page.items.compactMap { $0 }.map { Item(id: $0.id, name: $0.name.trimmingCharacters(in: .whitespaces), uri: $0.uri, imageURL: $0.images?.first?.url) }
            next = page.next
        }
        return out
    }

    struct Device: Decodable { var id: String?; var name: String; var type: String; var is_active: Bool }

    /// Where to play: this phone's Spotify app, or a speaker that's already active. Never a Tunes tab on some computer.
    static func pick(_ all: [Device]) -> Device? {
        let usable = all.filter { $0.id != nil && $0.type != "Computer" }
        return usable.first { $0.is_active } ?? usable.first { $0.type == "Smartphone" }
    }

    static func play(_ item: Item) async throws {
        struct Reply: Decodable { var devices: [Device] }
        let all = try JSONDecoder().decode(Reply.self, from: try await call("GET", "/me/player/devices")).devices
        guard let id = pick(all)?.id else { throw SpotifyError(status: 404, text: "Open Spotify first") }
        let path = "/me/player/play?device_id=\(id)"
        do {
            try await call("PUT", path, body: ["context_uri": item.uri])
        } catch let e as SpotifyError where e.status == 404 {
            // Known but dozing: moving playback to it wakes it.
            try await call("PUT", "/me/player", body: ["device_ids": [id], "play": false])
            try await Task.sleep(for: .milliseconds(900))
            try await call("PUT", path, body: ["context_uri": item.uri])
        }
        if item.shuffle { _ = try? await call("PUT", "/me/player/shuffle?state=true&device_id=\(id)") }
    }
}
