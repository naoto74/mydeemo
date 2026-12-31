# MyDeemo Public App Repository

Deploy the contents of this archive to the **root** of `naoto74/mydeemo` and enable GitHub Pages.

Expected URL: `https://naoto74.github.io/mydeemo/`

App version: **1.4.0**. Service Worker protocol: **2**.

This archive contains only the app shell and runtime assets. It intentionally excludes song metadata, charts, MP3 files, debug tools, tests and development documentation. Private song data is loaded through the Service Worker from `naoto74/mydeemo_data`.

### v1.4.0 changes

- Slide contacts score Charming when touched within the contact window; missed Slide points score Miss. Slide points do not score Normal.
- Tap / Special Tap judgement effects are anchored at the actual pointer Y position. Slide effects remain anchored to the judgement line.
- Full Combo and All Charming show their matching SVG badge for about one second before the result screen.
- Result screen shows the song, difficulty, accuracy, Charming Hits / total, Combo / total, Full Combo status and NEW RECORD when accuracy exceeds the device-local best. Actions are Retry and Next.

The game uses `/mydeemo/` as its base path and works with GitHub Pages project-site hosting.

### Select a private data repository

- Default URL uses `naoto74/mydeemo_data` on `main` as before. `?mydeemo_data` is an explicit alias for this default.
- Use `?repo=naoto74/mydeemo_sample&branch=main` to choose another repository under `naoto74`. The `repo` value may also be just the repository name or include a trailing `.git`.
- The short form `?mydeemo_sample` is also supported.
- Fine-grained PATs are stored separately in IndexedDB for each repository. Enter a PAT once per repository and browser profile.
- PAT input is normalized by removing characters outside `[a-zA-Z0-9_]` and adding `github_pat_` when missing. Connection is tested before the new token is kept.
- Repository and branch caches are isolated from one another.
