import { ChangeEvent, FormEvent, useState } from 'react';
import { ArrowRight, FileArchive, Loader2, Sparkles, TrendingUp, Upload, Video } from 'lucide-react';

interface HeroSearchProps {
  onGenerate: (username: string) => void;
  onImportFiles: (files: FileList) => void;
  loading: boolean;
  loadingProgress?: number;
  loadingMessage?: string | null;
  error: string | null;
}

const SAMPLE_HANDLES = ['levelsio', 'vercel', 'rauchg', 'openai'];

export function HeroSearch({
  onGenerate,
  onImportFiles,
  loading,
  loadingProgress = 0,
  loadingMessage,
  error,
}: HeroSearchProps) {
  const [input, setInput] = useState('');

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      onImportFiles(e.target.files);
      e.target.value = '';
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = input.trim();
    if (!cleaned) return;
    onGenerate(cleaned);
  };

  return (
    <div className="relative min-h-screen w-full overflow-hidden bg-[#040806] text-white">
      {/* Emerald dot matrix + radial ambient light */}
      <div className="pointer-events-none absolute inset-0 bg-emerald-dots opacity-85" />
      <div
        className="pointer-events-none absolute left-1/2 top-[42%] h-[680px] w-[960px] -translate-x-1/2 -translate-y-1/2 rounded-full blur-[130px]"
        style={{
          background:
            'radial-gradient(circle, rgba(34, 229, 139, 0.16) 0%, rgba(16, 185, 129, 0.05) 45%, transparent 72%)',
        }}
      />

      {/* Decorative glowing curve silhouette across lower viewport */}
      <svg
        viewBox="0 0 1440 360"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[34vh] w-full opacity-45"
      >
        <defs>
          <linearGradient id="heroArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#22e58b" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#040806" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="heroLine" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#10b981" stopOpacity="0.3" />
            <stop offset="55%" stopColor="#22e58b" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#99f6c8" stopOpacity="1" />
          </linearGradient>
        </defs>
        <path
          d="M0 330 L95 316 L160 280 L250 264 L390 250 L490 218 L575 186 L740 165 L860 112 L1030 88 L1190 66 L1360 44 L1440 30 L1440 360 L0 360 Z"
          fill="url(#heroArea)"
        />
        <path
          d="M0 330 L95 316 L160 280 L250 264 L390 250 L490 218 L575 186 L740 165 L860 112 L1030 88 L1190 66 L1360 44 L1440 30"
          fill="none"
          stroke="url(#heroLine)"
          strokeWidth="4"
          strokeLinecap="round"
        />
        {[
          [160, 280],
          [250, 264],
          [575, 186],
          [860, 112],
          [1190, 66],
        ].map(([cx, cy], idx) => (
          <g key={idx}>
            <circle cx={cx} cy={cy} r="10" fill="#040806" />
            <circle cx={cx} cy={cy} r="6.5" fill="#ffffff" />
          </g>
        ))}
        <circle cx="1430" cy="32" r="14" fill="#22e58b" fillOpacity="0.28" />
        <circle cx="1430" cy="32" r="6" fill="#ffffff" />
      </svg>

      {/* Top minimal bar */}
      <header className="relative z-10 mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 ring-1 ring-emerald-400/35">
            <TrendingUp className="h-5 w-5 text-emerald-300" />
          </div>
          <span className="text-lg font-bold tracking-tight text-white">GrowthReel</span>
        </div>
        <div className="hidden items-center gap-2 rounded-full border border-emerald-500/20 bg-emerald-950/40 px-3.5 py-1.5 text-xs font-medium text-emerald-200 sm:flex">
          <Video className="h-3.5 w-3.5" />
          1080p MP4 &amp; WebM Studio
        </div>
      </header>

      {/* Main centered prompt */}
      <main className="relative z-10 mx-auto flex max-w-3xl flex-col items-center px-6 pt-16 text-center sm:pt-24">
        <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-4 py-1.5 text-xs font-semibold tracking-wide text-emerald-300 backdrop-blur">
          <Sparkles className="h-3.5 w-3.5" />
          Cinematic X Year-in-Review Generator
        </div>

        <h1 className="text-4xl font-extrabold leading-[1.06] tracking-tight text-white sm:text-6xl">
          Turn your X growth into a{' '}
          <span className="bg-gradient-to-r from-emerald-300 via-emerald-400 to-teal-200 bg-clip-text text-transparent">
            viral motion video.
          </span>
        </h1>

        <p className="mt-5 max-w-xl text-base leading-relaxed text-zinc-400 sm:text-lg">
          Enter any X handle to generate an animated emerald follower curve with floating viral
          post cards, rolling counters, synced sound effects, and a Polaroid recap finale.
        </p>

        {/* Username Input Pill */}
        <form
          onSubmit={handleSubmit}
          className="mt-9 flex w-full max-w-xl flex-col gap-3 rounded-2xl border border-emerald-400/25 bg-[#0a130e]/90 p-2 shadow-[0_0_60px_rgba(16,185,129,0.16)] backdrop-blur-xl sm:flex-row sm:items-center sm:rounded-full"
        >
          <div className="flex flex-1 items-center gap-2 px-4 py-2.5 sm:py-1">
            <span className="text-xl font-bold text-emerald-400">@</span>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="levelsio"
              autoFocus
              spellCheck={false}
              className="w-full bg-transparent text-lg font-medium text-white placeholder-zinc-500 outline-none"
              aria-label="X username"
            />
          </div>
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-400 px-6 text-sm font-bold text-zinc-950 transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-50 sm:rounded-full"
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Generating…
              </>
            ) : (
              <>
                Generate Video
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </form>

        {loading && (
          <div className="mt-4 w-full max-w-xl rounded-2xl border border-emerald-400/20 bg-[#08120c]/90 px-4 py-3 text-left backdrop-blur">
            <div className="mb-2 flex items-center justify-between gap-3 text-xs">
              <span className="truncate font-medium text-emerald-200">
                {loadingMessage || 'Scanning full year of real posts & metrics from X…'}
              </span>
              <span className="shrink-0 font-mono-num font-bold text-emerald-300">
                {Math.round(loadingProgress)}%
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-500 via-emerald-300 to-teal-200 shadow-[0_0_14px_rgba(52,211,153,0.65)] transition-all duration-300 ease-out"
                style={{ width: `${Math.max(4, Math.min(100, loadingProgress))}%` }}
              />
            </div>
          </div>
        )}

        {error && (
          <p className="mt-3 text-sm font-medium text-rose-400">{error}</p>
        )}

        {/* Quick try pills */}
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2 text-xs text-zinc-400">
          <span>Try an example:</span>
          {SAMPLE_HANDLES.map((handle) => (
            <button
              key={handle}
              type="button"
              onClick={() => onGenerate(handle)}
              disabled={loading}
              className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 font-medium text-zinc-200 transition hover:border-emerald-400/40 hover:bg-emerald-500/10 hover:text-emerald-200 disabled:opacity-50"
            >
              @{handle}
            </button>
          ))}
        </div>

        {/* Free full-year X Archive import shortcut */}
        <div className="mt-4">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-emerald-400/20 bg-emerald-500/[0.07] px-4 py-1.5 text-xs font-medium text-emerald-200 transition hover:border-emerald-400/45 hover:bg-emerald-500/15">
            <FileArchive className="h-3.5 w-3.5" />
            <span>Have a huge account? Import free X Archive (<code className="font-mono">tweets.js</code>) or Analytics CSV</span>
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

        {/* 3 terse capability badges */}
        <div className="mt-14 grid w-full max-w-2xl grid-cols-1 gap-3 text-left sm:grid-cols-3">
          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4 backdrop-blur">
            <TrendingUp className="mb-2 h-4 w-4 text-emerald-400" />
            <div className="text-sm font-semibold text-white">Auto-Zooming Curve</div>
            <p className="mt-1 text-xs text-zinc-400">
              Follows every viral jump and pauses with tilted white X post cards.
            </p>
          </div>
          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4 backdrop-blur">
            <Upload className="mb-2 h-4 w-4 text-emerald-400" />
            <div className="text-sm font-semibold text-white">Real CSV or Editable</div>
            <p className="mt-1 text-xs text-zinc-400">
              Upload X Analytics CSV, paste post URLs, or upload screenshots live.
            </p>
          </div>
          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4 backdrop-blur">
            <Video className="mb-2 h-4 w-4 text-emerald-400" />
            <div className="text-sm font-semibold text-white">16:9 &amp; 9:16 Export</div>
            <p className="mt-1 text-xs text-zinc-400">
              Download HD MP4 or WebM with optional synced motion SFX audio.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
