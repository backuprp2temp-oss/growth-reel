# GrowthReel — X Growth Video Studio

Generate cinematic, 1080p animated X (Twitter) growth videos from any `@username` — complete with glowing follower curve, dynamic camera zoom/pan, floating tilted X post cards, rolling counters, synced Web Audio motion SFX, a Polaroid recap collage finale, and one-click **MP4 (H.264)** / **WebM** export.

## Features

- **Real live X data fetching** (no API key required):
  - Parallel multi-source lookup via FxTwitter v2 (`/2/profile`, `/2/profile/{handle}/media`, `/2/profile/{handle}/articles`, cached `id:{userId}`) and VxTwitter fallback.
  - Deep pagination (`count=100`, up to 18 pages / 45s budget) with live Server-Sent Events (SSE) progress streaming (`0%–100%`).
  - Fetches real display name, avatar, verified badge, live follower count, post text, dates, views, likes, reposts, video durations, `X Article` titles/badges, and proxied HD media.
- **Free full-year X Archive (`tweets.js`) & CSV import**:
  - Parse `tweets.js` (multi-part supported), `account.js`, and `follower.js` locally in the browser for full-year coverage even on hyper-active accounts.
  - Automatically enriches the top 8 winning post IDs with live X views & HD media via `POST /api/enrich-posts`.
  - Optional X Analytics CSV upload for exact daily follower counts & total annual impressions.
- **Studio Editor & Export**:
  - Interactive live preview canvas (`16:9` landscape & `9:16` vertical) with milestone scrubber markers.
  - Edit stats, swap/add real fetched posts, paste any X post URL to autofill, upload custom screenshots/avatars, pick color themes (Emerald, Sky, Gold, Rose), adjust length (`18s`/`25s`/`33s`) and resolution (`1080p`/`720p`).
  - Export **WebM** directly in-browser or universal **H.264 MP4** via local FFmpeg (`/api/transcode-mp4`).

## Getting Started

```bash
npm install
npm run dev
```

- Frontend dev server: `http://localhost:5173`
- Backend API server: `http://localhost:3001`

### Production build & serve

```bash
npm run build
npm start
```

Open `http://localhost:3001`.

> **Note:** FFmpeg is optional; when installed on `PATH`, MP4 exports are automatically transcoded to H.264 (`yuv420p`) with AAC audio.
