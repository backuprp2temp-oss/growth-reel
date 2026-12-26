import { ChangeEvent, DragEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  FileArchive,
  History,
  Loader2,
  Play,
  TrendingUp,
  X,
} from 'lucide-react';
import { createSampleProject } from '../lib/sampleProject';
import { THEME_LIST } from '../lib/themes';
import { buildTimelinePlan, VideoRenderer } from '../lib/videoEngine';
import { ThemeId, VideoConfig } from '../types';

interface HeroSearchProps {
  onGenerate: (username: string) => void;
  onCancelScan?: () => void;
  onImportFiles: (files: FileList | File[]) => void;
  onOpenSample: () => void;
  onResumeDraft?: () => void;
  draftUsername?: string | null;
  loading: boolean;
  loadingProgress?: number;
  loadingMessage?: string | null;
  error: string | null;
  serverHasFfmpeg?: boolean;
}

const SAMPLE_HANDLES = ['levelsio', 'vercel', 'rauchg', 'openai'];

export function HeroSearch({
  onGenerate,
  onCancelScan,
  onImportFiles,
  onOpenSample,
  onResumeDraft,
  draftUsername,
  loading,
  loadingProgress = 0,
  loadingMessage,
  error,
  serverHasFfmpeg = false,
}: HeroSearchProps) {
  const [input, setInput] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [previewTheme, setPreviewTheme] = useState<ThemeId>('emerald');
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const sampleData = useMemo(() => createSampleProject(), []);
  const previewConfig = useMemo<VideoConfig>(
    () => ({
      aspect: '16:9',
      resolution: '720p',
      fps: 30,
      durationSec: 25,
      themeId: previewTheme,
      cardStyle: previewTheme === 'paper' ? 'light' : 'light',
      bgPattern: previewTheme === 'paper' ? 'grid' : 'dots',
      curveStyle: 'smooth',
      showRewindHook: false,
      showRecapCollage: true,
      showAllMetrics: false,
      showSafeZone: false,
      cardTilt: true,
      enableAudio: false,
      audioPreset: 'silent',
      audioVolume: 0,
      outroCta: '',
      showWatermark: false,
    }),
    [previewTheme]
  );

  // Live miniature canvas preview loop on the landing page
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const renderer = new VideoRenderer();
    renderer.preloadAssets(sampleData);
    const plan = buildTimelinePlan(sampleData, previewConfig);

    if (prefersReduced) {
      renderer.renderFrame(ctx, canvas.width, canvas.height, sampleData, previewConfig, plan, plan.duration - 0.2);
      return;
    }

    let rafId = 0;
    let startMs = performance.now();
    // Start straight into an engaging milestone draw moment
    const initialOffset = Math.min(plan.duration - 1, plan.drawStart + 4.8);

    const tick = (now: number) => {
      const elapsed = ((now - startMs) / 1000 + initialOffset) % plan.duration;
      renderer.renderFrame(ctx, canvas.width, canvas.height, sampleData, previewConfig, plan, elapsed);
      rafId = requestAnimationFrame(tick);
    };

    document.fonts?.ready.then(() => {
      startMs = performance.now();
    });
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [sampleData, previewConfig]);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onImportFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (loading || !e.dataTransfer.files?.length) return;
    onImportFiles(e.dataTransfer.files);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = input.trim();
    if (!cleaned) return;
    onGenerate(cleaned);
  };

  return (
    <div
      className="relative min-h-screen w-full overflow-x-hidden bg-[#0b0c0e] text-zinc-100"
      onDragOver={(e) => {
        e.preventDefault();
        if (!isDragging) setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragging(false);
      }}
      onDrop={handleDrop}
    >
      {/* Subtle neutral dot background */}
      <div className="pointer-events-none fixed inset-0 bg-studio-stage opacity-80" />

      {/* Drag-and-drop overlay */}
      {isDragging && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-6 backdrop-blur-sm">
          <div className="flex flex-col items-center rounded-2xl border border-dashed border-white/50 bg-[#111316] px-10 py-12 text-center shadow-2xl">
            <FileArchive className="mb-3 h-10 w-10 text-zinc-100" />
            <div className="text-lg font-semibold text-white">Drop X Archive or Analytics CSV</div>
            <p className="mt-1 text-sm text-zinc-400">
              Processed locally in your browser — tweets.js, account.js, follower.js, or .csv
            </p>
          </div>
        </div>
      )}

      {/* Minimal top header */}
      <header className="relative z-10 mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-[#14171b]">
            <TrendingUp className="h-4 w-4 text-emerald-400" />
          </div>
          <span className="text-base font-bold tracking-tight text-white">GrowthReel</span>
        </div>

        <div className="flex items-center gap-2.5">
          {draftUsername && onResumeDraft && (
            <button
              type="button"
              onClick={onResumeDraft}
              className="studio-focus inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#14171b] px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/10"
            >
              <History className="h-3.5 w-3.5" />
              Resume @{draftUsername}
            </button>
          )}
          <span className="hidden rounded-lg border border-white/10 bg-[#111316] px-3 py-1.5 text-xs font-medium text-zinc-400 sm:inline">
            {serverHasFfmpeg ? '1080p60 MP4 · FFmpeg Ready' : '1080p60 Studio · Browser Export'}
          </span>
        </div>
      </header>

      {/* Main split hero: focused prompt left + live rendered preview right */}
      <main className="relative z-10 mx-auto grid max-w-6xl grid-cols-1 items-center gap-10 px-6 pb-16 pt-8 lg:grid-cols-12 lg:gap-12 lg:pt-14">
        <div className="lg:col-span-5">
          <h1 className="text-4xl font-extrabold leading-[1.06] tracking-[-0.03em] text-white sm:text-5xl">
            Turn your X growth into a clean motion video.
          </h1>

          <p className="mt-4 max-w-[54ch] text-base leading-relaxed text-zinc-400">
            Enter an X handle or drop your Archive export to render an animated follower curve
            with real post cards, rolling metrics, synced sound effects, and a Polaroid recap.
          </p>

          {/* Handle form */}
          <form
            onSubmit={handleSubmit}
            className="mt-7 flex flex-col gap-2 rounded-xl border border-white/12 bg-[#111316] p-1.5 shadow-[0_14px_40px_rgba(0,0,0,0.45)] sm:flex-row sm:items-center"
          >
            <div className="flex flex-1 items-center gap-1.5 px-3 py-2 sm:py-1">
              <span className="text-base font-bold text-zinc-400">@</span>
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="levelsio"
                autoFocus
                spellCheck={false}
                className="studio-focus w-full bg-transparent text-base font-medium text-white placeholder-zinc-500"
                aria-label="X username"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="studio-focus inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-white px-4 text-sm font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Scanning…
                </>
              ) : (
                <>
                  Generate
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </form>

          {/* Live scan progress */}
          {loading && (
            <div
              role="status"
              aria-live="polite"
              className="mt-3 rounded-xl border border-white/12 bg-[#111316] px-4 py-3"
            >
              <div className="mb-2 flex items-center justify-between gap-3 text-xs">
                <span className="truncate font-medium text-zinc-200">
                  {loadingMessage || 'Scanning posts & metrics from X…'}
                </span>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="font-mono-num font-semibold text-zinc-100">
                    {Math.round(loadingProgress)}%
                  </span>
                  {onCancelScan && (
                    <button
                      type="button"
                      onClick={onCancelScan}
                      aria-label="Cancel scan"
                      className="studio-focus rounded p-0.5 text-zinc-400 hover:bg-white/10 hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-white transition-all duration-300 ease-out"
                  style={{ width: `${Math.max(4, Math.min(100, loadingProgress))}%` }}
                />
              </div>
            </div>
          )}

          {error && (
            <p role="alert" className="mt-3 text-sm font-medium text-rose-400">
              {error}
            </p>
          )}

          {/* Quick examples & offline sample */}
          <div className="mt-5 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
            <span>Try live:</span>
            {SAMPLE_HANDLES.map((handle) => (
              <button
                key={handle}
                type="button"
                onClick={() => onGenerate(handle)}
                disabled={loading}
                className="studio-focus rounded-md border border-white/10 bg-[#14171b] px-2.5 py-1 font-medium text-zinc-200 transition hover:border-white/25 hover:bg-white/10 disabled:opacity-45"
              >
                @{handle}
              </button>
            ))}
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-white/[0.08] pt-5">
            <button
              type="button"
              onClick={onOpenSample}
              disabled={loading}
              className="studio-focus inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#181b20] px-3.5 py-2 text-xs font-semibold text-zinc-100 transition hover:bg-white/12 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              Open Sample Reel
            </button>

            <label className="studio-focus inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/10 bg-[#111316] px-3.5 py-2 text-xs font-medium text-zinc-300 transition hover:border-white/25 hover:text-white">
              <FileArchive className="h-3.5 w-3.5" />
              Import Archive / CSV
              <input
                type="file"
                multiple
                accept=".js,.json,.csv,text/csv,application/javascript"
                className="hidden"
                disabled={loading}
                onChange={handleFileChange}
              />
            </label>
          </div>
          <p className="mt-2.5 text-xs text-zinc-400">
            Drop <code className="font-mono text-zinc-300">tweets.js</code> or an X Analytics CSV anywhere on this page — parsed privately in your browser.
          </p>
        </div>

        {/* Live rendered miniature studio reel preview */}
        <div className="lg:col-span-7">
          <div className="overflow-hidden rounded-2xl border border-white/12 bg-[#111316] shadow-[0_24px_80px_rgba(0,0,0,0.65)]">
            <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-2.5">
              <span className="text-xs font-medium text-zinc-400">Live canvas preview</span>
              <div className="flex items-center gap-1.5" role="group" aria-label="Preview theme">
                {THEME_LIST.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setPreviewTheme(t.id)}
                    aria-label={`Preview ${t.name} theme`}
                    title={t.name}
                    className={`studio-focus h-4 w-4 rounded-full border transition ${
                      previewTheme === t.id
                        ? 'scale-115 border-white ring-2 ring-white/30'
                        : 'border-white/20 opacity-70 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: t.swatch }}
                  />
                ))}
              </div>
            </div>
            <div className="aspect-video w-full bg-black">
              <canvas
                ref={previewCanvasRef}
                width={960}
                height={540}
                className="h-full w-full cursor-pointer object-contain"
                onClick={onOpenSample}
                title="Click to open interactive editor"
                aria-label="Live preview animation of GrowthReel sample video"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] px-4 py-2.5 text-xs text-zinc-400">
              <span>16:9 · 9:16 · 1:1 · 4:5</span>
              <span>7 Themes · 3 Card Styles · Synced SFX</span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
