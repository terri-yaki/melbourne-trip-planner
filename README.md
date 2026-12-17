# Melbourne Self-Drive Trip Planner (Dec 19–25, 2026)

A shared 7-day Melbourne field-guide itinerary for **Dec 19–25, 2026** (The Marker Apartments, West Melbourne + MEL Airport car rental).

- **Live Planner (GitHub Pages):** https://terri-yaki.github.io/melbourne-trip-planner/
- **Repository:** https://github.com/terri-yaki/melbourne-trip-planner

## Features

- **Interactive Route Maps (Leaflet + OpenStreetMap):** Every day plots Base Camp, numbered stops, and driving route lines, with toggleable lunch/dinner pins, popup quick-add, multi-stop Google Maps driving directions, and a 7-day overview map.
- **Day Sheet & Week Grid** views with smooth view transitions and keyboard day navigation (`[` / `]`).
- **Shareable Trip Links:** Click **Share -> Copy Shareable Link** to encode your edits and checkmarks into a compressed `#trip=` URL for travel companions.
- **Canonical Repo Data (`data/itinerary.json`):** Edit [`data/itinerary.json`](data/itinerary.json) directly on GitHub to update the shared baseline for everyone (bump `"version"` to notify returning visitors).
- **Export / Import / Print:** Copy a Markdown summary, export/import `.json` backups, or print a clean 7-day field sheet.
- **Automatic Light & Dark Mode:** OKLCH warm archival linen light mode and warm charcoal dark mode, with a manual theme toggle in the header.

## Running Locally

Because `app.js` fetches `./data/itinerary.json` when served over HTTP (and falls back to its embedded itinerary when opened via `file://`), you can either open `index.html` directly or run any static server:

```sh
python -m http.server 8080
```
