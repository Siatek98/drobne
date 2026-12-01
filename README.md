# drobne.

[![CI](https://github.com/Siatek98/drobne/actions/workflows/ci.yml/badge.svg)](https://github.com/Siatek98/drobne/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

[Wersja polska](README.pl.md)

drobne. is a small, finite feed that replaces endless social timelines. It mixes news, questions, trivia and
technology from public sources, opens them in a clean reader and tells you when there is nothing new left.
It needs no accounts or API keys. The interface is in Polish.

## Architecture

```mermaid
flowchart LR
    subgraph UI [www/: one interface]
        S[Sources] --> F[Filters] --> C[Feed]
        C --> R[Reader<br/>Mozilla Readability]
        R --> A[AI panel and chat]
    end
    UI --- D[Browser / Electron]
    UI --- P[Android, Capacitor 6]
    D -->|/proxy, public hosts only| Y[server.py<br/>Python standard library]
    P -->|native HTTP| I[(Public sources)]
    Y --> I
    D -->|/ai, same origin| Y
    P -->|/ai with token, VPN| Y
    Y --> L[Codex CLI, then Claude CLI]
```

## Features

- Sources: RSS, Hacker News, Lobsters, StackExchange, Wikipedia, Atlas Obscura, xkcd and GitHub.
  A new RSS feed is one line in `www/sources.js`.
- Reader: article extraction, best StackExchange answers, Ask HN comments, full Wikipedia entries and READMEs.
- Filters: word-prefix and whole-word rules that handle Polish letters, plus muted words and sources.
- A finite feed: seen cards move to the end for three days, with a pause every 60 cards.
- Optional AI translation, context and chat through a signed-in Codex or Claude CLI.
- Android app that fetches sources directly and works without the server.
- Chromium extension that redirects x.com to the local feed.

## Security model

- The server listens on `127.0.0.1`. A second address is opened only when `DROBNE_WG` is set.
- `/ai` and `/proxy` check `Host`, `Origin` and `Sec-Fetch-Site`, so other websites and DNS rebinding cannot use them.
- On the second address they also require `X-Drobne-Token`. `DROBNE_AI_WITHOUT_TOKEN=1` turns this off and exists
  only for older app builds inside a trusted VPN.
- `/proxy` connects only to public IP addresses, checked after name resolution and on every redirect.
- The HTTP connection is not encrypted. Use a VPN such as WireGuard.
- Codex runs in a read-only sandbox. Claude gets web search and page reading, or no tools.
- Article text sent to the AI panel goes to the provider behind the selected CLI.

## Quick Start

Requires Python 3.11 or newer.

```bash
python3 server.py
```

Open `http://localhost:8787`. To run it as a service, adjust the path in `drobne.service` and install it as a
systemd user unit. For a desktop window, run `electron desktop`.

### Phone with AI over a VPN

```bash
mkdir -p ~/.config/drobne
install -m 600 drobne.env.example ~/.config/drobne/env
```

```ini
DROBNE_WG=10.0.0.1
DROBNE_TOKEN=<random token>
```

### Android

Requires Node.js 22, JDK 17 and Android SDK 34.

```bash
npm ci
npx cap sync android
cp android/local-config.example.js android/local-config.js   # optional: server address and token
npm run apk
```

An APK built with your `local-config.js` contains the token. Build without that file before publishing.

### Extension

In `chrome://extensions`, enable developer mode and load the `extension/` folder.

## Tests

```bash
pip install pytest ruff
ruff check server.py tests
pytest
npm test
```

## Screenshots

Add to `docs/screenshots/` and link here:

1. `feed.png`: the desktop feed with channels and progress.
2. `reader.png`: an article in the reader with the context panel.
3. `mobile.png`: the compact list on a phone.

## License

[MIT](LICENSE). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for bundled code.
