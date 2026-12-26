# GrowthReel — X Growth Video Studio

Turn any X account's growth trajectory, top posts, X Data Archive (`tweets.js`), or X Analytics CSV into a crisp 1080p/720p (30fps or 60fps) animated motion video with synced sound effects and a Polaroid recap finale.

## Features

- **Live X Lookup (SSE streaming):** Resilient parallel lookup via FxTwitter v2 + VxTwitter with cancelable progress streaming.
- **Private Local X Archive & CSV Import:** Parse `tweets.js` / `tweets-part*.js`, `account.js`, `follower.js`, and X Analytics CSV entirely in the browser with year picker and self-thread preservation.
- **Offline Sample Reel:** Preview and customize the entire studio immediately without network access.
- **7 Distinct Themes & 3 Card Styles:** Emerald, Electric Sky, Solar Gold, Crimson, Violet Dusk, Midnight Monochrome, and Paper Light — paired with Light X, Dark X, or Glass cards and Dots / Grid / Clean / Grain textures.
- **Multi-Aspect Export:** `16:9`, `9:16` (with preview-only Reels/TikTok safe-zone guide), `1:1`, and `4:5`.
- **Deterministic FFmpeg Export:** Streams exact canvas frames + `OfflineAudioContext` rendered PCM WAV audio into local FFmpeg for zero dropped frames (even when the tab is backgrounded), H.264 `yuv420p` MP4 with `+faststart`, and instant PNG Cover downloads.
- **Studio UX:** Neutral dark charcoal editor chrome, interactive milestone timeline, collapsible drag-sortable post accordions, keyboard shortcuts (`Space`, `←/→`, `R`, `M`, `Ctrl+Z` / `Ctrl+Shift+Z`), Undo/Redo, `IndexedDB` autosave, and `.growthreel.json` save/load.

## Quickstart

```bash
npm install
npm run dev
```

Open `http://localhost:5173` (API runs on `http://127.0.0.1:3001`).

### Optional Environment Variables

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3001` | Backend HTTP port |
| `HOST` | `127.0.0.1` | Bind address (set `0.0.0.0` only behind a reverse proxy/container) |
| `ALLOWED_ORIGINS` | localhost `5173` & `3001` | Comma-separated CORS origin allowlist |

### FFmpeg

Install `ffmpeg` on `PATH` to enable deterministic H.264 MP4 / VP9 WebM rendering. If FFmpeg is absent, export automatically falls back to browser `MediaRecorder` WebM.

## Architecture

- `server/` — Modular Express 5 API (`config.js`, `utils/{cache,security,text}.js`, `services/{xClient,ffmpeg}.js`, `routes/{health,media,profile,posts,export}.js`).
- `shared/handle.mjs` — Shared username and filename sanitization used by both Node and Vite.
- `src/lib/video/` — Split rendering engine (`dimensions`, `timeline`, `imageCache`, `canvasUtils`, `drawBackground`, `drawCurve`, `drawHud`, `drawFallbackArt`, `drawPostCard`, `drawCollage`, `renderer`).
- `src/components/editor/` — Modular inspector drawer (`PostsTab`, `MilestoneCard`, `PostPicker`, `ProfileTab`, `StyleTab`, `DataTab`).

## Scripts

```bash
npm run dev         # Start server + Vite dev client
npm run build       # Build frontend to dist/
npm run typecheck   # TypeScript check (tsc --noEmit)
npm run test        # Run Vitest unit tests
npm start           # Serve production dist/ + API
```
