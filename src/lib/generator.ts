import { MilestoneArtType, MilestonePost, RealXPost, VideoProjectData } from '../types';
import { clamp } from './format';

export const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export function createSeededRng(seedStr: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6d2b79f5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildGrowthSeries(milestones: MilestonePost[], seedKey: string, points = 160): number[] {
  const rng = createSeededRng(seedKey);
  const sorted = [...milestones].sort((a, b) => a.progress - b.progress);
  const raw: number[] = [0];

  for (let i = 1; i < points; i++) {
    const p = i / (points - 1);
    const prevP = (i - 1) / (points - 1);
    let delta = 0.0024 + rng() * 0.004;
    delta *= 0.8 + p * 0.48;

    for (const m of sorted) {
      const dist = p - m.progress;
      if (dist >= 0 && dist < 0.065) {
        const pulse = Math.exp(-dist * 46) * (m.followerJumpWeight || 1.0);
        delta += pulse * 0.044;
      }
      if (prevP < m.progress && p >= m.progress) {
        delta += 0.008 * (m.followerJumpWeight || 1.0);
      }
    }

    if (rng() > 0.86) delta += rng() * 0.0055;
    if (rng() < 0.14) delta *= 0.35;
    raw.push(raw[raw.length - 1] + delta);
  }

  const maxVal = raw[raw.length - 1] || 1;
  return raw.map((v, i) => (i === 0 ? 0 : i === raw.length - 1 ? 1 : v / maxVal));
}

export function sampleSeriesAt(series: number[], progress: number): number {
  if (series.length === 0) return 0;
  if (series.length === 1) return series[0];
  const p = clamp(progress, 0, 1);
  const idxFloat = p * (series.length - 1);
  const i0 = Math.floor(idxFloat);
  const i1 = Math.min(series.length - 1, i0 + 1);
  const t = idxFloat - i0;
  return series[i0] + (series[i1] - series[i0]) * t;
}

export interface ApiProfileResponse {
  username: string;
  userId?: string;
  displayName: string;
  avatarUrl: string;
  verified: boolean;
  followers: number;
  following: number;
  totalTweets?: number;
  bio: string;
  joined?: string;
  source: 'live-timeline' | 'live-profile';
  posts: RealXPost[];
  availablePosts: RealXPost[];
  sampledPostCount: number;
  totalSampledViews: number;
  spanDays: number;
  dateRangeLabel: string;
  note: string;
}

export function buildAxisLabels(posts: RealXPost[], spanDays: number): string[] {
  if (posts.length < 2) return MONTHS;
  const minTs = posts[0].timestamp;
  const maxTs = posts[posts.length - 1].timestamp;
  if (!Number.isFinite(minTs) || !Number.isFinite(maxTs) || maxTs <= minTs) return MONTHS;

  if (spanDays >= 180) {
    const start = new Date(minTs);
    const end = new Date(maxTs);
    const spanYears = spanDays / 365;
    if (spanYears > 1.35) {
      // Multi-year archive: show evenly spaced month+year labels
      const count = 6;
      const out: string[] = [];
      for (let i = 0; i < count; i++) {
        const ts = minTs + ((maxTs - minTs) * i) / (count - 1);
        out.push(
          new Date(ts)
            .toLocaleDateString('en-US', { month: 'short', year: '2-digit' })
            .toLowerCase()
        );
      }
      return out;
    }

    const monthsOut: string[] = [];
    const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
    while (cursor <= end && monthsOut.length < 12) {
      monthsOut.push(cursor.toLocaleDateString('en-US', { month: 'short' }).toLowerCase());
      cursor.setMonth(cursor.getMonth() + 1);
    }
    return monthsOut.length >= 2 ? monthsOut : MONTHS;
  }

  const count = 6;
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const ts = minTs + ((maxTs - minTs) * i) / (count - 1);
    out.push(
      new Date(ts)
        .toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
        .toLowerCase()
    );
  }
  return out;
}

/**
 * Safe merge ensuring `undefined` values from live enrichment never overwrite
 * existing valid archive fields (such as `imageUrl`).
 */
export function mergeRealPost(base: RealXPost, patch?: Partial<RealXPost>): RealXPost {
  if (!patch) return base;
  const filtered: Partial<RealXPost> = {};
  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined) {
      (filtered as Record<string, unknown>)[k] = v;
    }
  }
  return { ...base, ...filtered };
}

