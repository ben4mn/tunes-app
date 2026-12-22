import SwiftUI
import WidgetKit

@main
struct TunesWidgets: WidgetBundle {
    var body: some Widget {
        IPodWidget()
        CoverWidget()
    }
}

struct Entry: TimelineEntry {
    var date: Date
    var items: [Item]
    var index: Int
    var note: String?
    var playing: String?

    static func now(_ date: Date = Date()) -> Entry {
        Entry(date: date, items: Store.items, index: Store.index, note: Store.note(at: date), playing: Store.playing)
    }
    /// Now, plus one more when the note on the LCD should go away.
    static var timeline: [Entry] {
        let first = now()
        return first.note == nil ? [first] : [first, now(first.date.addingTimeInterval(Store.noteLife + 1))]
    }
    static let sample = Entry(date: .now, items: ["Shuffle Songs", "On-The-Go", "Road Trip"].map { Item(id: $0, name: $0, uri: "") }, index: 1)
}

struct IPodProvider: TimelineProvider {
    func placeholder(in _: Context) -> Entry { .sample }
    func getSnapshot(in _: Context, completion: @escaping (Entry) -> Void) { completion(Store.items.isEmpty ? .sample : .now()) }
    func getTimeline(in _: Context, completion: @escaping (Timeline<Entry>) -> Void) { completion(Timeline(entries: Entry.timeline, policy: .never)) }
}

struct IPodWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "ipod", provider: IPodProvider()) { e in
            IPodView(items: e.items, index: e.index, note: e.note, playing: e.playing)
                .containerBackground(for: .widget) { Look.body }
        }
        .configurationDisplayName("iPod")
        .description("Flip through your playlists and press the middle to play.")
        .supportedFamilies([.systemSmall])
        .contentMarginsDisabled()
    }
}

struct CoverEntry: TimelineEntry {
    var date: Date
    var item: Item?
    var note: String?
}

struct CoverProvider: AppIntentTimelineProvider {
    private func entry(_ c: ChoosePlaylist, _ date: Date = Date()) -> CoverEntry {
        let items = Store.items
        let item = items.first { $0.id == c.playlist?.id } ?? items.first
        // Notes are shared; only errors and this widget's own playlist belong here.
        let note = Store.note(at: date)
        return CoverEntry(date: date, item: item, note: note == "Now Playing" && Store.playing != item?.id ? nil : note)
    }
    func placeholder(in _: Context) -> CoverEntry { CoverEntry(date: .now, item: Item(id: "x", name: "Playlist", uri: "")) }
    func snapshot(for c: ChoosePlaylist, in _: Context) async -> CoverEntry { entry(c) }
    func timeline(for c: ChoosePlaylist, in _: Context) async -> Timeline<CoverEntry> {
        let first = entry(c)
        return Timeline(entries: first.note == nil ? [first] : [first, entry(c, first.date.addingTimeInterval(Store.noteLife + 1))], policy: .never)
    }
}

struct CoverWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "cover", intent: ChoosePlaylist.self, provider: CoverProvider()) { e in
            CoverView(item: e.item, note: e.note).containerBackground(for: .widget) { Color.black }
        }
        .configurationDisplayName("Playlist")
        .description("One playlist, one tap.")
        .supportedFamilies([.systemSmall])
        .contentMarginsDisabled()
    }
}
