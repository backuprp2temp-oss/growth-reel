import { AVATAR_CACHE_TTL_MS, CACHE_TTL_MS, FX_BASE } from '../config.js';
import { BoundedTTLCache } from '../utils/cache.js';
import { isAllowedImageUrl } from '../utils/security.js';
import {
  cleanTweetText,
  escapeXml,
  extractArticleCover,
  formatDurationBadge,
} from '../utils/text.js';

const PROFILE_CACHE = new BoundedTTLCache(50, CACHE_TTL_MS);
const HANDLE_ID_CACHE = new BoundedTTLCache(500, CACHE_TTL_MS * 6);
const AVATAR_CACHE = new BoundedTTLCache(60, AVATAR_CACHE_TTL_MS);

export function proxyImg(url) {
  if (!url || !isAllowedImageUrl(url)) return undefined;
  return `/api/image-proxy?url=${encodeURIComponent(url)}`;
}

export async function fetchJson(url, timeoutMs = 8000) {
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

export function normalizeFxStatus(item, targetHandleLower) {
  if (!item || !item.id) return null;
  // Skip pure reposts of other people's posts
  if (item.reposted_by) return null;
  const authorHandle = item.author?.screen_name?.toLowerCase();
  if (authorHandle && targetHandleLower && authorHandle !== targetHandleLower) return null;

  const createdMs = Number.isFinite(item.created_timestamp)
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
    ? cleanTweetText(item.article.title || '')
    : cleanTweetText(item.text || '');

  if (!text && isArticle && item.article?.preview_text) {
    text = cleanTweetText(item.article.preview_text);
  }
  if (!text && !mediaRawUrl) return null;

  const mediaBadge = isArticle
    ? 'X Article'
    : video
    ? formatDurationBadge(video.duration) || 'Video'
    : undefined;

  // Preserve self-threads (author replying to themselves)
  const replyToRaw = item.replying_to;
  const replyToHandle =
    typeof replyToRaw === 'string'
      ? replyToRaw.toLowerCase()
      : replyToRaw?.screen_name
      ? String(replyToRaw.screen_name).toLowerCase()
      : '';
  const isSelfThread = Boolean(replyToHandle && authorHandle && replyToHandle === authorHandle);
  const isReply = Boolean(replyToRaw && !isSelfThread);

  const normalized = {
    id: String(item.id),
    url:
      item.url ||
      `https://x.com/${item.author?.screen_name || targetHandleLower}/status/${item.id}`,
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
    mediaType: isArticle ? 'article' : video ? 'video' : rawPhoto ? 'image' : 'none',
    isReply,
  };

  const proxied = proxyImg(mediaRawUrl);
  if (proxied) normalized.imageUrl = proxied;
  if (mediaBadge) normalized.mediaBadge = mediaBadge;

  return normalized;
}

/**
 * Shared engagement scoring formula aligned with client archiveParser.
 */
export function scorePost(p) {
  return (
    (Number(p.views) || 0) * 0.05 +
    (Number(p.likes) || 0) * 10 +
    (Number(p.retweets) || 0) * 24 +
    (Number(p.bookmarks) || 0) * 14 +
    (p.mediaType && p.mediaType !== 'none' ? 12 : 0)
  );
}

export function generateSvgAvatar(handle) {
  const safeHandle = String(handle || 'X');
  const initials = escapeXml((safeHandle.slice(0, 2) || 'X').toUpperCase());
  let hash = 0;
  for (let i = 0; i < safeHandle.length; i++) {
    hash = (hash * 31 + safeHandle.charCodeAt(i)) >>> 0;
  }
  const hue1 = 155 + (hash % 180);
  const hue2 = (hue1 + 32) % 360;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="hsl(${hue1}, 52%, 24%)"/>
        <stop offset="100%" stop-color="hsl(${hue2}, 62%, 42%)"/>
      </linearGradient>
    </defs>
    <rect width="256" height="256" rx="128" fill="url(#g)"/>
    <text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#f8fafc" font-family="Inter, Arial, sans-serif" font-weight="800" font-size="96">${initials}</text>
  </svg>`;
}

export async function fetchAvatarBuffer(handle) {
  const key = handle.toLowerCase();
  const cached = AVATAR_CACHE.get(key);
  if (cached) return cached;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(
      `https://unavatar.io/x/${encodeURIComponent(handle)}?fallback=false`,
      {
        signal: controller.signal,
        headers: { 'User-Agent': 'GrowthReel/1.0' },
      }
    );
    if (response.ok) {
      const contentType = response.headers.get('content-type') || 'image/jpeg';
      if (contentType.startsWith('image/')) {
        const buffer = Buffer.from(await response.arrayBuffer());
        if (buffer.length > 512 && buffer.length < 3 * 1024 * 1024) {
          const entry = { buffer, contentType };
          AVATAR_CACHE.set(key, entry);
          return entry;
        }
      }
    }
  } catch {
    // Fall back to SVG monogram
  } finally {
    clearTimeout(timer);
  }
  return null;
}

