import AppIntents
import SwiftUI

/// Colours and parts from the 2000s: brushed white case, blue-white LCD, glossy selection.
enum Look {
    static let body = LinearGradient(colors: [Color(white: 0.99), Color(white: 0.86)], startPoint: .top, endPoint: .bottom)
    static let lcd = LinearGradient(colors: [Color(red: 0.93, green: 0.96, blue: 0.98), Color(red: 0.80, green: 0.87, blue: 0.92)], startPoint: .top, endPoint: .bottom)
    static let selection = LinearGradient(stops: [
        .init(color: Color(red: 0.50, green: 0.73, blue: 0.96), location: 0), .init(color: Color(red: 0.24, green: 0.56, blue: 0.91), location: 0.48),
        .init(color: Color(red: 0.13, green: 0.46, blue: 0.87), location: 0.52), .init(color: Color(red: 0.10, green: 0.41, blue: 0.82), location: 1),
    ], startPoint: .top, endPoint: .bottom)
    static let bar = LinearGradient(colors: [Color(white: 0.98), Color(white: 0.76)], startPoint: .top, endPoint: .bottom)
    static let glyph = Color(white: 0.55)
}

struct LCDRow: View {
    var text: String
    var selected: Bool
    var playing = false
    var body: some View {
        HStack(spacing: 4) {
            Text(text).lineLimit(1).truncationMode(.tail)
            Spacer(minLength: 0)
            Image(systemName: playing ? "speaker.wave.2.fill" : "chevron.right").font(.system(size: 9, weight: .bold)).opacity(playing || selected ? 1 : 0.4)
        }
        .font(.custom("Helvetica-Bold", size: 13))
        .foregroundStyle(selected ? .white : .black)
        .padding(.horizontal, 7)
        .frame(maxHeight: .infinity)
        .background { if selected { Look.selection } }
    }
}

/// The small iPod: flip through playlists, press the middle to play. Big targets, for the car.
struct IPodView: View {
    var items: [Item]
    var index: Int
    var note: String?
    var playing: String?

    private func row(_ off: Int) -> Item? {
        guard items.count > abs(off) else { return nil }
        return items[(index + off + items.count) % items.count]
    }

    var body: some View {
        VStack(spacing: 8) {
            VStack(spacing: 0) {
                HStack {
                    Image(systemName: playing == nil ? "pause.fill" : "play.fill").font(.system(size: 7)).foregroundStyle(Color(red: 0.23, green: 0.50, blue: 0.85))
                    Spacer()
                    Text(note ?? "Playlists").font(.custom("Helvetica-Bold", size: 11)).foregroundStyle(.black).lineLimit(1)
                    Spacer()
                    Image(systemName: "battery.100").font(.system(size: 9)).foregroundStyle(.green)
                }
                .padding(.horizontal, 6).frame(height: 16).background(Look.bar)
                if items.isEmpty {
                    Text("Open Tunes to sign in").font(.custom("Helvetica-Bold", size: 12)).foregroundStyle(.black).frame(maxHeight: .infinity)
                } else {
                    ForEach(items.count > 2 ? [-1, 0, 1] : [0], id: \.self) { off in
                        if let it = row(off) { LCDRow(text: it.name, selected: off == 0, playing: it.id == playing) }
                    }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(Look.lcd)
            .clipShape(RoundedRectangle(cornerRadius: 6))
            .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(Color(white: 0.12), lineWidth: 2))

            // The click wheel, flattened: left and right flip, the middle plays.
            HStack(spacing: 0) {
                Button(intent: StepIntent(-1)) { glyph("backward.end.alt.fill") }.accessibilityLabel("Previous playlist")
                Button(intent: PlayIntent(items.isEmpty ? "" : items[index].id)) {
                    Circle().fill(LinearGradient(colors: [Color(white: 0.84), Color(white: 0.98)], startPoint: .top, endPoint: .bottom))
                        .overlay(Circle().strokeBorder(Color(white: 0.7), lineWidth: 0.5))
                        .overlay(Image(systemName: "play.fill").font(.system(size: 17)).foregroundStyle(Look.glyph).offset(x: 1))
                        .frame(width: 50, height: 50)
                }.accessibilityLabel("Play")
                Button(intent: StepIntent(1)) { glyph("forward.end.alt.fill") }.accessibilityLabel("Next playlist")
            }
            .buttonStyle(.plain)
            .frame(height: 56)
            .background(Capsule().fill(Color(white: 0.965)).overlay(Capsule().strokeBorder(Color(white: 0.78), lineWidth: 0.75)))
        }
        .padding(11)
    }

    private func glyph(_ name: String) -> some View {
        Image(systemName: name).font(.system(size: 17)).foregroundStyle(Look.glyph).frame(maxWidth: .infinity, maxHeight: .infinity).contentShape(Rectangle())
    }
}

/// One playlist as a jewel case; the whole thing is the button.
struct CoverView: View {
    var item: Item?
    var note: String?

    var body: some View {
        Button(intent: PlayIntent(item?.id ?? "")) {
            ZStack(alignment: .bottom) {
                if let item, let d = Store.cover(item.id), let img = UIImage(data: d) {
                    Color.clear.overlay(Image(uiImage: img).resizable().scaledToFill()).clipped()
                } else {
                    LinearGradient(colors: [Color(red: 0.36, green: 0.62, blue: 0.93), Color(red: 0.08, green: 0.27, blue: 0.62)], startPoint: .top, endPoint: .bottom)
                        .overlay(Image(systemName: item?.shuffle == true ? "shuffle" : "music.note").font(.system(size: 46, weight: .bold)).foregroundStyle(.white.opacity(0.9)).offset(y: -14))
                }
                // Glass, as on every icon back then.
                LinearGradient(colors: [.white.opacity(0.42), .white.opacity(0.08)], startPoint: .top, endPoint: .bottom)
                    .mask(GeometryReader { g in Ellipse().frame(width: g.size.width * 1.7, height: g.size.height).offset(x: -g.size.width * 0.35, y: -g.size.height * 0.56) })
                HStack(spacing: 6) {
                    Text(note ?? item?.name ?? "Open Tunes to sign in").font(.custom("Helvetica-Bold", size: 14)).lineLimit(2).multilineTextAlignment(.leading)
                    Spacer(minLength: 0)
                    Image(systemName: "play.circle.fill").font(.system(size: 26))
                }
                .foregroundStyle(.white).shadow(color: .black.opacity(0.6), radius: 1, y: 1)
                .padding(.horizontal, 12).padding(.top, 18).padding(.bottom, 11)
                .background(LinearGradient(colors: [.clear, .black.opacity(0.78)], startPoint: .top, endPoint: .bottom))
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Play \(item?.name ?? "playlist")")
    }
}
