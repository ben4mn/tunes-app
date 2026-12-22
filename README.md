# Tunes

Your Spotify library, the way it used to look: an LCD display, a source list and Cover Flow on a wide screen, and a click-wheel player on a narrow one. On a folding phone you get both.

**[See it and try the demo](https://ben4mn.github.io/tunes-app/)** (no account needed)

![The wide view, in demo mode](docs/desktop.png)

<img src="docs/narrow.png" alt="The click-wheel player on a narrow screen" width="260">

## Use it (about two minutes, nothing to install)

You need **Spotify Premium** and a free Spotify app of your own. Spotify only lets a small app like this serve its owner and a few people they add by hand, so everyone brings their own.

1. Open the [Spotify dashboard](https://developer.spotify.com/dashboard) and choose **Create app**. Any name and description will do.
2. As the redirect URI, add exactly:
   ```
   https://ben4mn.github.io/tunes-app/app/
   ```
3. Tick **Web API** and **Web Playback SDK**, then save.
4. Copy the **Client ID**, open [Tunes](https://ben4mn.github.io/tunes-app/app/), paste it and sign in.

There is no client secret and no Tunes server. Your sign-in and your library stay in your browser, which talks to Spotify directly.

**On a phone:** use Share > Add to Home Screen, then open it from there. iOS keeps Home Screen apps separate from Safari, so it asks for the Client ID and sign-in once more.

**The first load is slow.** Spotify limits small apps tightly, so Tunes fetches your liked songs gently and then keeps them.

## What it does

- Cover Flow, album grid and list views, search, playlists and playlist folders
- Click wheel that speeds up as you spin, with the big letter in long lists; hold MENU to go home
- Plays in the page on computers and phones, or on any Spotify Connect speaker
- Car Mode with large buttons
- Installs as an app, and works from its cache when Spotify is slow

## Run or host your own copy

```bash
git clone https://github.com/ben4mn/tunes-app.git
cd tunes-app
npm install
npm run dev
```

Open <http://127.0.0.1:5173> and register `http://127.0.0.1:5173/` as a redirect URI (Spotify wants the number, not `localhost`). For a look without signing in, open <http://127.0.0.1:5173/?demo>.

To host it, pick one:

- **GitHub Pages:** fork this repository, then set Settings > Pages > Source to **GitHub Actions** and run the *Pages* workflow. Your copy's redirect URI is shown on its sign-in screen.
- **Docker:** `docker compose up -d --build` serves it on port 8080. Put HTTPS in front; Spotify requires it for anything but `127.0.0.1`. This way Tunes can also read how long Spotify wants it to wait when it's rate-limited.

To skip the paste-your-ID step on your own copy, set `VITE_SPOTIFY_CLIENT_ID` in `.env` (see `.env.example`) before building.

## iPhone and CarPlay widgets (`ios/`)

A small native app with two widgets: **iPod**, to flip through playlists and press the middle to play, and **Playlist**, one cover and one tap. Small widgets also show in CarPlay, and their buttons work in cars with a touchscreen. They start music in the Spotify app.

You need a Mac with Xcode and [XcodeGen](https://github.com/yonaskolb/XcodeGen). Fill in the four values at the top of `ios/project.yml`, then:

```bash
cd ios && xcodegen && open Tunes.xcodeproj
```

Sign-in uses the same redirect URI as the web app above.

## Notes on Spotify's API (December 2026)

- Playlist contents come from `/playlists/{id}/items`; each entry is `item` (older: `track`).
- Search returns at most 10 results a request.
- Apps get no audio data, so there is no visualizer or equalizer.
- Quotas are per developer account, not per app. Loading a big library over and over can block it for hours.

## Contributing

Issues and pull requests are welcome. This repository is published from a private one, so a merged change shows up here with the next release.

## Not affiliated

An independent fan project. Not affiliated with, or endorsed by, Spotify or Apple. Spotify is a trademark of Spotify AB; iPod, iTunes, iPhone, CarPlay and Cover Flow are trademarks of Apple Inc.

[MIT](LICENSE)
