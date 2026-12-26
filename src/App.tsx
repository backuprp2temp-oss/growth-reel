import { FormEvent, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Loader2,
  PanelRightClose,
  PanelRightOpen,
  Redo2,
  Search,
  TrendingUp,
  Undo2,
  X,
} from 'lucide-react';
import { EditorDrawer } from './components/EditorDrawer';
import { HeroSearch } from './components/HeroSearch';
import { VideoStage } from './components/VideoStage';
import { cleanHandle } from './lib/handle';
import { ApiProfileResponse, createProjectFromProfile } from './lib/generator';
import { buildProjectFromImport, readImportFiles } from './lib/importer';
import { loadDraftFromDb, SavedDraft, saveDraftToDb } from './lib/persistence';
import { createSampleProject } from './lib/sampleProject';
import { useProjectHistory } from './lib/useHistory';
import { VideoConfig, VideoProjectData } from './types';

const DEFAULT_CONFIG: VideoConfig = {
  aspect: '16:9',
  resolution: '1080p',
  fps: 30,
  durationSec: 33,
  themeId: 'emerald',
  cardStyle: 'light',
  bgPattern: 'dots',
  curveStyle: 'smooth',
  showRewindHook: true,
  showRecapCollage: true,
  showAllMetrics: false,
  showSafeZone: false,
  cardTilt: true,
  enableAudio: true,
  audioPreset: 'synth',
  audioVolume: 0.75,
  outroCta: '',
  showWatermark: false,
};

function getSourceBadge(project: VideoProjectData): string {
  switch (project.source) {
    case 'archive':
      return `X Archive · ${project.dateRangeLabel}`;
    case 'csv':
      return `Analytics CSV · ${project.dateRangeLabel}`;
    case 'demo':
      return 'Sample Reel';
    case 'live-timeline':
      return `Live X · ${project.milestones.length} Posts (${project.dateRangeLabel})`;
    case 'live-profile':
    default:
      return 'Live X Profile';
  }
}

