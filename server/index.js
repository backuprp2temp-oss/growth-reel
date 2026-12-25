import express from 'express';
import cors from 'cors';
import multer from 'multer';
import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.resolve(__dirname, '../dist');

const app = express();
const PORT = Number(process.env.PORT) || 3001;

app.use(cors());
app.use(express.json({ limit: '10mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 120 * 1024 * 1024 },
});

const PROFILE_CACHE = new Map();
const HANDLE_ID_CACHE = new Map();
const AVATAR_CACHE = new Map();
const CACHE_TTL_MS = 1000 * 60 * 5;
const FX_BASE = 'https://api.fxtwitter.com/2';

let ffmpegAvailable = null;

function checkFfmpeg() {
  return new Promise((resolve) => {
    if (ffmpegAvailable !== null) return resolve(ffmpegAvailable);
    execFile('ffmpeg', ['-version'], { timeout: 4000 }, (err) => {
      ffmpegAvailable = !err;
      resolve(ffmpegAvailable);
    });
  });
}

function cleanHandle(raw = '') {
  return String(raw)
    .trim()
    .replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i, '')
    .replace(/^@+/, '')
    .split(/[/?#]/)[0]
    .replace(/[^a-zA-Z0-9_]/g, '')
    .slice(0, 15);
}

function isSafeImageUrl(raw) {
  try {
    const u = new URL(raw);
    if (!['http:', 'https:'].includes(u.protocol)) return false;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      host.endsWith('.local')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function fetchJson(url, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'GrowthReel/1.0 (X Growth Video Studio)',
        Accept: 'application/json',
      },
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { status: res.status, ok: res.ok, json };
  } catch (err) {
    return { status: 0, ok: false, json: null, error: err?.message || 'Network error' };
  } finally {
    clearTimeout(timer);
  }
}

function formatDurationBadge(seconds) {
  const s = Math.round(Number(seconds) || 0);
  if (s <= 0) return undefined;
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

function extractArticleCover(article) {
  if (!article) return undefined;
  const direct =
    article.cover_media?.media_info?.original_img_url ||
    article.cover_media?.url ||
    article.cover_media?.media_url_https;
  if (typeof direct === 'string' && direct.startsWith('http')) return direct;

  if (Array.isArray(article.media_entities)) {
    for (const ent of article.media_entities) {
      const candidate =
        ent?.media_info?.original_img_url ||
        ent?.url ||
        ent?.media_url_https;
      if (typeof candidate === 'string' && candidate.startsWith('http')) return candidate;
    }
  }
  return undefined;
}

function proxyImg(url) {
  if (!url || !isSafeImageUrl(url)) return undefined;
  return `/api/image-proxy?url=${encodeURIComponent(url)}`;
}

function normalizeFxStatus(item, targetHandleLower) {
  if (!item || !item.id) return null;
  // Skip pure reposts of other people's posts
  if (item.reposted_by) return null;
  const authorHandle = item.author?.screen_name?.toLowerCase();
  if (authorHandle && targetHandleLower && authorHandle !== targetHandleLower) return null;

  const createdMs =
    Number.isFinite(item.created_timestamp)
      ? item.created_timestamp * 1000
      : item.created_at
      ? Date.parse(item.created_at)
      : NaN;
  if (!Number.isFinite(createdMs) || createdMs <= 0) return null;

  const dateObj = new Date(createdMs);
  const dateLabel = dateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const isArticle = Boolean(item.article && item.article.title);
  const rawPhoto = item.media?.photos?.[0]?.url;
  const video = item.media?.videos?.[0];
  const rawVideoThumb = video?.thumbnail_url;
  const rawArticleCover = isArticle ? extractArticleCover(item.article) : undefined;
  const mediaRawUrl = rawPhoto || rawVideoThumb || rawArticleCover;

  let text = isArticle
    ? String(item.article.title || '').trim()
    : String(item.text || '')
        .replace(/https?:\/\/t\.co\/\S+/g, '')
        .replace(/https?:\/\/x\.com\/i\/article\/\S+/g, '')
        .trim();

  if (!text && isArticle && item.article?.preview_text) {
    text = String(item.article.preview_text).trim();
  }
  if (!text && !mediaRawUrl) return null;

  const mediaBadge = isArticle
    ? 'X Article'
    : video
    ? formatDurationBadge(video.duration) || 'Video'
    : undefined;

  return {
    id: String(item.id),
    url: item.url || `https://x.com/${item.author?.screen_name || targetHandleLower}/status/${item.id}`,
    text: text.slice(0, 220),
    createdAt: dateObj.toISOString(),
    timestamp: createdMs,
    dateLabel,
    monthIndex: dateObj.getMonth(),
    year: dateObj.getFullYear(),
    likes: Number(item.likes || 0),
    retweets: Number(item.reposts ?? item.retweets ?? 0),
    replies: Number(item.replies || 0),
    bookmarks: Number(item.bookmarks || 0),
    views: Number(item.views || 0),
    imageUrl: proxyImg(mediaRawUrl),
    mediaType: isArticle ? 'article' : video ? 'video' : rawPhoto ? 'image' : 'none',
    mediaBadge,
    isReply: Boolean(item.replying_to),
  };
}

function generateSvgAvatar(handle) {
  const initials = (handle.slice(0, 2) || 'X').toUpperCase();
  let hash = 0;
  for (let i = 0; i < handle.length; i++) {
    hash = (hash * 31 + handle.charCodeAt(i)) >>> 0;
  }
  const hue1 = 135 + (hash % 45);
  const hue2 = (hue1 + 28) % 360;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="hsl(${hue1}, 62%, 22%)"/>
        <stop offset="100%" stop-color="hsl(${hue2}, 75%, 44%)"/>
      </linearGradient>
    </defs>
    <rect width="256" height="256" rx="128" fill="url(#g)"/>
    <text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#ecfdf5" font-family="Inter, Arial, sans-serif" font-weight="800" font-size="96">${initials}</text>
  </svg>`;
}

app.get('/api/health', async (_req, res) => {
  res.json({
    ok: true,
    ffmpeg: await checkFfmpeg(),
  });
});

app.get('/api/avatar/:username', async (req, res) => {
  const handle = cleanHandle(req.params.username);
  if (!handle) {
    res.setHeader('Content-Type', 'image/svg+xml');
    return res.send(generateSvgAvatar('X'));
  }

  const cached = AVATAR_CACHE.get(handle.toLowerCase());
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    res.setHeader('Content-Type', cached.contentType);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, max-age=600');
    return res.send(cached.buffer);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(`https://unavatar.io/x/${encodeURIComponent(handle)}?fallback=false`, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0' },
    });
    if (response.ok) {
      const contentType = response.headers.get('content-type') || 'image/jpeg';
      if (contentType.startsWith('image/')) {
        const buffer = Buffer.from(await response.arrayBuffer());
        if (buffer.length > 512 && buffer.length < 5 * 1024 * 1024) {
          AVATAR_CACHE.set(handle.toLowerCase(), { buffer, contentType, at: Date.now() });
          res.setHeader('Content-Type', contentType);
          res.setHeader('Access-Control-Allow-Origin', '*');
          res.setHeader('Cache-Control', 'public, max-age=600');
          return res.send(buffer);
        }
      }
    }
  } catch {
    // Fall back to clean SVG monogram
  } finally {
    clearTimeout(timer);
  }

  res.setHeader('Content-Type', 'image/svg+xml');
  res.setHeader('Access-Control-Allow-Origin', '*');
  return res.send(generateSvgAvatar(handle));
});

