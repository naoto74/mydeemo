# MyDeemo Public App Repository

Deploy the contents of this archive to the **root** of `naoto74/mydeemo`.
Enable GitHub Pages for the repository. The expected URL is:

`https://naoto74.github.io/mydeemo/`

This archive intentionally excludes all song metadata, charts, MP3 files, debug tools, tests and documentation. The app expects private data from `naoto74/mydeemo_data` through its Service Worker.

App version: 1.2.0. Service Worker protocol: 1.

The play canvas uses a 950-unit logical width with a dynamically calculated height based on the live landscape viewport. It supports 20:9 and 19.5:9-class displays without enforcing a fixed 950:427 aspect ratio.
