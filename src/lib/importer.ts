import { RealXPost, VideoProjectData } from '../types';
import {
  computeArchiveProgress,
  extractAccountFromJs,
  extractFollowerCountFromJs,
  parseTweetsArchiveFiles,
} from './archiveParser';
import {
  buildAxisLabels,
  buildGrowthSeries,
  mergeRealPost,
  MONTHS,
  parseAnalyticsCsv,
  realPostToMilestone,
} from './generator';

export interface ImportProgressInfo {
  percent: number;
  message: string;
}

export interface ImportedRawBundle {
  tweetTexts: string[];
  accountInfo: { username?: string; displayName?: string; accountId?: string } | null;
  followerCount: number | null;
  csvData: ReturnType<typeof parseAnalyticsCsv>;
  csvFileName?: string;
}

export async function readImportFiles(files: FileList | File[]): Promise<ImportedRawBundle> {
  const tweetTexts: string[] = [];
  let accountInfo: { username?: string; displayName?: string; accountId?: string } | null = null;
  let followerCount: number | null = null;
  let csvData: ReturnType<typeof parseAnalyticsCsv> = null;
  let csvFileName: string | undefined;

  for (const file of Array.from(files)) {
    const text = await file.text();
    const name = file.name.toLowerCase();
    if (name.endsWith('.csv')) {
      const parsedCsv = parseAnalyticsCsv(text);
      if (parsedCsv) {
        csvData = parsedCsv;
        csvFileName = file.name;
      }
    } else if (name.includes('account')) {
      accountInfo = extractAccountFromJs(text) || accountInfo;
    } else if (name.includes('follower')) {
      followerCount = extractFollowerCountFromJs(text) ?? followerCount;
    } else {
      tweetTexts.push(text);
    }
  }

  return { tweetTexts, accountInfo, followerCount, csvData, csvFileName };
}