export async function scanAccountProfile(handle, forceRefresh, onProgress) {
  const cacheKey = handle.toLowerCase();
  if (!forceRefresh) {
    const cached = PROFILE_CACHE.get(cacheKey);
    if (cached) {
      onProgress?.({ stage: 'done', percent: 100, message: `Loaded cached data for @${cached.username}` });
      return { status: 200, data: cached };
    }
  }

  onProgress?.({ stage: 'profile', percent: 8, message: `Looking up @${handle} on X…` });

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

  if (
    handleMediaRes?.ok &&
    Array.isArray(handleMediaRes.json?.results) &&
    handleMediaRes.json.results.length > 0
  ) {
    preloadedMediaPage1 = handleMediaRes;
  }
  if (
    handleArticlesRes?.ok &&
    Array.isArray(handleArticlesRes.json?.results) &&
    handleArticlesRes.json.results.length > 0
  ) {
    preloadedArticles = handleArticlesRes;
  }

  if (byIdRes?.ok && byIdRes.json?.user) {
    userObj = byIdRes.json.user;
  } else if (profRes?.ok && profRes.json?.user) {
    userObj = profRes.json.user;
  } else if (preloadedMediaPage1) {
    // Strict author match so reposts/unrelated items never spoof profile info
    const matchPost = preloadedMediaPage1.json.results.find(
      (t) => t?.author?.screen_name?.toLowerCase() === cacheKey && t?.author?.id
    );
    if (matchPost?.author) userObj = matchPost.author;
  } else if (preloadedArticles) {
    const matchPost = preloadedArticles.json.results.find(
      (t) => t?.author?.screen_name?.toLowerCase() === cacheKey && t?.author?.id
    );
    if (matchPost?.author) userObj = matchPost.author;
  }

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
  const MAX_PAGES = process.env.VERCEL ? 12 : 18;
  const TIME_BUDGET_MS = process.env.VERCEL ? 28000 : 45000;

  while (cursor && pagesFetched < MAX_PAGES && Date.now() - startFetchMs < TIME_BUDGET_MS) {
    if (oldestSeenMs <= oneYearAgoMs) break;

    const oldestLabel = Number.isFinite(oldestSeenMs)
      ? new Date(oldestSeenMs).toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        })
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

  const allCollected = Array.from(collectedMap.values()).sort((a, b) => a.timestamp - b.timestamp);
  const originals = allCollected.filter((p) => !p.isReply);
  const pool = originals.length >= 4 ? originals : allCollected;

  const recentPool = pool.filter((p) => p.timestamp >= oneYearAgoMs);
  const activePool = recentPool.length >= 4 ? recentPool : pool;

  const rankedPosts = [...activePool].sort((a, b) => scorePost(b) - scorePost(a));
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
    avatarUrl: avatarHiRes
      ? proxyImg(avatarHiRes) || `/api/avatar/${encodeURIComponent(realHandle)}`
      : `/api/avatar/${encodeURIComponent(realHandle)}`,
    verified: Boolean(u.verification?.verified || u.verified),
    followers: Number.isFinite(u.followers) ? u.followers : 0,
    following: Number.isFinite(u.following) ? u.following : 0,
    totalTweets: Number.isFinite(u.statuses ?? u.tweets) ? Number(u.statuses ?? u.tweets) : 0,
    bio: String(u.description || ''),
    joined: String(u.joined || ''),
    source: selected.length > 0 ? 'live-timeline' : 'live-profile',
    posts: selected,
    availablePosts: rankedPosts.slice(0, 32),
    sampledPostCount: activePool.length,
    totalSampledViews,
    spanDays,
    pagesFetched,
    dateRangeLabel,
    note:
      selected.length > 0
        ? `Live X data for @${realHandle}: scanned ${activePool.length} real original posts (${dateRangeLabel}, ${pagesFetched} pages) with real views, likes, reposts, and media.${ceilingNote} Public X endpoints do not expose daily follower history, so the curve is weighted to these post spikes — import an X Analytics CSV for exact daily counts.`
        : `Fetched live X profile for @${realHandle} (${Number(u.followers || 0).toLocaleString()} followers). No public media posts or articles were returned — paste any X post URL in the Posts tab or import your X Archive (tweets.js).`,
  };

  PROFILE_CACHE.set(cacheKey, payload);
  return { status: 200, data: payload };
}

