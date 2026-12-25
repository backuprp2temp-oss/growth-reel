import { FormEvent, useEffect, useState } from 'react';
import { ArrowLeft, Loader2, Search, TrendingUp } from 'lucide-react';
import { EditorDrawer } from './components/EditorDrawer';
import { HeroSearch } from './components/HeroSearch';
import { VideoStage } from './components/VideoStage';
import {
  extractAccountFromJs,
  extractFollowerCountFromJs,
  parseTweetsArchiveFiles,
} from './lib/archiveParser';
import {
  ApiProfileResponse,
  buildGrowthSeries,
  createProjectFromProfile,
  MONTHS,
  parseAnalyticsCsv,
  realPostToMilestone,
} from './lib/generator';
import { RealXPost, VideoConfig, VideoProjectData } from './types';

const DEFAULT_CONFIG: VideoConfig = {
  aspect: '16:9',
  resolution: '1080p',
  durationSec: 33,
  themeId: 'emerald',
  showRewindHook: true,
  enableAudio: true,
  cardTilt: true,
  showRecapCollage: true,
};

export default function App() {
  const [project, setProject] = useState<VideoProjectData | null>(null);
  const [config, setConfig] = useState<VideoConfig>(DEFAULT_CONFIG);
  const [loading, setLoading] = useState(false);
  const [loadingProgress, setLoadingProgress] = useState(0);
  const [loadingMessage, setLoadingMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [serverHasFfmpeg, setServerHasFfmpeg] = useState(false);
  const [quickHandle, setQuickHandle] = useState('');
  const [focusTimeReq, setFocusTimeReq] = useState<{ time: number; nonce: number } | null>(null);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((j) => setServerHasFfmpeg(Boolean(j?.ffmpeg)))
      .catch(() => setServerHasFfmpeg(false));
  }, []);

  const generateForHandle = async (rawHandle: string) => {
    const cleaned = rawHandle
      .trim()
      .replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i, '')
      .replace(/^@+/, '')
      .split(/[/?#]/)[0]
      .replace(/[^a-zA-Z0-9_]/g, '')
      .slice(0, 15);

    if (!cleaned) {
      setError('Please enter a valid X username (letters, numbers, or underscores).');
      return;
    }

    setLoading(true);
    setLoadingProgress(6);
    setLoadingMessage(`Looking up @${cleaned} on X…`);
    setError(null);
    setQuickHandle(cleaned);

    try {
      await new Promise<void>((resolve, reject) => {
        const es = new EventSource(`/api/profile/${encodeURIComponent(cleaned)}/stream`);
        let finished = false;

        es.addEventListener('progress', (ev) => {
          try {
            const p = JSON.parse((ev as MessageEvent).data);
            if (p?.message) setLoadingMessage(String(p.message));
            if (typeof p?.percent === 'number' && Number.isFinite(p.percent)) {
              setLoadingProgress((prev) => Math.max(prev, Math.min(100, p.percent)));
            }
          } catch {}
        });

        es.addEventListener('result', (ev) => {
          finished = true;
          es.close();
          try {
            setLoadingProgress(100);
            const apiProfile = JSON.parse((ev as MessageEvent).data) as ApiProfileResponse;
            setProject(createProjectFromProfile(apiProfile));
            resolve();
          } catch {
            reject(new Error(`Invalid response received for @${cleaned}.`));
          }
        });

        es.addEventListener('error', (ev) => {
          if (finished) return;
          finished = true;
          es.close();
          const dataStr = (ev as MessageEvent)?.data;
          if (dataStr) {
            try {
              const errObj = JSON.parse(dataStr);
              reject(new Error(errObj?.error || `Could not load live X data for @${cleaned}.`));
              return;
            } catch {}
          }
          reject(new Error(`Lost connection while scanning @${cleaned}. Please retry.`));
        });
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : `Could not fetch @${cleaned}. Please retry.`);
    } finally {
      setLoading(false);
      setLoadingProgress(0);
      setLoadingMessage(null);
    }
  };

  const handleQuickSwitch = (e: FormEvent) => {
    e.preventDefault();
    if (!quickHandle.trim()) return;
    generateForHandle(quickHandle);
  };

  const patchConfig = (patch: Partial<VideoConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  };

  const handleImportFiles = async (files: FileList) => {
    setLoading(true);
    setError(null);
    setLoadingProgress(12);
    setLoadingMessage('Parsing your files locally in the browser…');

    try {
      const tweetTexts: string[] = [];
      let accountInfo: { username?: string; displayName?: string } | null = null;
      let followerCount: number | null = null;
      let csvData: ReturnType<typeof parseAnalyticsCsv> = null;

      for (const file of Array.from(files)) {
        const text = await file.text();
        const name = file.name.toLowerCase();
        if (name.endsWith('.csv')) {
          csvData = parseAnalyticsCsv(text) || csvData;
        } else if (name.includes('account')) {
          accountInfo = extractAccountFromJs(text) || accountInfo;
        } else if (name.includes('follower')) {
          followerCount = extractFollowerCountFromJs(text) ?? followerCount;
        } else {
          tweetTexts.push(text);
        }
      }

      const username = accountInfo?.username || quickHandle || 'creator';
      const parsed = tweetTexts.length > 0 ? parseTweetsArchiveFiles(tweetTexts, 2026, username) : null;

      if (!parsed && !csvData) {
        setError('Could not parse those files. Upload tweets.js from your X Archive or an X Analytics CSV.');
        return;
      }

      let liveAvatar = `/api/avatar/${encodeURIComponent(username)}`;
      let liveFollowers = followerCount ?? csvData?.endFollowers ?? 0;
      let displayName = accountInfo?.displayName || username;

      // Try enriching top archive winners with real live views & HD media (free, ~8 IDs only!)
      let enrichedMap: Record<string, RealXPost> = {};
      if (parsed && parsed.rawTweetIds.length > 0) {
        setLoadingProgress(48);
        setLoadingMessage(`Found ${parsed.totalTweetsInYear.toLocaleString()} posts in ${parsed.selectedYear}! Fetching live views & HD media for top ${parsed.selectedPosts.length} winners…`);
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
        } catch {}
      }

      // If user only uploaded account.js/tweets.js without follower.js/CSV, try fetching live follower count
      if (liveFollowers === 0 && username !== 'creator') {
        setLoadingProgress(82);
        setLoadingMessage(`Loading live profile & avatar for @${username}…`);
        try {
          const pr = await fetch(`/api/profile/${encodeURIComponent(username)}`);
          if (pr.ok) {
            const pj = await pr.json();
            liveFollowers = pj.followers || 0;
            displayName = pj.displayName || displayName;
            liveAvatar = pj.avatarUrl || liveAvatar;
          }
        } catch {}
      }

      const mergedPosts = parsed
        ? parsed.selectedPosts.map((p) => (enrichedMap[p.id] ? { ...p, ...enrichedMap[p.id] } : p))
        : [];
      const maxViews = Math.max(1, ...mergedPosts.map((p) => p.views || p.likes || 0));
      const minTs = mergedPosts[0]?.timestamp ?? Date.now();
      const maxTs = mergedPosts[mergedPosts.length - 1]?.timestamp ?? Date.now();
      const spanMs = Math.max(1, maxTs - minTs);

      const milestones = mergedPosts.map((p, idx) => {
        const rawPos = mergedPosts.length <= 1 ? 0.5 : (p.timestamp - minTs) / spanMs;
        const evenPos = mergedPosts.length <= 1 ? 0.5 : idx / (mergedPosts.length - 1);
        const blended = Math.min(0.92, Math.max(0.055, 0.055 + (rawPos * 0.55 + evenPos * 0.45) * 0.865));
        return realPostToMilestone(p, blended, idx, maxViews);
      });

      const summedViews = mergedPosts.reduce((sum, p) => sum + (p.views || 0), 0);
      const endFollowers = csvData?.endFollowers ?? Math.max(1, liveFollowers);
      const startFollowers = csvData?.startFollowers ?? Math.max(0, Math.round(endFollowers * 0.65));

      const nextProject: VideoProjectData = {
        username,
        displayName,
        avatarUrl: liveAvatar,
        verified: true,
        startFollowers,
        endFollowers,
        totalViews: csvData?.totalViews ?? (summedViews > 0 ? summedViews : 0),
        totalViewsLabel: csvData?.totalViews
          ? 'views in one year'
          : parsed
          ? `views across top ${mergedPosts.length} of ${parsed.totalTweetsInYear.toLocaleString()} posts`
          : 'views across period',
        axisLabels: MONTHS,
        dateRangeLabel: parsed?.dateRangeLabel || 'Full Year 2026',
        yearLabel: String(parsed?.selectedYear || 2026),
        subtitleLabel: 'followers',
        series: csvData?.series ?? buildGrowthSeries(milestones, `${username}-import`),
        milestones,
        availablePosts: parsed?.availablePosts || [],
        source: 'csv',
        sourceNote: parsed
          ? `Imported ${parsed.totalTweetsInYear.toLocaleString()} real ${parsed.selectedYear} posts from your X Archive (${parsed.dateRangeLabel}) with ${Object.keys(enrichedMap).length}/${mergedPosts.length} top winners enriched with live X views & HD media.`
          : `Imported ${csvData?.rowCount || 0} real daily rows from your X Analytics CSV.`,
      };

      setLoadingProgress(100);
      setQuickHandle(username);
      setProject(nextProject);
    } catch {
      setError('Could not read the selected files. Please check they are valid tweets.js or CSV files.');
    } finally {
      setLoading(false);
      setLoadingProgress(0);
      setLoadingMessage(null);
    }
  };

  if (!project) {
    return (
      <HeroSearch
        onGenerate={generateForHandle}
        onImportFiles={handleImportFiles}
        loading={loading}
        loadingProgress={loadingProgress}
        loadingMessage={loadingMessage}
        error={error}
      />
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#040806] text-white">
      {/* Studio Top Bar */}
      <header className="sticky top-0 z-30 flex h-[57px] items-center justify-between gap-3 border-b border-white/[0.08] bg-[#060c08]/95 px-4 backdrop-blur-xl">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setProject(null)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-zinc-300 transition hover:bg-white/10 hover:text-white"
            title="Back to start"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/15 ring-1 ring-emerald-400/35">
              <TrendingUp className="h-4 w-4 text-emerald-300" />
            </div>
            <span className="hidden text-sm font-bold tracking-tight sm:inline">GrowthReel</span>
          </div>
          <span className="hidden rounded-full border border-emerald-400/20 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300 md:inline">
            {project.source === 'csv'
              ? 'Custom CSV Data'
              : project.source === 'live-timeline'
              ? `Live X · ${project.milestones.length} Real Posts (${project.dateRangeLabel})`
              : 'Live X Profile'}
          </span>
        </div>

        {/* Switch @username bar */}
        <form
          onSubmit={handleQuickSwitch}
          className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] py-1 pl-3 pr-1.5"
        >
          <span className="text-xs font-bold text-emerald-400">@</span>
          <input
            type="text"
            value={quickHandle}
            onChange={(e) => setQuickHandle(e.target.value)}
            placeholder="username"
            spellCheck={false}
            className="w-28 bg-transparent text-xs font-medium text-white placeholder-zinc-500 outline-none sm:w-36"
          />
          <button
            type="submit"
            disabled={loading}
            className="inline-flex h-7 items-center gap-1 rounded-full bg-emerald-400 px-3 text-[11px] font-bold text-zinc-950 hover:bg-emerald-300 disabled:opacity-50"
          >
            {loading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Search className="h-3 w-3" />}
            Go
          </button>
        </form>
      </header>

      {loading && loadingMessage && (
        <div className="border-b border-emerald-400/20 bg-emerald-950/55 px-4 py-2">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 text-xs">
            <span className="truncate font-medium text-emerald-200">{loadingMessage}</span>
            <span className="shrink-0 font-mono-num font-bold text-emerald-300">
              {Math.round(loadingProgress)}%
            </span>
          </div>
          <div className="mx-auto mt-1.5 h-1.5 max-w-5xl overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-emerald-300 to-teal-200 shadow-[0_0_12px_rgba(52,211,153,0.6)] transition-all duration-300 ease-out"
              style={{ width: `${Math.max(4, Math.min(100, loadingProgress))}%` }}
            />
          </div>
        </div>
      )}

      {error && (
        <div className="border-b border-rose-500/25 bg-rose-950/50 px-4 py-2 text-center text-xs font-medium text-rose-200">
          {error}
        </div>
      )}

      {/* Main workspace */}
      <div className="flex flex-1 flex-col lg:flex-row">
        <main className="flex flex-1 items-center justify-center overflow-auto bg-[#040806] bg-emerald-dots">
          <VideoStage
            data={project}
            config={config}
            serverHasFfmpeg={serverHasFfmpeg}
            onChangeConfig={patchConfig}
            focusTimeRequest={focusTimeReq}
          />
        </main>

        <EditorDrawer
          data={project}
          config={config}
          onChangeData={setProject}
          onChangeConfig={patchConfig}
          onFocusMilestone={(time) => setFocusTimeReq({ time, nonce: Date.now() })}
        />
      </div>
    </div>
  );
}
