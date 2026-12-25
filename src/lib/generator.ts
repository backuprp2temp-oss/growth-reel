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

function buildAxisLabels(posts: RealXPost[], spanDays: number): string[] {
  if (posts.length < 2) return MONTHS;
  const minTs = posts[0].timestamp;
  const maxTs = posts[posts.length - 1].timestamp;
  if (!Number.isFinite(minTs) || !Number.isFinite(maxTs) || maxTs <= minTs) return MONTHS;

  // Show clean unique calendar months when span covers >= 180 days, otherwise evenly spaced dates
  if (spanDays >= 180) {
    const start = new Date(minTs);
    const end = new Date(maxTs);
    const monthsOut: string[] = [];
    const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
    while (cursor <= end && monthsOut.length < 13) {
      monthsOut.push(cursor.toLocaleDateString('en-US', { month: 'short' }).toLowerCase());
      cursor.setMonth(cursor.getMonth() + 1);
    }
    return monthsOut.length >= 2 ? monthsOut : MONTHS;
  }

  const count = 6;
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const ts = minTs + ((maxTs - minTs) * i) / (count - 1);
    const d = new Date(ts);
    out.push(d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toLowerCase());
  }
  return out;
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
      ? 'selfie'
      : 'chart';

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
    mediaBadge: post.mediaBadge,
    imageUrl: post.imageUrl,
    artType: post.imageUrl ? 'custom' : artFallback,
    tiltDeg: index % 2 === 0 ? -2.0 : 1.9,
    collageSide: index < 3 ? 'above' : 'below',
    followerJumpWeight: jumpWeight,
  };
}

export function createProjectFromProfile(profile: ApiProfileResponse): VideoProjectData {
  const realPosts = [...(profile.posts || [])].sort((a, b) => a.timestamp - b.timestamp);
  const endFollowers = Math.max(0, Math.round(profile.followers || 0));

  // Scale the estimated starting baseline reasonably relative to the fetched window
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

  // Place milestones proportionally to their real timestamps (with gentle spacing so dots never stack)
  const milestones: MilestonePost[] = realPosts.map((p, idx) => {
    const rawPos = realPosts.length === 1 ? 0.5 : (p.timestamp - minTs) / spanMs;
    const evenPos = realPosts.length === 1 ? 0.5 : idx / (realPosts.length - 1);
    // Blend real date position with even pacing so curve stays visually readable even when posts cluster
    const blended = clamp(0.055 + (rawPos * 0.55 + evenPos * 0.45) * 0.865, 0.055, 0.92);
    return realPostToMilestone(p, blended, idx, maxViews);
  });

  // Ensure monotonic minimum spacing of 0.055 between consecutive dots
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
 * Parses an X Analytics CSV export (or any simple date,followers[,impressions] CSV)
 * and updates series, startFollowers, endFollowers, and optionally totalViews.
 */
export function parseAnalyticsCsv(csvText: string): {
  series: number[];
  startFollowers: number;
  endFollowers: number;
  totalViews?: number;
  rowCount: number;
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
        inQuotes = !inQuotes;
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
  const followerCol = headers.findIndex((h) =>
    ['followers', 'follower count', 'total followers', 'new follows', 'follows'].some((k) =>
      h.includes(k)
    )
  );
  const impCol = headers.findIndex((h) => ['impressions', 'views'].some((k) => h.includes(k)));

  const values: number[] = [];
  let sumViews = 0;
  const isDeltaColumn = followerCol >= 0 && headers[followerCol].includes('new');

  for (let i = 1; i < lines.length; i++) {
    const cols = splitRow(lines[i]);
    if (followerCol >= 0) {
      const num = Number((cols[followerCol] || '').replace(/[^\d.-]/g, ''));
      if (Number.isFinite(num)) values.push(num);
    } else if (cols.length >= 2) {
      const num = Number((cols[1] || '').replace(/[^\d.-]/g, ''));
      if (Number.isFinite(num)) values.push(num);
    }
    if (impCol >= 0) {
      const imp = Number((cols[impCol] || '').replace(/[^\d.-]/g, ''));
      if (Number.isFinite(imp) && imp > 0) sumViews += imp;
    }
  }

  if (values.length < 2) return null;

  let cumulative = values;
  if (isDeltaColumn) {
    let acc = 0;
    cumulative = values.map((v) => {
      acc += v;
      return acc;
    });
  }

  if (cumulative[0] > cumulative[cumulative.length - 1] * 1.15) {
    cumulative = [...cumulative].reverse();
  }

  const startFollowers = Math.max(0, Math.round(cumulative[0]));
  const endFollowers = Math.max(startFollowers + 1, Math.round(cumulative[cumulative.length - 1]));
  const span = endFollowers - startFollowers || 1;
  const series = cumulative.map((v) => clamp((v - startFollowers) / span, 0, 1));

  const resampled: number[] = [];
  for (let i = 0; i < 160; i++) {
    resampled.push(sampleSeriesAt(series, i / 159));
  }

  return {
    series: resampled,
    startFollowers,
    endFollowers,
    totalViews: sumViews > 0 ? Math.round(sumViews) : undefined,
    rowCount: values.length,
  };
}