export async function enrichPostsByIds(ids) {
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
    if (item && item.id) enriched[item.id] = item;
  }
  return enriched;
}

export async function lookupTweetByUrl(rawUrl) {
  const match = String(rawUrl || '')
    .trim()
    .match(/(?:x|twitter)\.com\/([a-zA-Z0-9_]+)\/status\/(\d+)/i);
  if (!match) return { error: 'invalid' };
  const [, handle, statusId] = match;

  const fx = await fetchJson(`${FX_BASE}/status/${statusId}`, 8000);
  const rawStatus = fx.json?.status || fx.json?.tweet;
  if (fx.ok && rawStatus) {
    const normalized = normalizeFxStatus(rawStatus, '');
    if (normalized) {
      return {
        data: {
          ...normalized,
          authorName: rawStatus.author?.name || handle,
          authorHandle: rawStatus.author?.screen_name || handle,
        },
      };
    }
  }

  const fxLegacy = await fetchJson(`https://api.fxtwitter.com/${handle}/status/${statusId}`, 7000);
  if (fxLegacy.ok && fxLegacy.json?.tweet) {
    const t = fxLegacy.json.tweet;
    const photo = t.media?.photos?.[0]?.url || t.media?.videos?.[0]?.thumbnail_url;
    const dateObj = t.created_at ? new Date(t.created_at) : null;
    const data = {
      id: String(t.id || statusId),
      url: t.url || rawUrl,
      text: cleanTweetText(t.text || '').slice(0, 240),
      dateLabel:
        dateObj && !Number.isNaN(dateObj.getTime())
          ? dateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
          : 'Post',
      monthIndex: dateObj && !Number.isNaN(dateObj.getTime()) ? dateObj.getMonth() : 6,
      views: Number(t.views || 0),
      likes: Number(t.likes || 0),
      retweets: Number(t.retweets ?? t.reposts ?? 0),
      replies: Number(t.replies || 0),
      bookmarks: Number(t.bookmarks || 0),
      authorName: t.author?.name || handle,
      authorHandle: t.author?.screen_name || handle,
    };
    const proxied = proxyImg(photo);
    if (proxied) data.imageUrl = proxied;
    if (t.media?.videos?.[0]) {
      data.mediaBadge = formatDurationBadge(t.media.videos[0].duration) || 'Video';
    }
    return { data };
  }

  return { error: 'upstream' };
}