export default function App() {
  const history = useProjectHistory<VideoProjectData | null>(null);
  const project = history.state;

  const [config, setConfig] = useState<VideoConfig>(DEFAULT_CONFIG);
  const [loading, setLoading] = useState(false);
  const [loadingProgress, setLoadingProgress] = useState(0);
  const [loadingMessage, setLoadingMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [serverHasFfmpeg, setServerHasFfmpeg] = useState(false);
  const [quickHandle, setQuickHandle] = useState('');
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [selectedMilestoneId, setSelectedMilestoneId] = useState<string | null>(null);
  const [savedDraft, setSavedDraft] = useState<SavedDraft | null>(null);

  const [focusTimeReq, setFocusTimeReq] = useState<{ time: number; nonce: number } | null>(null);
  const [playSignal, setPlaySignal] = useState(0);
  const [muteSignal, setMuteSignal] = useState(0);
  const [restartSignal, setRestartSignal] = useState(0);
  const [seekDeltaReq, setSeekDeltaReq] = useState<{ delta: number; nonce: number } | null>(null);

  const activeEsRef = useRef<EventSource | null>(null);
  const scanTokenRef = useRef(0);

  // Check backend health & load IndexedDB draft summary
  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((j) => setServerHasFfmpeg(Boolean(j?.ffmpeg)))
      .catch(() => setServerHasFfmpeg(false));

    loadDraftFromDb().then((draft) => {
      if (draft) setSavedDraft(draft);
    });

    return () => {
      activeEsRef.current?.close();
    };
  }, []);

  // Keep top-bar handle synced when user edits username in Profile tab
  useEffect(() => {
    if (project?.username) {
      setQuickHandle(project.username);
    }
  }, [project?.username]);

  // Debounced autosave to IndexedDB
  useEffect(() => {
    if (!project) return;
    const timer = setTimeout(() => {
      saveDraftToDb(project, config);
    }, 900);
    return () => clearTimeout(timer);
  }, [project, config]);

  // Global keyboard shortcuts inside the studio
  useEffect(() => {
    if (!project) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditingText =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      // Undo / Redo even outside text inputs
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !isEditingText) {
        e.preventDefault();
        if (e.shiftKey) history.redo();
        else history.undo();
        return;
      }
      if (isEditingText) return;

      if (e.code === 'Space') {
        e.preventDefault();
        setPlaySignal((n) => n + 1);
      } else if (e.key.toLowerCase() === 'm') {
        setMuteSignal((n) => n + 1);
      } else if (e.key.toLowerCase() === 'r') {
        setRestartSignal((n) => n + 1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setSeekDeltaReq({ delta: e.shiftKey ? 3 : 1, nonce: Date.now() });
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setSeekDeltaReq({ delta: e.shiftKey ? -3 : -1, nonce: Date.now() });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [project, history]);

  const cancelActiveScan = () => {
    scanTokenRef.current += 1;
    if (activeEsRef.current) {
      activeEsRef.current.close();
      activeEsRef.current = null;
    }
    setLoading(false);
    setLoadingProgress(0);
    setLoadingMessage(null);
  };

  const generateForHandle = async (rawHandle: string) => {
    const cleaned = cleanHandle(rawHandle);
    if (!cleaned) {
      setError('Please enter a valid X username (letters, numbers, or underscores).');
      return;
    }

    // Cancel any in-flight scan to prevent stale responses overwriting newer requests
    cancelActiveScan();
    const myToken = scanTokenRef.current;

    setLoading(true);
    setLoadingProgress(6);
    setLoadingMessage(`Looking up @${cleaned} on X…`);
    setError(null);
    setQuickHandle(cleaned);

    try {
      let apiProfile: ApiProfileResponse | null = null;
      let streamFailedWithoutServerMsg = false;

      try {
        apiProfile = await new Promise<ApiProfileResponse>((resolve, reject) => {
          const es = new EventSource(`/api/profile/${encodeURIComponent(cleaned)}/stream`);
          activeEsRef.current = es;
          let finished = false;

          es.addEventListener('progress', (ev) => {
            if (myToken !== scanTokenRef.current) return;
            try {
              const p = JSON.parse((ev as MessageEvent).data);
              if (p?.message) setLoadingMessage(String(p.message));
              if (typeof p?.percent === 'number' && Number.isFinite(p.percent)) {
                setLoadingProgress((prev) => Math.max(prev, Math.min(100, p.percent)));
              }
            } catch {}
          });

          es.addEventListener('result', (ev) => {
            if (myToken !== scanTokenRef.current) return;
            finished = true;
            es.close();
            activeEsRef.current = null;
            try {
              setLoadingProgress(100);
              resolve(JSON.parse((ev as MessageEvent).data) as ApiProfileResponse);
            } catch {
              reject(new Error(`Invalid response received for @${cleaned}.`));
            }
          });

          es.addEventListener('error', (ev) => {
            if (finished || myToken !== scanTokenRef.current) return;
            finished = true;
            es.close();
            activeEsRef.current = null;
            const dataStr = (ev as MessageEvent)?.data;
            if (dataStr) {
              try {
                const errObj = JSON.parse(dataStr);
                reject(new Error(errObj?.error || `Could not load live X data for @${cleaned}.`));
                return;
              } catch {}
            }
            streamFailedWithoutServerMsg = true;
            reject(new Error('SSE_DISCONNECTED'));
          });
        });
      } catch (streamErr) {
        if (myToken !== scanTokenRef.current) return;
        if (!streamFailedWithoutServerMsg) throw streamErr;

        // Graceful fallback to standard JSON endpoint if a proxy/CDN buffers or drops SSE
        setLoadingMessage(`Fetching @${cleaned} via standard API…`);
        const res = await fetch(`/api/profile/${encodeURIComponent(cleaned)}`);
        const text = await res.text();
        let json: Record<string, unknown> | null = null;
        try {
          json = JSON.parse(text);
        } catch {
          json = null;
        }
        if (!res.ok || !json) {
          throw new Error(
            (json?.error as string) ||
              `Live API returned HTTP ${res.status} for @${cleaned}. Please retry.`
          );
        }
        setLoadingProgress(100);
        apiProfile = json as unknown as ApiProfileResponse;
      }

      if (apiProfile && myToken === scanTokenRef.current) {
        const nextProj = createProjectFromProfile(apiProfile);
        history.reset(nextProj);
        setSelectedMilestoneId(null);
      }
    } catch (err) {
      if (myToken === scanTokenRef.current) {
        setError(err instanceof Error ? err.message : `Could not fetch @${cleaned}. Please retry.`);
      }
    } finally {
      if (myToken === scanTokenRef.current) {
        setLoading(false);
        setLoadingProgress(0);
        setLoadingMessage(null);
      }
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

  const handleImportFiles = async (files: FileList | File[]) => {
    cancelActiveScan();
    setLoading(true);
    setError(null);
    setLoadingProgress(12);
    setLoadingMessage('Parsing your files locally in the browser…');

    try {
      const bundle = await readImportFiles(files);
      const result = await buildProjectFromImport({
        bundle,
        fallbackUsername: quickHandle || undefined,
        onProgress: (info) => {
          setLoadingProgress(info.percent);
          setLoadingMessage(info.message);
        },
      });
      if ('error' in result) {
        setError(result.error);
        return;
      }
      setLoadingProgress(100);
      setQuickHandle(result.project.username);
      history.reset(result.project);
      setSelectedMilestoneId(null);
    } catch {
      setError('Could not read the selected files. Please check they are valid tweets.js or CSV files.');
    } finally {
      setLoading(false);
      setLoadingProgress(0);
      setLoadingMessage(null);
    }
  };

  const handleOpenSample = () => {
    cancelActiveScan();
    setError(null);
    const sample = createSampleProject();
    setQuickHandle(sample.username);
    history.reset(sample);
    setSelectedMilestoneId(null);
  };

  const handleResumeDraft = () => {
    if (!savedDraft) return;
    setError(null);
    setConfig({ ...DEFAULT_CONFIG, ...savedDraft.config });
    history.reset(savedDraft.project);
    setQuickHandle(savedDraft.project.username);
  };

  if (!project) {
    return (
      <HeroSearch
        onGenerate={generateForHandle}
        onCancelScan={cancelActiveScan}
        onImportFiles={handleImportFiles}
        onOpenSample={handleOpenSample}
        onResumeDraft={savedDraft ? handleResumeDraft : undefined}
        draftUsername={savedDraft?.project?.username || null}
        loading={loading}
        loadingProgress={loadingProgress}
        loadingMessage={loadingMessage}
        error={error}
        serverHasFfmpeg={serverHasFfmpeg}
      />
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#0b0c0e] text-zinc-100 lg:h-screen lg:overflow-hidden">
      {/* Neutral Studio Top Bar */}
      <header className="z-30 flex h-[56px] shrink-0 items-center justify-between gap-3 border-b border-white/[0.09] bg-[#111316] px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => history.reset(null)}
            aria-label="Back to start"
            title="Back to start"
            className="studio-focus inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#181b20] text-zinc-300 transition hover:bg-white/10 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/12 bg-[#181b20]">
              <TrendingUp className="h-3.5 w-3.5 text-emerald-400" />
            </div>
            <span className="hidden text-sm font-bold tracking-tight text-white sm:inline">
              GrowthReel
            </span>
          </div>
          <span className="hidden truncate rounded-md border border-white/10 bg-[#181b20] px-2.5 py-0.5 text-[11px] font-medium text-zinc-300 md:inline">
            {getSourceBadge(project)}
          </span>
        </div>

        {/* Center/Right Controls */}
        <div className="flex items-center gap-2">
          {/* Undo / Redo */}
          <div className="hidden items-center gap-1 sm:flex">
            <button
              type="button"
              onClick={history.undo}
              disabled={!history.canUndo}
              aria-label="Undo"
              title="Undo (Ctrl+Z)"
              className="studio-focus inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-[#181b20] text-zinc-300 transition hover:bg-white/10 disabled:opacity-35"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={history.redo}
              disabled={!history.canRedo}
              aria-label="Redo"
              title="Redo (Ctrl+Shift+Z)"
              className="studio-focus inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-[#181b20] text-zinc-300 transition hover:bg-white/10 disabled:opacity-35"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Switch @username bar */}
          <form
            onSubmit={handleQuickSwitch}
            className="flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#0b0c0e] py-1 pl-2.5 pr-1"
          >
            <span className="text-xs font-bold text-zinc-400">@</span>
            <input
              type="text"
              value={quickHandle}
              onChange={(e) => setQuickHandle(e.target.value)}
              placeholder="username"
              spellCheck={false}
              aria-label="Switch X username"
              className="studio-focus w-24 bg-transparent text-xs font-medium text-white placeholder-zinc-500 sm:w-32"
            />
            <button
              type="submit"
              disabled={loading}
              className="studio-focus inline-flex h-7 items-center gap-1 rounded-md bg-white px-2.5 text-[11px] font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-50"
            >
              {loading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Search className="h-3 w-3" />}
              Go
            </button>
          </form>

          {/* Collapsible Inspector toggle */}
          <button
            type="button"
            onClick={() => setInspectorOpen((v) => !v)}
            aria-label={inspectorOpen ? 'Hide inspector panel' : 'Show inspector panel'}
            title={inspectorOpen ? 'Hide inspector' : 'Show inspector'}
            className="studio-focus hidden h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-[#181b20] px-2.5 text-xs font-medium text-zinc-200 transition hover:bg-white/10 lg:inline-flex"
          >
            {inspectorOpen ? (
              <PanelRightClose className="h-4 w-4" />
            ) : (
              <PanelRightOpen className="h-4 w-4" />
            )}
          </button>
        </div>
      </header>

      {loading && loadingMessage && (
        <div
          role="status"
          aria-live="polite"
          className="shrink-0 border-b border-white/10 bg-[#14171b] px-4 py-2"
        >
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 text-xs">
            <span className="truncate font-medium text-zinc-200">{loadingMessage}</span>
            <div className="flex shrink-0 items-center gap-2">
              <span className="font-mono-num font-bold text-white">
                {Math.round(loadingProgress)}%
              </span>
              <button
                type="button"
                onClick={cancelActiveScan}
                aria-label="Cancel scan"
                className="studio-focus rounded p-0.5 text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <div className="mx-auto mt-1.5 h-1 max-w-5xl overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-white transition-all duration-300 ease-out"
              style={{ width: `${Math.max(4, Math.min(100, loadingProgress))}%` }}
            />
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="shrink-0 border-b border-rose-500/25 bg-rose-950/45 px-4 py-2 text-center text-xs font-medium text-rose-200"
        >
          {error}
        </div>
      )}

      {/* Main studio workspace */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <main className="bg-studio-stage flex min-w-0 flex-1 items-center justify-center overflow-auto">
          <VideoStage
            data={project}
            config={config}
            serverHasFfmpeg={serverHasFfmpeg}
            onChangeConfig={patchConfig}
            onSelectMilestone={(id) => {
              setSelectedMilestoneId(id);
              setInspectorOpen(true);
            }}
            focusTimeRequest={focusTimeReq}
            activePlaySignal={playSignal}
            muteSignal={muteSignal}
            seekDeltaRequest={seekDeltaReq}
            restartSignal={restartSignal}
          />
        </main>

        {inspectorOpen && (
          <EditorDrawer
            data={project}
            config={config}
            onChangeData={(next) => history.set(next, true)}
            onChangeConfig={patchConfig}
            onFocusMilestone={(time) => setFocusTimeReq({ time, nonce: Date.now() })}
            selectedMilestoneId={selectedMilestoneId}
            onSelectMilestone={setSelectedMilestoneId}
          />
        )}
      </div>
    </div>
  );
}