export async function buildProjectFromImport(options: {
  bundle: ImportedRawBundle;
  fallbackUsername?: string;
  existingProject?: VideoProjectData | null;
  targetYear?: number;
  onProgress?: (info: ImportProgressInfo) => void;
}): Promise<{ project: VideoProjectData; summary: string } | { error: string }> {
  const { bundle, fallbackUsername, existingProject, targetYear, onProgress } = options;
  const username = bundle.accountInfo?.username || fallbackUsername || existingProject?.username || 'creator';
  const displayName = bundle.accountInfo?.displayName || existingProject?.displayName || username;

  const parsed =
    bundle.tweetTexts.length > 0
      ? parseTweetsArchiveFiles(bundle.tweetTexts, targetYear, username, bundle.accountInfo?.accountId)
      : null;

  if (!parsed && !bundle.csvData) {
    return {
      error: 'Could not parse those files. Upload tweets.js from your X Archive or an X Analytics CSV.',
    };
  }

  // CSV-only update when already inside an existing project
  if (!parsed && bundle.csvData && existingProject) {
    const updated: VideoProjectData = {
      ...existingProject,
      series: bundle.csvData.series,
      startFollowers: bundle.csvData.startFollowers,
      endFollowers: bundle.csvData.endFollowers,
      totalViews: bundle.csvData.totalViews ?? existingProject.totalViews,
      dateRangeLabel: bundle.csvData.dateRangeLabel || existingProject.dateRangeLabel,
      source: 'csv',
      sourceNote: `Imported ${bundle.csvData.rowCount} daily rows from ${bundle.csvFileName || 'CSV'}.`,
    };
    return {
      project: updated,
      summary: `Imported ${bundle.csvData.rowCount} rows from ${bundle.csvFileName || 'CSV'}.`,
    };
  }

  let liveAvatar = existingProject?.avatarUrl || `/api/avatar/${encodeURIComponent(username)}`;
  let liveFollowers = bundle.followerCount ?? bundle.csvData?.endFollowers ?? existingProject?.endFollowers ?? 0;
  let finalDisplayName = displayName;

  // Enrich top archive winners with real live views & HD media (safe merge preserving archive images!)
  let enrichedMap: Record<string, RealXPost> = {};
  if (parsed && parsed.rawTweetIds.length > 0) {
    onProgress?.({
      percent: 48,
      message: `Found ${parsed.totalTweetsInYear.toLocaleString()} posts${parsed.selectedYear ? ` in ${parsed.selectedYear}` : ''}! Fetching live views & HD media for top ${parsed.selectedPosts.length}…`,
    });
    try {
      const enrichRes = await fetch('/api/enrich-posts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: parsed.rawTweetIds }),
      });
      if (enrichRes.ok) {
        const ej = await enrichRes.json();
        enrichedMap = ej.enriched || {};
      }
    } catch {
      // Continue cleanly with local archive data
    }
  }

  if (liveFollowers === 0 && username !== 'creator') {
    onProgress?.({ percent: 82, message: `Loading live profile & avatar for @${username}…` });
    try {
      const pr = await fetch(`/api/profile/${encodeURIComponent(username)}`);
      if (pr.ok) {
        const pj = await pr.json();
        liveFollowers = pj.followers || 0;
        finalDisplayName = pj.displayName || finalDisplayName;
        liveAvatar = pj.avatarUrl || liveAvatar;
      }
    } catch {
      // Keep local fallbacks
    }
  }

  const mergedPosts = parsed
    ? parsed.selectedPosts.map((p) => mergeRealPost(p, enrichedMap[p.id]))
    : [];

  const maxViews = Math.max(1, ...mergedPosts.map((p) => p.views || p.likes || 0));
  const milestones = mergedPosts.map((p, idx) =>
    realPostToMilestone(p, computeArchiveProgress(mergedPosts, idx), idx, maxViews)
  );

  const minTs = mergedPosts[0]?.timestamp ?? Date.now();
  const maxTs = mergedPosts[mergedPosts.length - 1]?.timestamp ?? Date.now();
  const spanDays = Math.max(1, Math.round((maxTs - minTs) / 86_400_000));
  const axisLabels = mergedPosts.length >= 2 ? buildAxisLabels(mergedPosts, spanDays) : MONTHS;

  const summedViews = mergedPosts.reduce((sum, p) => sum + (p.views || 0), 0);
  const endFollowers = bundle.csvData?.endFollowers ?? Math.max(1, liveFollowers);
  const startFollowers = bundle.csvData?.startFollowers ?? Math.max(0, Math.round(endFollowers * 0.65));

  const enrichedCount = Object.keys(enrichedMap).length;
  const yearLabel =
    parsed?.selectedYear === 0
      ? 'All'
      : String(parsed?.selectedYear || new Date(maxTs).getFullYear());

  const source: VideoProjectData['source'] = parsed ? 'archive' : 'csv';
  const summary = parsed
    ? `Loaded ${parsed.totalTweetsInYear.toLocaleString()} posts (${parsed.dateRangeLabel}) with ${enrichedCount}/${mergedPosts.length} enriched with live views & media.`
    : `Imported ${bundle.csvData?.rowCount || 0} rows from ${bundle.csvFileName || 'CSV'}.`;

  const project: VideoProjectData = {
    username,
    displayName: finalDisplayName,
    avatarUrl: liveAvatar,
    verified: existingProject?.verified ?? true,
    startFollowers,
    endFollowers,
    totalViews: bundle.csvData?.totalViews ?? (summedViews > 0 ? summedViews : 0),
    totalViewsLabel: bundle.csvData?.totalViews
      ? `views (${bundle.csvData.dateRangeLabel || yearLabel})`
      : parsed
      ? `views across top ${mergedPosts.length} of ${parsed.totalTweetsInYear.toLocaleString()} posts`
      : 'views across period',
    axisLabels,
    dateRangeLabel: parsed?.dateRangeLabel || bundle.csvData?.dateRangeLabel || yearLabel,
    yearLabel,
    subtitleLabel: 'followers',
    series:
      bundle.csvData?.series ??
      buildGrowthSeries(milestones, `${username}-archive-${yearLabel}`),
    milestones,
    availablePosts: parsed?.availablePosts || existingProject?.availablePosts || [],
    archiveYears: parsed?.yearsAvailable,
    source,
    sourceNote: summary,
  };

  return { project, summary };
}
