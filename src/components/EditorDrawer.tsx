import { ChangeEvent, useState } from 'react';
import {
  FileArchive,
  FileSpreadsheet,
  ImagePlus,
  Link2,
  Loader2,
  Palette,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  User,
} from 'lucide-react';
import {
  extractAccountFromJs,
  extractFollowerCountFromJs,
  parseTweetsArchiveFiles,
} from '../lib/archiveParser';
import { formatCompact } from '../lib/format';
import { buildGrowthSeries, parseAnalyticsCsv, realPostToMilestone } from '../lib/generator';
import { THEME_LIST } from '../lib/themes';
import { buildTimelinePlan } from '../lib/videoEngine';
import { MilestoneArtType, MilestonePost, RealXPost, VideoConfig, VideoProjectData } from '../types';

interface EditorDrawerProps {
  data: VideoProjectData;
  config: VideoConfig;
  onChangeData: (next: VideoProjectData) => void;
  onChangeConfig: (patch: Partial<VideoConfig>) => void;
  onFocusMilestone: (timeSec: number) => void;
}

type TabId = 'profile' | 'milestones' | 'style' | 'csv';

const ART_OPTIONS: Array<{ value: MilestoneArtType; label: string }> = [
  { value: 'chart', label: 'Growth Chart' },
  { value: 'dashboard', label: 'Dark Terminal' },
  { value: 'metrics', label: 'Metrics Card' },
  { value: 'article', label: 'Article / Sheet' },
  { value: 'podcast', label: 'Podcast Frame' },
  { value: 'grid', label: 'People Grid' },
  { value: 'selfie', label: 'Video Clip' },
  { value: 'custom', label: 'Uploaded Image' },
];