export function realPostToMilestone(
  post: RealXPost,
  progress: number,
  index: number,
  maxViews: number
): MilestonePost {
  const artFallback: MilestoneArtType =
    post.mediaType === 'article'
      ? 'article'
      : post.mediaType === 'video'
      ? 'video'
      : 'quote';

  const jumpWeight = maxViews > 0 ? clamp(0.45 + (post.views / maxViews) * 1.45, 0.45, 1.9) : 1.0;
  const hasViews = post.views > 0;

  return {
    id: `x-${post.id}`,
    url: post.url,
    progress: clamp(progress, 0.05, 0.93),
    dateLabel: post.dateLabel,
    text: post.text,
    metricType: 'views',
    metricValue: hasViews ? post.views : Math.max(0, post.likes),
    metricSuffix: hasViews ? 'views' : 'likes',
    likes: Math.max(0, post.likes),
    retweets: Math.max(0, post.retweets),
    replies: Math.max(0, post.replies || 0),
    bookmarks: Math.max(0, post.bookmarks || 0),
    mediaBadge: post.mediaBadge,
    imageUrl: post.imageUrl,
    artType: post.imageUrl ? 'custom' : artFallback,
    tiltDeg: index % 2 === 0 ? -1.8 : 1.8,
    collageSide: index % 2 === 0 ? 'above' : 'below',
    followerJumpWeight: jumpWeight,
  };
}

export function createProjectFromProfile(profile: ApiProfileResponse): VideoProjectData {
  const realPosts = [...(profile.posts || [])].sort((a, b) => a.timestamp - b.timestamp);
  const endFollowers = Math.max(0, Math.round(profile.followers || 0));

  const spanDays = Math.max(1, profile.spanDays || 30);
  const estimatedGrowthFraction = clamp(spanDays / 520, 0.04, 0.34);
  const startFollowers =
    endFollowers > 100
      ? Math.max(0, Math.round(endFollowers * (1 - estimatedGrowthFraction)))
      : Math.max(0, Math.round(endFollowers * 0.85));

  const minTs = realPosts[0]?.timestamp ?? Date.now();
  const maxTs = realPosts[realPosts.length - 1]?.timestamp ?? Date.now();
  const spanMs = Math.max(1, maxTs - minTs);
  const maxViews = Math.max(1, ...realPosts.map((p) => p.views || 0));

  const milestones: MilestonePost[] = realPosts.map((p, idx) => {
    const rawPos = realPosts.length === 1 ? 0.5 : (p.timestamp - minTs) / spanMs;
    const evenPos = realPosts.length === 1 ? 0.5 : idx / (realPosts.length - 1);
    const blended = clamp(0.055 + (rawPos * 0.55 + evenPos * 0.45) * 0.865, 0.055, 0.92);
    return realPostToMilestone(p, blended, idx, maxViews);
  });

  // Ensure monotonic minimum spacing so dots never stack
  for (let i = 1; i < milestones.length; i++) {
    if (milestones[i].progress - milestones[i - 1].progress < 0.055) {
      milestones[i].progress = Math.min(0.93, milestones[i - 1].progress + 0.055);
    }
  }

  const totalViews =
    profile.totalSampledViews > 0
      ? profile.totalSampledViews
      : milestones.reduce((sum, m) => sum + m.metricValue, 0);

  const countText = profile.sampledPostCount || milestones.length;
  const totalViewsLabel =
    spanDays >= 260
      ? `views across ${countText} posts`
      : spanDays >= 45
      ? `views (${profile.dateRangeLabel})`
      : `views across ${countText} recent posts`;

  return {
    username: profile.username,
    displayName: profile.displayName,
    avatarUrl: profile.avatarUrl,
    verified: profile.verified,
    startFollowers,
    endFollowers,
    totalViews,
    totalViewsLabel,
    axisLabels: buildAxisLabels(realPosts, spanDays),
    dateRangeLabel: profile.dateRangeLabel || 'Recent',
    yearLabel: String(new Date(maxTs).getFullYear()),
    subtitleLabel: 'followers',
    series: buildGrowthSeries(milestones, `${profile.username}-${endFollowers}-${maxTs}`),
    milestones,
    availablePosts: profile.availablePosts || [],
    source: profile.source,
    sourceNote: profile.note,
  };
}

