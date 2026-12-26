import { THEME_LIST } from '../../lib/themes';
import { AudioPreset, BgPattern, CardStyle, CurveStyle, VideoConfig } from '../../types';

interface StyleTabProps {
  config: VideoConfig;
  onChangeConfig: (patch: Partial<VideoConfig>) => void;
}

const CARD_STYLES: Array<{ id: CardStyle; label: string }> = [
  { id: 'light', label: 'Light X' },
  { id: 'dark', label: 'Dark X' },
  { id: 'glass', label: 'Glass' },
];

const BG_PATTERNS: Array<{ id: BgPattern; label: string }> = [
  { id: 'dots', label: 'Dots' },
  { id: 'grid', label: 'Grid' },
  { id: 'clean', label: 'Clean' },
  { id: 'grain', label: 'Grain' },
];

const AUDIO_PRESETS: Array<{ id: AudioPreset; label: string }> = [
  { id: 'synth', label: 'Synth' },
  { id: 'minimal', label: 'Minimal' },
  { id: 'silent', label: 'Off' },
];

export function StyleTab({ config, onChangeConfig }: StyleTabProps) {
  return (
    <div className="space-y-5">
      {/* 7 Themes */}
      <div>
        <div className="mb-2 text-xs font-semibold text-zinc-400">Theme</div>
        <div className="grid grid-cols-2 gap-1.5">
          {THEME_LIST.map((theme, idx) => (
            <button
              key={theme.id}
              type="button"
              onClick={() => onChangeConfig({ themeId: theme.id })}
              className={`studio-focus flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs font-medium transition ${
                THEME_LIST.length % 2 === 1 && idx === THEME_LIST.length - 1 ? 'col-span-2' : ''
              } ${
                config.themeId === theme.id
                  ? 'border-white/45 bg-white/12 text-white'
                  : 'border-white/[0.08] bg-[#14171b] text-zinc-300 hover:border-white/20 hover:text-white'
              }`}
            >
              <span
                className="h-3.5 w-3.5 shrink-0 rounded-full border border-white/25"
                style={{ backgroundColor: theme.isLight ? '#f4f5f2' : theme.swatch }}
              />
              <span className="truncate">{theme.name}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Card Style */}
      <div>
        <div className="mb-2 text-xs font-semibold text-zinc-400">Post card appearance</div>
        <div className="grid grid-cols-3 gap-1.5">
          {CARD_STYLES.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChangeConfig({ cardStyle: opt.id })}
              className={`studio-focus rounded-lg border py-1.5 text-xs font-medium transition ${
                config.cardStyle === opt.id
                  ? 'border-white/45 bg-white/12 text-white'
                  : 'border-white/[0.08] bg-[#14171b] text-zinc-400 hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Background Pattern */}
      <div>
        <div className="mb-2 text-xs font-semibold text-zinc-400">Background texture</div>
        <div className="grid grid-cols-4 gap-1.5">
          {BG_PATTERNS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChangeConfig({ bgPattern: opt.id })}
              className={`studio-focus rounded-lg border py-1.5 text-xs font-medium transition ${
                config.bgPattern === opt.id
                  ? 'border-white/45 bg-white/12 text-white'
                  : 'border-white/[0.08] bg-[#14171b] text-zinc-400 hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Curve Style */}
      <div>
        <div className="mb-2 text-xs font-semibold text-zinc-400">Curve interpolation</div>
        <div className="grid grid-cols-2 gap-1.5">
          {([
            { id: 'smooth', label: 'Smooth Spline' },
            { id: 'crisp', label: 'Crisp Linear' },
          ] as Array<{ id: CurveStyle; label: string }>).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChangeConfig({ curveStyle: opt.id })}
              className={`studio-focus rounded-lg border py-1.5 text-xs font-medium transition ${
                config.curveStyle === opt.id
                  ? 'border-white/45 bg-white/12 text-white'
                  : 'border-white/[0.08] bg-[#14171b] text-zinc-400 hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Video Duration */}
      <div>
        <div className="mb-2 text-xs font-semibold text-zinc-400">Duration</div>
        <div className="grid grid-cols-4 gap-1.5">
          {([18, 25, 33, 45] as const).map((sec) => (
            <button
              key={sec}
              type="button"
              onClick={() => onChangeConfig({ durationSec: sec })}
              className={`studio-focus rounded-lg border py-1.5 font-mono-num text-xs font-semibold transition ${
                config.durationSec === sec
                  ? 'border-white/45 bg-white/12 text-white'
                  : 'border-white/[0.08] bg-[#14171b] text-zinc-400 hover:text-white'
              }`}
            >
              {sec}s
            </button>
          ))}
        </div>
      </div>

      {/* Export Resolution & FPS */}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <div className="mb-1.5 text-xs font-semibold text-zinc-400">Resolution</div>
          <div className="grid grid-cols-2 gap-1.5">
            {(['1080p', '720p'] as const).map((res) => (
              <button
                key={res}
                type="button"
                onClick={() => onChangeConfig({ resolution: res })}
                className={`studio-focus rounded-lg border py-1.5 font-mono-num text-xs font-medium transition ${
                  config.resolution === res
                    ? 'border-white/45 bg-white/12 text-white'
                    : 'border-white/[0.08] bg-[#14171b] text-zinc-400 hover:text-white'
                }`}
              >
                {res}
              </button>
            ))}
          </div>
        </div>
        <div>
          <div className="mb-1.5 text-xs font-semibold text-zinc-400">Frame rate</div>
          <div className="grid grid-cols-2 gap-1.5">
            {([30, 60] as const).map((fps) => (
              <button
                key={fps}
                type="button"
                onClick={() => onChangeConfig({ fps })}
                className={`studio-focus rounded-lg border py-1.5 font-mono-num text-xs font-medium transition ${
                  config.fps === fps
                    ? 'border-white/45 bg-white/12 text-white'
                    : 'border-white/[0.08] bg-[#14171b] text-zinc-400 hover:text-white'
                }`}
              >
                {fps}fps
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Audio Preset & Volume */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-zinc-400">Audio preset</span>
          <span className="font-mono-num text-[11px] text-zinc-400">
            {Math.round(config.audioVolume * 100)}%
          </span>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {AUDIO_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() =>
                onChangeConfig({
                  audioPreset: p.id,
                  enableAudio: p.id !== 'silent',
                })
              }
              className={`studio-focus rounded-lg border py-1.5 text-xs font-medium transition ${
                config.audioPreset === p.id
                  ? 'border-white/45 bg-white/12 text-white'
                  : 'border-white/[0.08] bg-[#14171b] text-zinc-400 hover:text-white'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={config.audioVolume}
          onChange={(e) => onChangeConfig({ audioVolume: Number(e.target.value) })}
          aria-label="Master audio volume"
          className="studio-range w-full"
        />
      </div>

      {/* Motion Toggles */}
      <div className="space-y-1.5">
        <div className="mb-1 text-xs font-semibold text-zinc-400">Motion &amp; card details</div>
        {[
          { key: 'showRewindHook' as const, label: 'Opening full-year hook & rewind' },
          { key: 'cardTilt' as const, label: 'Tilted floating post cards' },
          { key: 'showRecapCollage' as const, label: 'Polaroid recap collage finale' },
          { key: 'showAllMetrics' as const, label: 'Show replies & bookmarks on cards' },
          { key: 'showWatermark' as const, label: 'Subtle GrowthReel end-card mark' },
        ].map((item) => (
          <label
            key={item.key}
            className="flex cursor-pointer items-center justify-between rounded-lg border border-white/[0.08] bg-[#14171b] px-3 py-2 text-xs font-medium text-zinc-200"
          >
            {item.label}
            <input
              type="checkbox"
              checked={config[item.key]}
              onChange={(e) => onChangeConfig({ [item.key]: e.target.checked })}
              className="h-4 w-4 accent-white"
            />
          </label>
        ))}
      </div>

      <label className="block text-xs font-medium text-zinc-400">
        Outro call-to-action (optional)
        <input
          type="text"
          value={config.outroCta}
          onChange={(e) => onChangeConfig({ outroCta: e.target.value })}
          placeholder="e.g. Follow @handle for 2027"
          className="studio-focus mt-1 w-full rounded-lg border border-white/10 bg-[#0b0c0e] px-3 py-2 text-xs text-white placeholder-zinc-500"
        />
      </label>
    </div>
  );
}
