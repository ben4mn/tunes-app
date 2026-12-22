import AuthenticationServices
import SwiftUI
import WidgetKit

@main
struct TunesApp: App {
    var body: some Scene { WindowGroup { Home() } }
}

@MainActor @Observable
final class Model {
    var items = Store.items
    var signedIn = Keychain.tokens != nil
    var busy = false
    var message: String?
    var tick = 0 // bumped after a widget button changed the shared state

    init() {
        #if DEBUG
        if ProcessInfo.processInfo.environment["TUNES_DEMO"] == "1" {
            items = ["Shuffle Songs", "Tis the Holiday", "Throwing it Back", "Classical Bangers", "That's the One", "SKRILL FIX", "House Warming Jams"].enumerated().map { Item(id: "demo\($0)", name: $1, uri: "demo", shuffle: $0 == 0) }
            Store.items = items
            signedIn = true
            WidgetCenter.shared.reloadAllTimelines()
        }
        #endif
    }

    func signIn(_ session: WebAuthenticationSession) async {
        let verifier = (0 ..< 64).map { _ in String("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~".randomElement()!) }.joined()
        do {
            let back = try await session.authenticate(using: Spotify.authorizeURL(verifier: verifier), callbackURLScheme: "tunes-player")
            guard let code = URLComponents(url: back, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "code" })?.value else { message = "Spotify didn't sign you in."; return }
            try await Spotify.finishSignIn(code: code, verifier: verifier)
            signedIn = true
            await refresh()
        } catch let e as ASWebAuthenticationSessionError where e.code == .canceledLogin {
        } catch { message = error.localizedDescription }
    }

    func refresh() async {
        busy = true
        defer { busy = false }
        do {
            items = try await Spotify.loadItems()
            Store.items = items
            for item in items { await cover(item) }
            WidgetCenter.shared.reloadAllTimelines()
        } catch { message = error.localizedDescription }
    }

    /// Small copies: widgets have little memory.
    private func cover(_ item: Item) async {
        guard Store.cover(item.id) == nil, let s = item.imageURL, let url = URL(string: s),
              let (d, _) = try? await URLSession.shared.data(from: url), let img = UIImage(data: d) else { return }
        let small = await img.byPreparingThumbnail(ofSize: CGSize(width: 320, height: 320)) ?? img
        if let jpeg = small.jpegData(compressionQuality: 0.75) { Store.setCover(item.id, jpeg) }
    }

    func signOut() {
        Keychain.tokens = nil
        signedIn = false
        items = []
        Store.items = []
        WidgetCenter.shared.reloadAllTimelines()
    }
}

struct Home: View {
    @State private var m = Model()
    @Environment(\.webAuthenticationSession) private var web
    @Environment(\.scenePhase) private var phase

    var body: some View {
        ScrollView {
            VStack(spacing: 22) {
                Text("Tunes").font(.custom("Helvetica-Bold", size: 20)).foregroundStyle(Color(white: 0.25)).shadow(color: .white, radius: 0, y: 1)
                if m.signedIn {
                    // The widgets themselves, live.
                    TimelineView(.periodic(from: .now, by: 1)) { t in
                        HStack(spacing: 18) {
                            IPodView(items: m.items, index: Store.index, note: Store.note(at: t.date), playing: Store.playing).background(Look.body).frame(width: 158, height: 158)
                                .clipShape(RoundedRectangle(cornerRadius: 24)).shadow(color: .black.opacity(0.3), radius: 5, y: 3)
                            CoverView(item: m.items.isEmpty ? nil : m.items[Store.index]).frame(width: 158, height: 158)
                                .clipShape(RoundedRectangle(cornerRadius: 24)).shadow(color: .black.opacity(0.3), radius: 5, y: 3)
                        }
                    }
                    note("Add these to CarPlay: Settings, General, CarPlay, your car, Widgets. They work on the Home Screen too.")
                    note("Music plays in the Spotify app. If a button says “Open Spotify first”, open Spotify once.")
                    HStack(spacing: 12) {
                        Button(m.busy ? "Updating…" : "Update Playlists") { Task { await m.refresh() } }.disabled(m.busy)
                        Link("Open Spotify", destination: URL(string: "spotify:")!)
                        Button("Sign Out", action: m.signOut)
                    }
                } else {
                    note("Sign in to Spotify to put your playlists on CarPlay.")
                    Button("Sign In with Spotify") { Task { await m.signIn(web) } }
                }
                if let s = m.message { note(s) }
            }
            .buttonStyle(Aqua())
            .padding(20).frame(maxWidth: .infinity)
        }
        .background(LinearGradient(colors: [Color(white: 0.82), Color(white: 0.64)], startPoint: .top, endPoint: .bottom).ignoresSafeArea())
        .preferredColorScheme(.light)
        .onChange(of: phase) { if phase == .active { m.items = Store.items } }
    }

    private func note(_ s: String) -> some View {
        Text(s).font(.custom("Helvetica", size: 14)).foregroundStyle(Color(white: 0.2)).multilineTextAlignment(.center).frame(maxWidth: 340)
    }
}

/// The glossy grey button from iTunes' toolbar.
struct Aqua: ButtonStyle {
    func makeBody(configuration c: Configuration) -> some View {
        c.label.font(.custom("Helvetica-Bold", size: 13)).foregroundStyle(Color(white: 0.2)).padding(.horizontal, 13).padding(.vertical, 9)
            .background(LinearGradient(stops: [.init(color: .white, location: 0), .init(color: Color(white: 0.9), location: 0.5), .init(color: Color(white: 0.8), location: 0.51), .init(color: Color(white: 0.92), location: 1)], startPoint: .top, endPoint: .bottom))
            .clipShape(Capsule()).overlay(Capsule().strokeBorder(Color(white: 0.45), lineWidth: 0.75)).opacity(c.isPressed ? 0.7 : 1)
    }
}
