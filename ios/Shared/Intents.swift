import AppIntents
import WidgetKit

struct StepIntent: AppIntent {
    static let title: LocalizedStringResource = "Next Playlist"
    static let isDiscoverable = false
    @Parameter(title: "Rows") var by: Int
    init() {}
    init(_ by: Int) { self.by = by }
    func perform() async throws -> some IntentResult {
        Store.step(by)
        return .result()
    }
}

struct PlayIntent: AppIntent {
    static let title: LocalizedStringResource = "Play Playlist"
    static let isDiscoverable = false
    @Parameter(title: "Playlist") var id: String
    init() {}
    init(_ id: String) { self.id = id }
    func perform() async throws -> some IntentResult {
        guard let item = Store.items.first(where: { $0.id == id }) else { return .result() }
        do {
            try await Spotify.play(item)
            Store.say("Now Playing", playing: item.id)
        } catch {
            Store.say((error as? SpotifyError)?.text ?? "No connection")
        }
        WidgetCenter.shared.reloadAllTimelines()
        return .result()
    }
}

struct PlaylistEntity: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Playlist"
    static let defaultQuery = PlaylistQuery()
    var id: String
    var name: String
    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }
}

struct PlaylistQuery: EntityQuery {
    func entities(for ids: [String]) async throws -> [PlaylistEntity] { try await suggestedEntities().filter { ids.contains($0.id) } }
    func suggestedEntities() async throws -> [PlaylistEntity] { Store.items.map { PlaylistEntity(id: $0.id, name: $0.name) } }
    func defaultResult() async -> PlaylistEntity? { try? await suggestedEntities().first }
}

struct ChoosePlaylist: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "Choose Playlist"
    @Parameter(title: "Playlist") var playlist: PlaylistEntity?
}