app.get('/api/image-proxy', async (req, res) => {
  const rawUrl = String(req.query.url || '');
  if (!isSafeImageUrl(rawUrl)) {
    return res.status(400).json({ error: 'Invalid image URL' });
  }

  // Try requested URL, then fall back to ?name=large if ?name=orig times out or fails
  const candidates = [rawUrl];
  if (rawUrl.includes('pbs.twimg.com') && rawUrl.includes('name=orig')) {
    candidates.push(rawUrl.replace('name=orig', 'name=large'));
  }

  for (const target of candidates) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const upstream = await fetch(target, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          Referer: 'https://x.com/',
        },
      });
      if (!upstream.ok) continue;
      const contentType = upstream.headers.get('content-type') || 'image/jpeg';
      if (!contentType.startsWith('image/')) {
        return res.status(415).json({ error: 'Target is not an image' });
      }
      const buffer = Buffer.from(await upstream.arrayBuffer());
      if (buffer.length > 10 * 1024 * 1024) continue;
      res.setHeader('Content-Type', contentType);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'public, max-age=1800');
      return res.send(buffer);
    } catch {
      // Try next candidate
    } finally {
      clearTimeout(timer);
    }
  }

  return res.status(502).json({ error: 'Could not proxy image' });
});

async function scanAccountProfile(handle, forceRefresh, onProgress) {
  const cacheKey = handle.toLowerCase();
  const cached = PROFILE_CACHE.get(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.at < CACHE_TTL_MS) {
    onProgress?.({ stage: 'done', message: `Loaded cached live data for @${cached.data.username}` });
    return { status: 200, data: cached.data };
  }

  onProgress?.({ stage: 'profile', percent: 8, message: `Looking up @${handle} on X…` });

  // Step 1: Fire resilient parallel lookup — FxTwitter /profile, /media (contains full author object!),
  // /articles, cached ID, and VxTwitter. Even when /profile falsely 404s or times out (e.g. @Earth_1729, @rauchg),
  // /media returns HTTP 200 with the full real user profile AND first 100 real posts immediately!
  const knownId = HANDLE_ID_CACHE.get(cacheKey) || null;
  let userObj = null;
  let preloadedMediaPage1 = null;
  let preloadedArticles = null;

  const [byIdRes, profRes, handleMediaRes, handleArticlesRes, vxRes] = await Promise.all([
    knownId ? fetchJson(`${FX_BASE}/profile/id:${knownId}`, 9000) : Promise.resolve(null),
    fetchJson(`${FX_BASE}/profile/${encodeURIComponent(handle)}`, 8500),
    fetchJson(`${FX_BASE}/profile/${encodeURIComponent(handle)}/media?count=100`, 10500),
    fetchJson(`${FX_BASE}/profile/${encodeURIComponent(handle)}/articles?count=100`, 8000),
    fetchJson(`https://api.vxtwitter.com/${encodeURIComponent(handle)}`, 7500),
  ]);

  // Keep handle media/articles pages if they succeeded (avoids wasting an extra round trip!)
  if (handleMediaRes?.ok && Array.isArray(handleMediaRes.json?.results) && handleMediaRes.json.results.length > 0) {
    preloadedMediaPage1 = handleMediaRes;
  }
  if (handleArticlesRes?.ok && Array.isArray(handleArticlesRes.json?.results) && handleArticlesRes.json.results.length > 0) {
    preloadedArticles = handleArticlesRes;
  }

  // Extract authoritative user object in priority order:
  if (byIdRes?.ok && byIdRes.json?.user) {
    userObj = byIdRes.json.user;
  } else if (profRes?.ok && profRes.json?.user) {
    userObj = profRes.json.user;
  } else if (preloadedMediaPage1) {
    const matchPost =
      preloadedMediaPage1.json.results.find(
        (t) => t?.author?.screen_name?.toLowerCase() === cacheKey
      ) || preloadedMediaPage1.json.results[0];
    if (matchPost?.author?.id) {
      userObj = matchPost.author;
    }
  } else if (preloadedArticles) {
    const matchPost =
      preloadedArticles.json.results.find(
        (t) => t?.author?.screen_name?.toLowerCase() === cacheKey
      ) || preloadedArticles.json.results[0];
    if (matchPost?.author?.id) {
      userObj = matchPost.author;
    }
  }

  // VxTwitter fallback (gives real numeric ID when all FxTwitter handle endpoints fail)
  if (!userObj && vxRes?.ok && vxRes.json && (vxRes.json.id || vxRes.json.screen_name)) {
    const vx = vxRes.json;
    const vxId = vx.id ? String(vx.id) : null;
    if (vxId) {
      HANDLE_ID_CACHE.set(cacheKey, vxId);
      const idFetch = await fetchJson(`${FX_BASE}/profile/id:${vxId}`, 9000);
      if (idFetch.ok && idFetch.json?.user) {
        userObj = idFetch.json.user;
      }
    }
    if (!userObj) {
      userObj = {
        id: vxId || '',
        screen_name: vx.screen_name || handle,
        name: vx.name || handle,
        followers: Number(vx.followers_count || 0),
        following: Number(vx.following_count || 0),
        statuses: Number(vx.tweet_count || vx.statuses_count || 0),
        description: String(vx.description || ''),
        avatar_url: vx.profile_image_url || vx.profile_image_url_https || '',
        joined: String(vx.created_at || ''),
        verified: Boolean(vx.verified),
      };
    }
  }

  if (!userObj) {
    return {
      status: 404,
      error: `X account @${handle} could not be found (it may be misspelled, renamed, suspended, or private).`,
    };
  }

  const u = userObj;
  const userId = String(u.id || '').trim();
  if (userId) {
    HANDLE_ID_CACHE.set(cacheKey, userId);
    if (u.screen_name) HANDLE_ID_CACHE.set(String(u.screen_name).toLowerCase(), userId);
  }
  const realHandle = String(u.screen_name || handle);
  const realHandleLower = realHandle.toLowerCase();
  const idTarget = userId ? `id:${userId}` : encodeURIComponent(realHandle);

  // Step 2: Deep full-year scan using count=100 & numeric user ID
  const startFetchMs = Date.now();
  const collectedMap = new Map();
  let oldestSeenMs = Infinity;

  const ingestResults = (results) => {
    if (!Array.isArray(results)) return;
    for (const raw of results) {
      const normalized = normalizeFxStatus(raw, realHandleLower);
      if (normalized && !collectedMap.has(normalized.id)) {
        collectedMap.set(normalized.id, normalized);
        if (normalized.timestamp < oldestSeenMs) {
          oldestSeenMs = normalized.timestamp;
        }
      }
    }
  };

  onProgress?.({
    stage: 'posts',
    percent: 16,
    message: `Scanning full year of posts for @${realHandle}…`,
    postsFound: 0,
    page: 1,
  });

  // Reuse already-fetched handle media/articles pages when available; otherwise fetch by numeric id:{userId}!
  const [mediaPage1, articlesRes, statusesRes] = await Promise.all([
    preloadedMediaPage1
      ? Promise.resolve(preloadedMediaPage1)
      : fetchJson(`${FX_BASE}/profile/${idTarget}/media?count=100`, 12000),
    preloadedArticles
      ? Promise.resolve(preloadedArticles)
      : fetchJson(`${FX_BASE}/profile/${idTarget}/articles?count=100`, 10000),
    fetchJson(`${FX_BASE}/profile/${idTarget}/statuses?count=100`, 5000),
  ]);

  if (mediaPage1.ok && mediaPage1.json?.results) ingestResults(mediaPage1.json.results);
  if (articlesRes.ok && articlesRes.json?.results) ingestResults(articlesRes.json.results);
  if (statusesRes.ok && statusesRes.json?.results) ingestResults(statusesRes.json.results);

  const oneYearAgoMs = Date.now() - 365 * 24 * 60 * 60 * 1000;
  let cursor = mediaPage1.json?.cursor?.bottom || null;
  let pagesFetched = 1;
  let hitUpstreamCeiling = false;
  const MAX_PAGES = 18;
  const TIME_BUDGET_MS = 45000;

  while (
    cursor &&
    pagesFetched < MAX_PAGES &&
    Date.now() - startFetchMs < TIME_BUDGET_MS
  ) {
    if (oldestSeenMs <= oneYearAgoMs) break;

    const oldestLabel = Number.isFinite(oldestSeenMs)
      ? new Date(oldestSeenMs).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
      : '';
    const daysCovered = Number.isFinite(oldestSeenMs)
      ? Math.max(0, (Date.now() - oldestSeenMs) / (1000 * 60 * 60 * 24))
      : 0;
    const byDate = Math.min(1, daysCovered / 365);
    const byPage = pagesFetched / MAX_PAGES;
    const pct = Math.min(92, Math.max(18, Math.round(18 + Math.max(byDate, byPage) * 74)));

    onProgress?.({
      stage: 'posts',
      percent: pct,
      message: `Scanning @${realHandle}… page ${pagesFetched + 1} · ${collectedMap.size} posts found${oldestLabel ? ` (back to ${oldestLabel})` : ''}`,
      postsFound: collectedMap.size,
      page: pagesFetched + 1,
    });

    let nextRes = await fetchJson(
      `${FX_BASE}/profile/${idTarget}/media?count=100&cursor=${encodeURIComponent(cursor)}`,
      9500
    );
    if (!nextRes.ok && nextRes.status !== 404) {
      await new Promise((r) => setTimeout(r, 350));
      nextRes = await fetchJson(
        `${FX_BASE}/profile/${idTarget}/media?count=100&cursor=${encodeURIComponent(cursor)}`,
        9500
      );
    }

    pagesFetched += 1;
    const items = nextRes.ok && Array.isArray(nextRes.json?.results) ? nextRes.json.results : [];
    if (items.length === 0) {
      hitUpstreamCeiling = true;
      break;
    }

    const prevSize = collectedMap.size;
    ingestResults(items);
    const nextCursor = nextRes.json?.cursor?.bottom || null;
    if (!nextCursor || nextCursor === cursor || collectedMap.size === prevSize) {
      hitUpstreamCeiling = true;
      break;
    }
    cursor = nextCursor;
  }

  onProgress?.({
    stage: 'finalizing',
    percent: 96,
    message: `Picking top viral moments from ${collectedMap.size} real posts…`,
    postsFound: collectedMap.size,
  });

  // Step 3: Filter & rank genuine original posts from this user
  const allCollected = Array.from(collectedMap.values()).sort((a, b) => a.timestamp - b.timestamp);
  const originals = allCollected.filter((p) => !p.isReply);
  const pool = originals.length >= 4 ? originals : allCollected;

  // Prefer posts from the most recent full year (365 days)
  const recentPool = pool.filter((p) => p.timestamp >= oneYearAgoMs);
  const activePool = recentPool.length >= 4 ? recentPool : pool;

  const scorePost = (p) => p.views + p.likes * 65 + p.retweets * 140 + p.bookmarks * 90;
  const rankedPosts = [...activePool].sort((a, b) => scorePost(b) - scorePost(a));

  // Select up to 8 diverse high-performing real posts spanning the captured timeframe
  const targetCount = Math.min(8, rankedPosts.length);
  const selected = [];
  if (activePool.length > 0) {
    const minTs = activePool[0].timestamp;
    const maxTs = activePool[activePool.length - 1].timestamp;
    const spanMs = Math.max(1, maxTs - minTs);
    const bucketCount = Math.min(targetCount, 8);
    const usedIds = new Set();

    for (let b = 0; b < bucketCount; b++) {
      const bStart = minTs + (spanMs * b) / bucketCount;
      const bEnd = b === bucketCount - 1 ? maxTs + 1 : minTs + (spanMs * (b + 1)) / bucketCount;
      const inBucket = activePool
        .filter((p) => p.timestamp >= bStart && p.timestamp < bEnd && !usedIds.has(p.id))
        .sort((a, b) => scorePost(b) - scorePost(a));
      if (inBucket[0]) {
        selected.push(inBucket[0]);
        usedIds.add(inBucket[0].id);
      }
    }

    for (const p of rankedPosts) {
      if (selected.length >= targetCount) break;
      if (!usedIds.has(p.id)) {
        selected.push(p);
        usedIds.add(p.id);
      }
    }

    selected.sort((a, b) => a.timestamp - b.timestamp);
  }

  const totalSampledViews = activePool.reduce((acc, p) => acc + Math.max(0, p.views), 0);
  const minTs = activePool.length > 0 ? activePool[0].timestamp : Date.now();
  const maxTs = activePool.length > 0 ? activePool[activePool.length - 1].timestamp : Date.now();
  const spanDays = Math.max(1, Math.round((maxTs - minTs) / (1000 * 60 * 60 * 24)));

  const startDateObj = new Date(minTs);
  const endDateObj = new Date(maxTs);
  const dateRangeLabel =
    activePool.length >= 2
      ? `${startDateObj.toLocaleDateString('en-US', { month: 'short', day: spanDays < 180 ? 'numeric' : undefined })} – ${endDateObj.toLocaleDateString('en-US', { month: 'short', day: spanDays < 180 ? 'numeric' : undefined, year: 'numeric' })}`
      : 'Recent';

  const avatarHiRes = u.avatar_url
    ? String(u.avatar_url).replace('_normal.', '_400x400.')
    : null;

  const ceilingNote =
    hitUpstreamCeiling && spanDays < 320 && activePool.length >= 250
      ? ` (X's public media feed stops at ~${activePool.length} recent posts for very active accounts.)`
      : '';

  const payload = {
    username: realHandle,
    userId,
    displayName: String(u.name || realHandle),
    avatarUrl: avatarHiRes ? proxyImg(avatarHiRes) || `/api/avatar/${encodeURIComponent(realHandle)}` : `/api/avatar/${encodeURIComponent(realHandle)}`,
    verified: Boolean(u.verification?.verified || u.verified),
    followers: Number.isFinite(u.followers) ? u.followers : 0,
    following: Number.isFinite(u.following) ? u.following : 0,
    totalTweets: Number.isFinite(u.statuses ?? u.tweets) ? Number(u.statuses ?? u.tweets) : 0,
    bio: String(u.description || ''),
    joined: String(u.joined || ''),
    source: selected.length > 0 ? 'live-timeline' : 'live-profile',
    posts: selected,
    availablePosts: rankedPosts.slice(0, 30),
    sampledPostCount: activePool.length,
    totalSampledViews,
    spanDays,
    pagesFetched,
    dateRangeLabel,
    note:
      selected.length > 0
        ? `Live X data for @${realHandle}: scanned ${activePool.length} real original posts (${dateRangeLabel}, ${pagesFetched} pages) with real views, likes, reposts, and media.${ceilingNote} X doesn't expose historical daily follower counts publicly, so the follower curve trajectory is weighted to these real post spikes — upload your X Analytics CSV for exact daily history.`
        : `Fetched live X profile for @${realHandle} (${Number(u.followers || 0).toLocaleString()} followers). No public media posts or articles were returned — paste any X post URL in the Posts tab or upload your X Analytics CSV.`,
  };

  PROFILE_CACHE.set(cacheKey, { data: payload, at: Date.now() });
  return { status: 200, data: payload };
}