/**
 * Parses an X Analytics CSV export (or simple date,followers[,impressions] CSV).
 * Handles cumulative columns, New follows - Unfollows net delta, quoted commas,
 * and unsorted date rows.
 */
export function parseAnalyticsCsv(csvText: string): {
  series: number[];
  startFollowers: number;
  endFollowers: number;
  totalViews?: number;
  rowCount: number;
  dateRangeLabel?: string;
} | null {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 3) return null;

  const splitRow = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitRow(lines[0]).map((h) => h.toLowerCase());
  const dateCol = headers.findIndex((h) => ['date', 'day', 'time', 'month'].some((k) => h.includes(k)));
  const totalFollowerCol = headers.findIndex((h) =>
    ['followers', 'follower count', 'total followers'].some((k) => h.includes(k))
  );
  const newFollowCol = headers.findIndex((h) =>
    ['new follows', 'follows gained', 'new followers'].some((k) => h.includes(k))
  );
  const unfollowCol = headers.findIndex((h) => h.includes('unfollow'));
  const impCol = headers.findIndex((h) => ['impressions', 'views'].some((k) => h.includes(k)));

  const useDelta = totalFollowerCol < 0 && newFollowCol >= 0;

  interface ParsedRow {
    ts: number;
    val: number;
    views: number;
  }

  const rows: ParsedRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitRow(lines[i]);
    const parsedTs = dateCol >= 0 ? Date.parse(cols[dateCol] || '') : NaN;
    const viewsRaw = impCol >= 0 ? Number((cols[impCol] || '').replace(/[^\d.-]/g, '')) : 0;
    const views = Number.isFinite(viewsRaw) && viewsRaw > 0 ? viewsRaw : 0;

    let val = NaN;
    if (totalFollowerCol >= 0) {
      val = Number((cols[totalFollowerCol] || '').replace(/[^\d.-]/g, ''));
    } else if (useDelta) {
      const gained = Number((cols[newFollowCol] || '').replace(/[^\d.-]/g, '')) || 0;
      const lost = unfollowCol >= 0 ? Number((cols[unfollowCol] || '').replace(/[^\d.-]/g, '')) || 0 : 0;
      val = gained - lost;
    } else if (cols.length >= 2) {
      val = Number((cols[1] || '').replace(/[^\d.-]/g, ''));
    }

    if (Number.isFinite(val)) {
      rows.push({
        ts: Number.isFinite(parsedTs) ? parsedTs : i,
        val,
        views,
      });
    }
  }

  if (rows.length < 2) return null;

  // Sort chronologically if valid date timestamps exist
  const hasRealDates = rows.every((r) => r.ts > 100_000_000);
  if (hasRealDates) {
    rows.sort((a, b) => a.ts - b.ts);
  }

  const sumViews = rows.reduce((acc, r) => acc + r.views, 0);
  let cumulative = rows.map((r) => r.val);
  if (useDelta) {
    let acc = 0;
    cumulative = cumulative.map((v) => {
      acc += v;
      return acc;
    });
  } else if (!hasRealDates && cumulative[0] > cumulative[cumulative.length - 1] * 1.15) {
    cumulative = [...cumulative].reverse();
  }

  const minVal = Math.min(...cumulative);
  const maxVal = Math.max(...cumulative);
  const startFollowers = Math.max(0, Math.round(cumulative[0]));
  const endFollowers = Math.max(startFollowers + 1, Math.round(cumulative[cumulative.length - 1]));
  const span = Math.max(1, maxVal - minVal);
  const series = cumulative.map((v) => clamp((v - minVal) / span, 0, 1));

  const resampled: number[] = [];
  for (let i = 0; i < 160; i++) {
    resampled.push(sampleSeriesAt(series, i / 159));
  }

  let dateRangeLabel: string | undefined;
  if (hasRealDates) {
    const startD = new Date(rows[0].ts);
    const endD = new Date(rows[rows.length - 1].ts);
    dateRangeLabel = `${startD.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – ${endD.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`;
  }

  return {
    series: resampled,
    startFollowers,
    endFollowers,
    totalViews: sumViews > 0 ? Math.round(sumViews) : undefined,
    rowCount: rows.length,
    dateRangeLabel,
  };
}
