# MyDeemo Public App Repository

Deploy the contents of this archive to the **root** of `naoto74/mydeemo` and enable GitHub Pages.

Expected URL: `https://naoto74.github.io/mydeemo/`

App version: **1.3.0**. Service Worker protocol: **1**.

This archive contains only the app shell and runtime assets. It intentionally excludes song metadata, charts, MP3 files, debug tools, tests and development documentation. Private song data is loaded through the Service Worker from `naoto74/mydeemo_data`.

### v1.3.0 changes

- Slide contacts score Charming when touched within the contact window; missed Slide points score Miss. Slide points do not score Normal.
- Tap / Special Tap judgement effects are anchored at the actual pointer Y position. Slide effects remain anchored to the judgement line.
- Full Combo and All Charming show their matching SVG badge for about one second before the result screen.
- Result screen shows the song, difficulty, accuracy, Charming Hits / total, Combo / total, Full Combo status and NEW RECORD when accuracy exceeds the device-local best. Actions are Retry and Next.

The game uses `/mydeemo/` as its base path and works with GitHub Pages project-site hosting.