app.get('/api/profile/:username', async (req, res) => {
  const handle = cleanHandle(req.params.username);
  if (!handle) {
    return res.status(400).json({ error: 'Please enter a valid X username.' });
  }
  const result = await scanAccountProfile(handle, req.query.refresh === '1');
  if (result.status !== 200) {
    return res.status(result.status).json({ error: result.error });
  }
  return res.json(result.data);
});

app.get('/api/profile/:username/stream', async (req, res) => {
  const handle = cleanHandle(req.params.username);
  if (!handle) {
    return res.status(400).json({ error: 'Please enter a valid X username.' });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let closed = false;
  req.on('close', () => {
    closed = true;
  });

  const sendEvent = (event, data) => {
    if (closed) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const result = await scanAccountProfile(handle, req.query.refresh === '1', (progress) => {
      sendEvent('progress', progress);
    });
    if (result.status !== 200) {
      sendEvent('error', { status: result.status, error: result.error });
    } else {
      sendEvent('result', result.data);
    }
  } catch (err) {
    sendEvent('error', { status: 500, error: err?.message || 'Unexpected error scanning profile.' });
  } finally {
    if (!closed) res.end();
  }
});

app.post('/api/enrich-posts', async (req, res) => {
  const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
  const ids = Array.from(
    new Set(
      rawIds
        .map((id) => String(id).replace(/\D/g, ''))
        .filter((id) => id.length >= 5 && id.length <= 25)
    )
  ).slice(0, 12);

  if (ids.length === 0) {
    return res.status(400).json({ error: 'Provide up to 12 valid tweet IDs.' });
  }

  // Enrich all selected archive winners in parallel via FxTwitter /2/status/{id}
  const results = await Promise.all(
    ids.map(async (id) => {
      const fx = await fetchJson(`${FX_BASE}/status/${id}`, 8000);
      const rawStatus = fx.json?.status || fx.json?.tweet;
      if (!fx.ok || !rawStatus) return null;
      return normalizeFxStatus(rawStatus, '');
    })
  );

  const enriched = {};
  for (const item of results) {
    if (item && item.id) {
      enriched[item.id] = item;
    }
  }

  return res.json({ enriched, count: Object.keys(enriched).length });
});

app.get('/api/tweet', async (req, res) => {
  const rawUrl = String(req.query.url || '').trim();
  const match = rawUrl.match(/(?:x|twitter)\.com\/([a-zA-Z0-9_]+)\/status\/(\d+)/i);
  if (!match) {
    return res.status(400).json({ error: 'Paste a valid X post URL like https://x.com/user/status/123456' });
  }
  const [, handle, statusId] = match;

  // Strategy 1: FxTwitter v2 status endpoint
  const fx = await fetchJson(`${FX_BASE}/status/${statusId}`, 8000);
  const rawStatus = fx.json?.status || fx.json?.tweet;
  if (fx.ok && rawStatus) {
    const normalized = normalizeFxStatus(rawStatus, '');
    if (normalized) {
      return res.json({
        ...normalized,
        authorName: rawStatus.author?.name || handle,
        authorHandle: rawStatus.author?.screen_name || handle,
      });
    }
  }

  // Strategy 2: Legacy FxTwitter v1
  const fxLegacy = await fetchJson(`https://api.fxtwitter.com/${handle}/status/${statusId}`, 7000);
  if (fxLegacy.ok && fxLegacy.json?.tweet) {
    const t = fxLegacy.json.tweet;
    const photo = t.media?.photos?.[0]?.url || t.media?.videos?.[0]?.thumbnail_url;
    const dateObj = t.created_at ? new Date(t.created_at) : null;
    return res.json({
      id: String(t.id || statusId),
      url: t.url || rawUrl,
      text: String(t.text || '').slice(0, 240),
      dateLabel:
        dateObj && !Number.isNaN(dateObj.getTime())
          ? dateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
          : 'Post',
      monthIndex: dateObj && !Number.isNaN(dateObj.getTime()) ? dateObj.getMonth() : 6,
      views: Number(t.views || 0),
      likes: Number(t.likes || 0),
      retweets: Number(t.retweets ?? t.reposts ?? 0),
      imageUrl: proxyImg(photo),
      mediaBadge: t.media?.videos?.[0] ? formatDurationBadge(t.media.videos[0].duration) || 'Video' : undefined,
      authorName: t.author?.name || handle,
      authorHandle: t.author?.screen_name || handle,
    });
  }

  return res.status(502).json({ error: 'Could not reach that X post right now. Please double-check the URL.' });
});

app.post('/api/transcode-mp4', upload.single('video'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Missing video upload.' });
  }
  const hasFfmpeg = await checkFfmpeg();
  if (!hasFfmpeg) {
    return res.status(501).json({ error: 'FFmpeg is not installed on the server.' });
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'growthreel-'));
  const inPath = path.join(tmpDir, 'input.webm');
  const outPath = path.join(tmpDir, 'output.mp4');

  try {
    await fs.writeFile(inPath, req.file.buffer);
    await new Promise((resolve, reject) => {
      execFile(
        'ffmpeg',
        [
          '-y',
          '-i',
          inPath,
          '-c:v',
          'libx264',
          '-preset',
          'fast',
          '-crf',
          '20',
          '-pix_fmt',
          'yuv420p',
          '-movflags',
          '+faststart',
          '-c:a',
          'aac',
          '-b:a',
          '160k',
          outPath,
        ],
        { timeout: 120000 },
        (err, _stdout, stderr) => {
          if (err) return reject(new Error(stderr || err.message));
          resolve(undefined);
        }
      );
    });

    const mp4 = await fs.readFile(outPath);
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Content-Disposition', 'attachment; filename="x-growth-video.mp4"');
    return res.send(mp4);
  } catch (err) {
    console.error('MP4 transcode failed:', err);
    return res.status(500).json({ error: 'MP4 transcode failed.' });
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
});

// Serve built frontend in production
app.use(express.static(distDir));
app.get('/{*splat}', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(distDir, 'index.html'), (err) => {
    if (err) res.status(404).send('Run npm run build first or use npm run dev');
  });
});

app.listen(PORT, () => {
  console.log(`GrowthReel server listening on http://localhost:${PORT}`);
});