export function EditorDrawer({
  data,
  config,
  onChangeData,
  onChangeConfig,
  onFocusMilestone,
}: EditorDrawerProps) {
  const [tab, setTab] = useState<TabId>('milestones');
  const [tweetUrlMap, setTweetUrlMap] = useState<Record<string, string>>({});
  const [fetchingId, setFetchingId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [showPicker, setShowPicker] = useState(false);
  const [archiveBusy, setArchiveBusy] = useState(false);

  const plan = buildTimelinePlan(data, config);

  const addRealPost = (post: RealXPost) => {
    const existingIds = new Set(data.milestones.map((m) => m.id));
    if (existingIds.has(`x-${post.id}`)) {
      setStatusMsg('That post is already on your timeline.');
      return;
    }
    const maxViews = Math.max(post.views, ...data.milestones.map((m) => m.metricValue), 1);
    const nextProgress = Math.min(0.92, Math.max(0.08, 0.1 + data.milestones.length * 0.1));
    const added = realPostToMilestone(post, nextProgress, data.milestones.length, maxViews);
    const next = [...data.milestones, added].sort((a, b) => a.progress - b.progress);
    onChangeData({
      ...data,
      milestones: next,
      series: buildGrowthSeries(next, `${data.username}-${next.length}`),
    });
    setShowPicker(false);
    setStatusMsg(`Added post from ${post.dateLabel}!`);
  };

  const updateField = <K extends keyof VideoProjectData>(key: K, value: VideoProjectData[K]) => {
    onChangeData({ ...data, [key]: value });
  };

  const regenerateCurve = (milestones = data.milestones) => {
    const seed = `${data.username}-${Date.now()}`;
    onChangeData({
      ...data,
      milestones,
      series: buildGrowthSeries(milestones, seed),
    });
  };

  const updateMilestone = (id: string, patch: Partial<MilestonePost>, rebuildCurve = false) => {
    const nextMilestones = data.milestones.map((m) => (m.id === id ? { ...m, ...patch } : m));
    onChangeData({
      ...data,
      milestones: nextMilestones,
      series: rebuildCurve
        ? buildGrowthSeries(nextMilestones, `${data.username}-${nextMilestones.length}-v2`)
        : data.series,
    });
  };

  const addMilestone = () => {
    const id = `m-${Date.now()}`;
    const newM: MilestonePost = {
      id,
      progress: 0.5,
      dateLabel: 'Jun 15',
      text: `Big milestone post by @${data.username} that brought thousands of new readers.`,
      metricType: 'views',
      metricValue: 1_200_000,
      metricSuffix: 'views',
      likes: 4200,
      retweets: 310,
      artType: 'chart',
      tiltDeg: data.milestones.length % 2 === 0 ? -1.9 : 1.9,
      collageSide: data.milestones.length < 3 ? 'above' : 'below',
      followerJumpWeight: 1.0,
    };
    const next = [...data.milestones, newM].sort((a, b) => a.progress - b.progress);
    onChangeData({
      ...data,
      milestones: next,
      series: buildGrowthSeries(next, `${data.username}-${next.length}`),
    });
  };

  const deleteMilestone = (id: string) => {
    const next = data.milestones.filter((m) => m.id !== id);
    onChangeData({ ...data, milestones: next });
  };

  const handleUploadImage = (e: ChangeEvent<HTMLInputElement>, onUrl: (dataUrl: string) => void) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleImportTweet = async (m: MilestonePost) => {
    const url = (tweetUrlMap[m.id] || '').trim();
    if (!url) return;
    setFetchingId(m.id);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/tweet?url=${encodeURIComponent(url)}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not import post');
      updateMilestone(m.id, {
        text: json.text || m.text,
        dateLabel: json.dateLabel || m.dateLabel,
        likes: json.likes > 0 ? json.likes : m.likes,
        retweets: json.retweets > 0 ? json.retweets : m.retweets,
        metricValue: json.views > 0 ? json.views : m.metricValue,
        metricType: json.views > 0 ? 'views' : m.metricType,
        metricSuffix: json.views > 0 ? 'views' : m.metricSuffix,
        imageUrl: json.imageUrl || m.imageUrl,
        artType: json.imageUrl ? 'custom' : m.artType,
        mediaBadge: json.mediaBadge || m.mediaBadge,
      });
      setStatusMsg('Imported post details into card.');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Post lookup failed.');
    } finally {
      setFetchingId(null);
    }
  };

  const handleArchiveUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setArchiveBusy(true);
    setStatusMsg('Reading X Archive files locally in your browser…');
    try {
      const tweetTexts: string[] = [];
      let accountInfo: { username?: string; displayName?: string } | null = null;
      let followerCount: number | null = null;

      for (const file of Array.from(files)) {
        const text = await file.text();
        const name = file.name.toLowerCase();
        if (name.includes('account')) {
          accountInfo = extractAccountFromJs(text) || accountInfo;
        } else if (name.includes('follower')) {
          followerCount = extractFollowerCountFromJs(text) ?? followerCount;
        } else if (name.endsWith('.csv')) {
          const parsedCsv = parseAnalyticsCsv(text);
          if (parsedCsv) {
            onChangeData({
              ...data,
              series: parsedCsv.series,
              startFollowers: parsedCsv.startFollowers,
              endFollowers: parsedCsv.endFollowers,
              totalViews: parsedCsv.totalViews ?? data.totalViews,
              source: 'csv',
              sourceNote: `Imported ${parsedCsv.rowCount} daily rows from ${file.name}.`,
            });
          }
        } else {
          tweetTexts.push(text);
        }
      }

      if (tweetTexts.length === 0) {
        setStatusMsg('Updated stats from uploaded files.');
        return;
      }

      const targetHandle = accountInfo?.username || data.username;
      const parsed = parseTweetsArchiveFiles(tweetTexts, Number(data.yearLabel) || 2026, targetHandle);
      if (!parsed) {
        setStatusMsg('Could not parse tweets.js. Select X archive files like tweets.js or tweets-part1.js.');
        return;
      }

      setStatusMsg(`Found ${parsed.totalTweetsInYear.toLocaleString()} posts in ${parsed.selectedYear}! Fetching live views & HD media for top ${parsed.selectedPosts.length} winners…`);

      // Free batch enrichment for ONLY the top 8 winning post IDs via FxTwitter /2/status/{id}
      let enrichedMap: Record<string, RealXPost> = {};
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
        // Proceed with archive likes/media cleanly
      }

      const mergedPosts = parsed.selectedPosts.map((p) => enrichedMap[p.id] ? { ...p, ...enrichedMap[p.id] } : p);
      const maxViews = Math.max(1, ...mergedPosts.map((p) => p.views || p.likes || 0));
      const minTs = mergedPosts[0]?.timestamp ?? Date.now();
      const maxTs = mergedPosts[mergedPosts.length - 1]?.timestamp ?? Date.now();
      const spanMs = Math.max(1, maxTs - minTs);

      const milestones: MilestonePost[] = mergedPosts.map((p, idx) => {
        const rawPos = mergedPosts.length <= 1 ? 0.5 : (p.timestamp - minTs) / spanMs;
        const evenPos = mergedPosts.length <= 1 ? 0.5 : idx / (mergedPosts.length - 1);
        const blended = Math.min(0.92, Math.max(0.055, 0.055 + (rawPos * 0.55 + evenPos * 0.45) * 0.865));
        return realPostToMilestone(p, blended, idx, maxViews);
      });

      const summedViews = mergedPosts.reduce((sum, p) => sum + (p.views || 0), 0);
      const monthsLabels = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

      onChangeData({
        ...data,
        username: targetHandle,
        displayName: accountInfo?.displayName || data.displayName,
        endFollowers: followerCount ?? data.endFollowers,
        milestones,
        availablePosts: parsed.availablePosts,
        axisLabels: monthsLabels,
        dateRangeLabel: parsed.dateRangeLabel,
        yearLabel: String(parsed.selectedYear),
        totalViews: summedViews > 0 ? Math.max(data.totalViews, summedViews) : data.totalViews,
        totalViewsLabel: summedViews > 0 ? `views (top ${mergedPosts.length} of ${parsed.totalTweetsInYear.toLocaleString()} posts)` : `${parsed.totalTweetsInYear.toLocaleString()} posts in ${parsed.selectedYear}`,
        series: buildGrowthSeries(milestones, `${targetHandle}-archive-${parsed.selectedYear}`),
        source: 'csv',
        sourceNote: `Imported ${parsed.totalTweetsInYear.toLocaleString()} real ${parsed.selectedYear} posts from your X Archive (${parsed.dateRangeLabel}). Enriched ${Object.keys(enrichedMap).length}/${mergedPosts.length} top winners with live views & HD media!`,
      });

      setStatusMsg(`Loaded ${parsed.totalTweetsInYear.toLocaleString()} real ${parsed.selectedYear} posts (${Object.keys(enrichedMap).length} enriched with live views)!`);
    } catch {
      setStatusMsg('Could not read the selected archive file.');
    } finally {
      setArchiveBusy(false);
      e.target.value = '';
    }
  };

  const handleCsvUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const parsed = parseAnalyticsCsv(text);
      if (!parsed) {
        setStatusMsg('Could not parse CSV. Include date & follower count columns.');
        return;
      }
      onChangeData({
        ...data,
        series: parsed.series,
        startFollowers: parsed.startFollowers,
        endFollowers: parsed.endFollowers,
        totalViews: parsed.totalViews ?? data.totalViews,
        source: 'csv',
        sourceNote: `Imported ${parsed.rowCount} rows from ${file.name}.`,
      });
      setStatusMsg(`Imported ${parsed.rowCount} rows from CSV!`);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const jumpToCard = (milestoneId: string) => {
    const seg = plan.segments.find((s) => s.milestoneId === milestoneId);
    if (seg) {
      onFocusMilestone(seg.holdStart + (seg.holdEnd - seg.holdStart) * 0.45);
    }
  };

  return (
    <aside className="flex w-full flex-col border-t border-white/[0.08] bg-[#08100c]/95 lg:h-[calc(100vh-57px)] lg:w-[390px] lg:border-l lg:border-t-0">
      {/* Tabs */}
      <div className="grid grid-cols-4 border-b border-white/[0.08] p-1.5">
        {(
          [
            { id: 'milestones', label: 'Posts', icon: Sparkles },
            { id: 'profile', label: 'Stats', icon: User },
            { id: 'style', label: 'Style', icon: Palette },
            { id: 'csv', label: 'Import', icon: FileSpreadsheet },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                active
                  ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/30'
                  : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {statusMsg && (
        <div className="mx-3 mt-3 rounded-lg border border-emerald-400/25 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
          {statusMsg}
        </div>
      )}

      {/* Content */}
      <div className="studio-scroll flex-1 overflow-y-auto p-4">
        {tab === 'milestones' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Real X Posts ({data.milestones.length})
              </span>
              <div className="flex items-center gap-1.5">
                {data.availablePosts && data.availablePosts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowPicker((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-zinc-200 hover:bg-white/10"
                  >
                    Pick Real
                  </button>
                )}
                <button
                  type="button"
                  onClick={addMilestone}
                  className="inline-flex items-center gap-1 rounded-full bg-emerald-400/15 px-2.5 py-1 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-400/30 hover:bg-emerald-400/25"
                >
                  <Plus className="h-3 w-3" /> Add
                </button>
              </div>
            </div>

            {showPicker && data.availablePosts && data.availablePosts.length > 0 && (
              <div className="max-h-56 space-y-1.5 overflow-y-auto rounded-xl border border-emerald-400/25 bg-black/45 p-2 studio-scroll">
                <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                  Live posts fetched from @{data.username}
                </div>
                {data.availablePosts.map((p) => {
                  const alreadyAdded = data.milestones.some((m) => m.id === `x-${p.id}`);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={alreadyAdded}
                      onClick={() => addRealPost(p)}
                      className="flex w-full items-start gap-2 rounded-lg border border-white/[0.07] bg-white/[0.03] p-2 text-left transition hover:border-emerald-400/40 disabled:opacity-40"
                    >
                      {p.imageUrl && (
                        <img
                          src={p.imageUrl}
                          alt=""
                          className="h-10 w-10 shrink-0 rounded object-cover"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[11px] font-medium text-white">
                          {p.text || 'Media post'}
                        </div>
                        <div className="mt-0.5 text-[10px] text-zinc-400">
                          {p.dateLabel} · {formatCompact(p.views)} views · {formatCompact(p.likes)} likes
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {data.milestones.map((m, idx) => (
              <div
                key={m.id}
                className="space-y-2.5 rounded-xl border border-white/[0.08] bg-white/[0.025] p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => jumpToCard(m.id)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-300 hover:underline"
                    title="Jump preview to this card"
                  >
                    <span className="h-2 w-2 rounded-full bg-white" />
                    Card #{idx + 1} · {m.dateLabel}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteMilestone(m.id)}
                    className="rounded p-1 text-zinc-500 hover:bg-rose-500/15 hover:text-rose-400"
                    title="Delete milestone"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Optional paste X post link */}
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    placeholder="Paste X post URL to autofill…"
                    value={tweetUrlMap[m.id] || ''}
                    onChange={(e) => setTweetUrlMap((prev) => ({ ...prev, [m.id]: e.target.value }))}
                    className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-[11px] text-white placeholder-zinc-500 outline-none focus:border-emerald-400/50"
                  />
                  <button
                    type="button"
                    disabled={fetchingId === m.id || !(tweetUrlMap[m.id] || '').trim()}
                    onClick={() => handleImportTweet(m)}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.05] px-2 text-[11px] font-semibold text-zinc-200 hover:bg-white/10 disabled:opacity-40"
                    title="Fetch post from URL"
                  >
                    {fetchingId === m.id ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Link2 className="h-3 w-3" />
                    )}
                  </button>
                </div>

                <textarea
                  rows={2}
                  value={m.text}
                  onChange={(e) => updateMilestone(m.id, { text: e.target.value })}
                  className="w-full rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-xs text-white outline-none focus:border-emerald-400/50"
                />

                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[11px] text-zinc-400">
                    Date
                    <input
                      type="text"
                      value={m.dateLabel}
                      onChange={(e) => updateMilestone(m.id, { dateLabel: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-white/10 bg-black/30 px-2 py-1 text-xs text-white outline-none"
                    />
                  </label>
                  <label className="text-[11px] text-zinc-400">
                    Timeline ({Math.round(m.progress * 100)}%)
                    <input
                      type="range"
                      min={0.04}
                      max={0.94}
                      step={0.01}
                      value={m.progress}
                      onChange={(e) => updateMilestone(m.id, { progress: Number(e.target.value) }, true)}
                      className="studio-range mt-2 w-full"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="text-[11px] text-zinc-400">
                    Metric Type
                    <select
                      value={m.metricType}
                      onChange={(e) => {
                        const type = e.target.value as 'views' | 'followers';
                        updateMilestone(m.id, {
                          metricType: type,
                          metricSuffix: type === 'followers' ? 'followers\nin 2 days' : 'views',
                        });
                      }}
                      className="mt-1 w-full rounded-lg border border-white/10 bg-[#0d1711] px-2 py-1 text-xs text-white outline-none"
                    >
                      <option value="views">Views</option>
                      <option value="followers">Follower Gain</option>
                    </select>
                  </label>
                  <label className="text-[11px] text-zinc-400">
                    Metric Value
                    <input
                      type="number"
                      value={m.metricValue}
                      onChange={(e) => updateMilestone(m.id, { metricValue: Math.max(0, Number(e.target.value) || 0) })}
                      className="mt-1 w-full rounded-lg border border-white/10 bg-black/30 px-2 py-1 font-mono-num text-xs text-white outline-none"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <label className="text-[11px] text-zinc-400">
                    Likes
                    <input
                      type="number"
                      value={m.likes}
                      onChange={(e) => updateMilestone(m.id, { likes: Math.max(0, Number(e.target.value) || 0) })}
                      className="mt-1 w-full rounded-lg border border-white/10 bg-black/30 px-2 py-1 font-mono-num text-xs text-white outline-none"
                    />
                  </label>
                  <label className="text-[11px] text-zinc-400">
                    Reposts
                    <input
                      type="number"
                      value={m.retweets}
                      onChange={(e) => updateMilestone(m.id, { retweets: Math.max(0, Number(e.target.value) || 0) })}
                      className="mt-1 w-full rounded-lg border border-white/10 bg-black/30 px-2 py-1 font-mono-num text-xs text-white outline-none"
                    />
                  </label>
                  <label className="text-[11px] text-zinc-400">
                    Badge
                    <input
                      type="text"
                      placeholder="1:08"
                      value={m.mediaBadge || ''}
                      onChange={(e) => updateMilestone(m.id, { mediaBadge: e.target.value || undefined })}
                      className="mt-1 w-full rounded-lg border border-white/10 bg-black/30 px-2 py-1 text-xs text-white outline-none"
                    />
                  </label>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <select
                    value={m.artType}
                    onChange={(e) => updateMilestone(m.id, { artType: e.target.value as MilestoneArtType })}
                    className="flex-1 rounded-lg border border-white/10 bg-[#0d1711] px-2 py-1.5 text-[11px] text-white outline-none"
                  >
                    {ART_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-emerald-400/25 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20">
                    <ImagePlus className="h-3.5 w-3.5" />
                    Screenshot
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) =>
                        handleUploadImage(e, (url) =>
                          updateMilestone(m.id, { imageUrl: url, artType: 'custom' })
                        )
                      }
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'profile' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-emerald-400/20 bg-emerald-500/[0.06] p-3 text-xs leading-relaxed text-emerald-100/90">
              {data.sourceNote}
            </div>

            <div className="flex items-center gap-3">
              <img
                src={data.avatarUrl}
                alt={data.username}
                className="h-12 w-12 rounded-full border border-white/15 object-cover"
              />
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.04] px-3 py-2 text-xs font-semibold text-zinc-200 hover:bg-white/10">
                <ImagePlus className="h-3.5 w-3.5" />
                Change Avatar
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleUploadImage(e, (url) => updateField('avatarUrl', url))}
                />
              </label>
            </div>

            <label className="block text-xs text-zinc-400">
              Display Name
              <input
                type="text"
                value={data.displayName}
                onChange={(e) => updateField('displayName', e.target.value)}
                className="mt-1 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none focus:border-emerald-400/50"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs text-zinc-400">
                @Username
                <input
                  type="text"
                  value={data.username}
                  onChange={(e) => updateField('username', e.target.value.replace(/^@+/, ''))}
                  className="mt-1 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
                />
              </label>
              <label className="block text-xs text-zinc-400">
                HUD Label
                <input
                  type="text"
                  value={data.subtitleLabel}
                  onChange={(e) => updateField('subtitleLabel', e.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs text-zinc-400">
                Starting Followers
                <input
                  type="number"
                  value={data.startFollowers}
                  onChange={(e) => updateField('startFollowers', Math.max(0, Number(e.target.value) || 0))}
                  className="mt-1 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 font-mono-num text-sm text-white outline-none"
                />
              </label>
              <label className="block text-xs text-zinc-400">
                Ending Followers
                <input
                  type="number"
                  value={data.endFollowers}
                  onChange={(e) => updateField('endFollowers', Math.max(1, Number(e.target.value) || 1))}
                  className="mt-1 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 font-mono-num text-sm text-white outline-none"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs text-zinc-400">
                Total Views (1 Year)
                <input
                  type="number"
                  value={data.totalViews}
                  onChange={(e) => updateField('totalViews', Math.max(0, Number(e.target.value) || 0))}
                  className="mt-1 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 font-mono-num text-sm text-white outline-none"
                />
              </label>
              <label className="block text-xs text-zinc-400">
                Year Tag
                <input
                  type="text"
                  value={data.yearLabel}
                  onChange={(e) => updateField('yearLabel', e.target.value)}
                  className="mt-1 w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-white outline-none"
                />
              </label>
            </div>

            <label className="flex cursor-pointer items-center justify-between rounded-xl border border-white/[0.08] bg-white/[0.025] px-3 py-2.5 text-xs font-medium text-zinc-200">
              Verified Blue Checkmark
              <input
                type="checkbox"
                checked={data.verified}
                onChange={(e) => updateField('verified', e.target.checked)}
                className="h-4 w-4 accent-emerald-400"
              />
            </label>

            <button
              type="button"
              onClick={() => regenerateCurve()}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-400/25 bg-emerald-500/10 py-2.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/20"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Shuffle Curve Shape
            </button>
          </div>
        )}

        {tab === 'style' && (
          <div className="space-y-5">
            <div>
              <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Color Theme
              </div>
              <div className="grid grid-cols-2 gap-2">
                {THEME_LIST.map((theme) => (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => onChangeConfig({ themeId: theme.id })}
                    className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition ${
                      config.themeId === theme.id
                        ? 'border-emerald-400/60 bg-white/[0.08] text-white'
                        : 'border-white/[0.08] bg-white/[0.025] text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <span
                      className="h-4 w-4 rounded-full shadow"
                      style={{ backgroundColor: theme.swatch }}
                    />
                    {theme.name}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                <SlidersHorizontal className="h-3.5 w-3.5" />
                Video Length
              </div>
              <div className="grid grid-cols-3 gap-2">
                {([18, 25, 33] as const).map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => onChangeConfig({ durationSec: sec })}
                    className={`rounded-xl border py-2 text-xs font-semibold transition ${
                      config.durationSec === sec
                        ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                        : 'border-white/[0.08] bg-white/[0.025] text-zinc-400 hover:text-white'
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Export Quality
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(['1080p', '720p'] as const).map((res) => (
                  <button
                    key={res}
                    type="button"
                    onClick={() => onChangeConfig({ resolution: res })}
                    className={`rounded-xl border py-2 text-xs font-semibold transition ${
                      config.resolution === res
                        ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                        : 'border-white/[0.08] bg-white/[0.025] text-zinc-400 hover:text-white'
                    }`}
                  >
                    {res} {res === '1080p' ? 'Full HD' : 'Fast'}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Motion Options
              </div>
              {[
                { key: 'showRewindHook' as const, label: 'Opening Full-Year Hook & Rewind' },
                { key: 'cardTilt' as const, label: 'Playful Tilted Post Cards' },
                { key: 'showRecapCollage' as const, label: 'Polaroid Recap Collage Finale' },
                { key: 'enableAudio' as const, label: 'Synced Synth & Motion SFX Audio' },
              ].map((item) => (
                <label
                  key={item.key}
                  className="flex cursor-pointer items-center justify-between rounded-xl border border-white/[0.08] bg-white/[0.025] px-3 py-2.5 text-xs font-medium text-zinc-200"
                >
                  {item.label}
                  <input
                    type="checkbox"
                    checked={config[item.key]}
                    onChange={(e) => onChangeConfig({ [item.key]: e.target.checked })}
                    className="h-4 w-4 accent-emerald-400"
                  />
                </label>
              ))}
            </div>
          </div>
        )}

        {tab === 'csv' && (
          <div className="space-y-4">
            <p className="text-xs leading-relaxed text-zinc-400">
              100% free &amp; private full-year mode: drop your <span className="font-semibold text-zinc-200">X Data Archive</span> (<code className="text-emerald-300">tweets.js</code>) to scan <em>every single post</em> of the entire year, even for hyper-active accounts. Your archive stays local in your browser — we only look up live views &amp; HD thumbnails for the top 8 winning post IDs.
            </p>

            <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-emerald-400/45 bg-emerald-500/[0.06] p-6 text-center transition hover:bg-emerald-500/[0.11]">
              {archiveBusy ? (
                <Loader2 className="mb-2 h-7 w-7 animate-spin text-emerald-300" />
              ) : (
                <FileArchive className="mb-2 h-7 w-7 text-emerald-300" />
              )}
              <span className="text-sm font-semibold text-white">
                {archiveBusy ? 'Processing archive…' : 'Import X Archive (tweets.js)'}
              </span>
              <span className="mt-1 text-[11px] text-zinc-400">
                Select tweets.js (or multiple tweets-part*.js, account.js, follower.js)
              </span>
              <input
                type="file"
                multiple
                accept=".js,.json"
                className="hidden"
                disabled={archiveBusy}
                onChange={handleArchiveUpload}
              />
            </label>

            <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-white/20 bg-white/[0.025] p-6 text-center transition hover:border-emerald-400/35 hover:bg-white/[0.05]">
              <FileSpreadsheet className="mb-2 h-7 w-7 text-emerald-300" />
              <span className="text-sm font-semibold text-white">Upload X Analytics CSV</span>
              <span className="mt-1 text-[11px] text-zinc-400">
                Exact daily follower curve + total 2026 impressions
              </span>
              <input type="file" accept=".csv,text/csv" className="hidden" onChange={handleCsvUpload} />
            </label>

            <div className="rounded-xl border border-white/[0.08] bg-white/[0.025] p-3 text-[11px] leading-relaxed text-zinc-400">
              <div className="mb-1 font-semibold text-zinc-200">Where to get your free X Archive:</div>
              <ol className="list-decimal space-y-0.5 pl-4 text-[11px]">
                <li>On X: <strong>Settings → Your account → Download an archive of your data</strong></li>
                <li>Unzip it and open the <code className="text-emerald-300">data/</code> folder</li>
                <li>Upload <code className="text-emerald-300">tweets.js</code> (and optionally <code className="text-emerald-300">account.js</code> / <code className="text-emerald-300">follower.js</code>) here</li>
              </ol>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
