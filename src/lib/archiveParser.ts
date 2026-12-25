import { RealXPost } from '../types';
import { clamp } from './format';

export interface ParsedArchiveResult {
  username?: string;
  displayName?: string;
  followerCount?: number;
  yearsAvailable: number[];
  selectedYear: number;
  totalTweetsInYear: number;
  /** Top 8–10 real original posts spread across every month of selectedYear */
  selectedPosts: RealXPost[];
  /** Top 30 ranked real posts for the "Pick Real" drawer */
  availablePosts: RealXPost[];
  dateRangeLabel: string;
  rawTweetIds: string[];
}

/**
 * Strips X archive JS assignment wrapper: `window.YTD.tweets.part0 = [...]`
 */
function parseYtdJsArray(rawText: string): unknown[] | null {
  const trimmed = rawText.trim();
  const eqIdx = trimmed.indexOf('=');
  const jsonText =
    eqIdx >= 0 && trimmed.slice(0, eqIdx).includes('window.YTD')
      ? trimmed.slice(eqIdx + 1).trim().replace(/;+\s*$/, '')
      : trimmed;

  try {
    const parsed = JSON.parse(jsonText);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function extractAccountFromJs(rawText: string): { username?: string; displayName?: string } | null {
  const arr = parseYtdJsArray(rawText);
  if (!arr || !arr[0] || typeof arr[0] !== 'object') return null;
  const acct = (arr[0] as { account?: { username?: string; accountDisplayName?: string } }).account;
  if (!acct) return null;
  return {
    username: acct.username || undefined,
    displayName: acct.accountDisplayName || undefined,
  };
}

export function extractFollowerCountFromJs(rawText: string): number | null {
  const arr = parseYtdJsArray(rawText);
  return arr ? arr.length : null;
}

interface RawArchiveTweet {
  id_str?: string;
  id?: string;
  full_text?: string;
  created_at?: string;
  favorite_count?: string | number;
  retweet_count?: string | number;
  reply_count?: string | number;
  in_reply_to_status_id_str?: string;
  in_reply_to_user_id_str?: string;
  views?: { count?: string | number } | number;
  entities?: {
    media?: Array<{ media_url_https?: string; type?: string }>;
  };
  extended_entities?: {
    media?: Array<{ media_url_https?: string; type?: string }>;
  };
}

export function parseTweetsArchiveFiles(
  fileTexts: string[],
  targetYear?: number,
  usernameHint = 'creator'
): ParsedArchiveResult | null {
  const seen = new Map<string, RealXPost>();
  const yearCounts = new Map<number, number>();

  for (const raw of fileTexts) {
    const arr = parseYtdJsArray(raw);
    if (!arr) continue;

    for (const entry of arr) {
      if (!entry || typeof entry !== 'object') continue;
      const t = ((entry as { tweet?: RawArchiveTweet }).tweet || entry) as RawArchiveTweet;
      const id = String(t.id_str || t.id || '').trim();
      const rawText = String(t.full_text || '');
      if (!id || !rawText) continue;

      // Skip pure manual retweets ("RT @...")
      if (/^RT\s+@/i.test(rawText.trim())) continue;

      const createdMs = t.created_at ? Date.parse(t.created_at) : NaN;
      if (!Number.isFinite(createdMs) || createdMs <= 0) continue;

      const dateObj = new Date(createdMs);
      const yr = dateObj.getFullYear();
      yearCounts.set(yr, (yearCounts.get(yr) || 0) + 1);

      const isReply = Boolean(t.in_reply_to_status_id_str || rawText.trim().startsWith('@'));
      const mediaArr = t.extended_entities?.media || t.entities?.media || [];
      const firstMedia = mediaArr[0];
      const mediaUrl = firstMedia?.media_url_https;

      const cleanText = rawText.replace(/https?:\/\/t\.co\/\S+/g, '').trim();
      if (!cleanText && !mediaUrl) continue;

      const likes = Number(t.favorite_count || 0) || 0;
      const retweets = Number(t.retweet_count || 0) || 0;
      const rawViews =
        typeof t.views === 'number'
          ? t.views
          : Number(t.views?.count || 0) || 0;

      if (!seen.has(id)) {
        seen.set(id, {
          id,
          url: `https://x.com/${usernameHint}/status/${id}`,
          text: cleanText.slice(0, 220),
          createdAt: dateObj.toISOString(),
          timestamp: createdMs,
          dateLabel: dateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
          monthIndex: dateObj.getMonth(),
          year: yr,
          likes,
          retweets,
          replies: Number(t.reply_count || 0) || 0,
          bookmarks: 0,
          views: rawViews,
          imageUrl: mediaUrl ? `/api/image-proxy?url=${encodeURIComponent(mediaUrl)}` : undefined,
          mediaType:
            firstMedia?.type === 'video' || firstMedia?.type === 'animated_gif'
              ? 'video'
              : firstMedia
              ? 'image'
              : 'none',
          mediaBadge: firstMedia?.type === 'video' ? 'Video' : undefined,
          isReply,
        });
      }
    }
  }

  if (seen.size === 0) return null;

  const yearsAvailable = Array.from(yearCounts.keys()).sort((a, b) => b - a);
  const selectedYear =
    targetYear && yearCounts.has(targetYear)
      ? targetYear
      : yearsAvailable.includes(2026)
      ? 2026
      : yearsAvailable[0];

  const allInYear = Array.from(seen.values())
    .filter((p) => p.year === selectedYear)
    .sort((a, b) => a.timestamp - b.timestamp);

  const originals = allInYear.filter((p) => !p.isReply);
  const pool = originals.length >= 6 ? originals : allInYear;
  if (pool.length === 0) return null;

  // Prefer posts with media + strong real engagement
  const score = (p: RealXPost) =>
    p.views * 0.05 + p.likes * 10 + p.retweets * 24 + (p.mediaType !== 'none' ? 12 : 0);

  const ranked = [...pool].sort((a, b) => score(b) - score(a));

  // Pick up to 8 winners distributed across the FULL year's months!
  const targetCount = Math.min(8, pool.length);
  const selected: RealXPost[] = [];
  const used = new Set<string>();

  const minTs = pool[0].timestamp;
  const maxTs = pool[pool.length - 1].timestamp;
  const spanMs = Math.max(1, maxTs - minTs);

  for (let b = 0; b < targetCount; b++) {
    const bStart = minTs + (spanMs * b) / targetCount;
    const bEnd = b === targetCount - 1 ? maxTs + 1 : minTs + (spanMs * (b + 1)) / targetCount;
    const candidates = pool
      .filter((p) => p.timestamp >= bStart && p.timestamp < bEnd && !used.has(p.id))
      .sort((a, b) => score(b) - score(a));
    if (candidates[0]) {
      selected.push(candidates[0]);
      used.add(candidates[0].id);
    }
  }

  for (const p of ranked) {
    if (selected.length >= targetCount) break;
    if (!used.has(p.id)) {
      selected.push(p);
      used.add(p.id);
    }
  }

  selected.sort((a, b) => a.timestamp - b.timestamp);

  const startD = new Date(minTs);
  const endD = new Date(maxTs);
  const spanDays = Math.max(1, Math.round(spanMs / 86400000));
  const dateRangeLabel = `${startD.toLocaleDateString('en-US', {
    month: 'short',
    day: spanDays < 180 ? 'numeric' : undefined,
  })} – ${endD.toLocaleDateString('en-US', {
    month: 'short',
    day: spanDays < 180 ? 'numeric' : undefined,
    year: 'numeric',
  })}`;

  return {
    yearsAvailable,
    selectedYear,
    totalTweetsInYear: allInYear.length,
    selectedPosts: selected,
    availablePosts: ranked.slice(0, 32),
    dateRangeLabel,
    rawTweetIds: selected.map((p) => p.id),
  };
}

/**
 * Helper to place real archive posts cleanly across a 0..1 curve timeline.
 */
export function computeArchiveProgress(posts: RealXPost[], index: number): number {
  if (posts.length <= 1) return 0.5;
  const minTs = posts[0].timestamp;
  const maxTs = posts[posts.length - 1].timestamp;
  const spanMs = Math.max(1, maxTs - minTs);
  const rawPos = (posts[index].timestamp - minTs) / spanMs;
  const evenPos = index / (posts.length - 1);
  return clamp(0.055 + (rawPos * 0.6 + evenPos * 0.4) * 0.865, 0.055, 0.92);
}
