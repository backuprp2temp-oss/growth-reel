import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  ChevronDown,
  Download,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Shield,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { GrowthAudioEngine } from '../lib/audio';
import { downloadBlob, exportCoverPng, exportGrowthVideo, ExportProgress } from '../lib/exporter';
import { formatCompact, formatTimeSec } from '../lib/format';
import { THEMES } from '../lib/themes';
import { buildTimelinePlan, getDimensions, VideoRenderer } from '../lib/videoEngine';
import { AspectRatio, VideoConfig, VideoProjectData } from '../types';

interface VideoStageProps {
  data: VideoProjectData;
  config: VideoConfig;
  serverHasFfmpeg: boolean;
  onChangeConfig: (patch: Partial<VideoConfig>) => void;
  onSelectMilestone?: (milestoneId: string) => void;
  focusTimeRequest?: { time: number; nonce: number } | null;
  activePlaySignal?: number;
  muteSignal?: number;
  seekDeltaRequest?: { delta: number; nonce: number } | null;
  restartSignal?: number;
}

const ASPECT_OPTIONS: AspectRatio[] = ['16:9', '9:16', '1:1', '4:5'];
const SPEED_OPTIONS = [0.5, 1, 1.5, 2] as const;

export function VideoStage({
  data,
  config,
  serverHasFfmpeg,
  onChangeConfig,
  onSelectMilestone,
  focusTimeRequest,
  activePlaySignal,
  muteSignal,
  seekDeltaRequest,
  restartSignal,
}: VideoStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<VideoRenderer | null>(null);
  const audioRef = useRef<GrowthAudioEngine | null>(null);
  const timeRef = useRef<number>(0);
  const playingRef = useRef<boolean>(true);
  const speedRef = useRef<number>(1);
  const lastFrameMsRef = useRef<number>(0);
  const dataRef = useRef(data);
  const configRef = useRef(config);
  const planRef = useRef(buildTimelinePlan(data, config));
  const exportAbortRef = useRef<AbortController | null>(null);

  // Direct DOM refs so 60fps playback updates scrubber WITHOUT re-rendering React!
  const rangeInputRef = useRef<HTMLInputElement | null>(null);
  const fillBarRef = useRef<HTMLDivElement | null>(null);
  const timeLabelRef = useRef<HTMLSpanElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(() => {
    if (typeof window === 'undefined') return true;
    return !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  });
  const [speed, setSpeed] = useState<number>(1);
  const [audioBlockedHint, setAudioBlockedHint] = useState(false);
  const [exportState, setExportState] = useState<ExportProgress | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const browserSupportsMp4 = useMemo(() => {
    if (typeof MediaRecorder === 'undefined') return false;
    return [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4;codecs=avc1.4D401F,mp4a.40.2',
      'video/mp4',
    ].some((m) => MediaRecorder.isTypeSupported(m));
  }, []);
  const [exportFormat, setExportFormat] = useState<'mp4' | 'webm'>('mp4');
  const [showExportMenu, setShowExportMenu] = useState(false);

  const effectiveExportLabel =
    exportFormat === 'mp4' && !serverHasFfmpeg && !browserSupportsMp4 ? 'WEBM' : exportFormat.toUpperCase();
  const [coverBusy, setCoverBusy] = useState(false);
  const [hoveredPinId, setHoveredPinId] = useState<string | null>(null);

  const plan = useMemo(() => buildTimelinePlan(data, config), [data, config]);
  const dims = useMemo(() => getDimensions(config), [config]);
  const theme = THEMES[config.themeId] || THEMES.emerald;

  dataRef.current = data;
  configRef.current = config;
  planRef.current = plan;
  playingRef.current = isPlaying;
  speedRef.current = speed;

  const syncScrubberDom = (t: number) => {
    const dur = Math.max(0.1, planRef.current.duration);
    const pct = Math.max(0, Math.min(100, (t / dur) * 100));
    if (fillBarRef.current) fillBarRef.current.style.width = `${pct}%`;
    if (rangeInputRef.current) rangeInputRef.current.value = String(t);
    if (timeLabelRef.current) timeLabelRef.current.textContent = formatTimeSec(t);
  };

  const drawNow = (t: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    rendererRef.current?.renderFrame(
      ctx,
      canvas.width,
      canvas.height,
      dataRef.current,
      configRef.current,
      planRef.current,
      t,
      { showSafeZoneOverlay: configRef.current.showSafeZone }
    );
  };

  useEffect(() => {
    rendererRef.current = new VideoRenderer(() => {
      drawNow(timeRef.current);
    });
    audioRef.current = new GrowthAudioEngine();
    document.fonts?.ready.then(() => drawNow(timeRef.current));
    return () => {
      audioRef.current?.dispose();
      exportAbortRef.current?.abort();
    };
  }, []);

  // useLayoutEffect prevents a 1-frame blank flash on resolution/aspect changes
  useLayoutEffect(() => {
    rendererRef.current?.preloadAssets(data);
    drawNow(timeRef.current);
    syncScrubberDom(Math.min(timeRef.current, plan.duration));
  }, [data, config, dims.width, dims.height, plan.duration]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.setPreset(config.audioPreset);
    audio.setVolume(config.audioVolume);
    audio.setEnabled(config.enableAudio && isPlaying);
    if (!config.enableAudio || config.audioPreset === 'silent' || !isPlaying) {
      audio.stopAmbientBed();
      setAudioBlockedHint(false);
    } else if (isPlaying) {
      audio.startAmbientBed();
      setAudioBlockedHint(audio.isSuspended());
    }
  }, [config.enableAudio, config.audioPreset, config.audioVolume, isPlaying]);

  useEffect(() => {
    if (!focusTimeRequest) return;
    const nextT = Math.max(0, Math.min(planRef.current.duration, focusTimeRequest.time));
    timeRef.current = nextT;
    audioRef.current?.markTriggersBefore(nextT, planRef.current);
    setIsPlaying(false);
    syncScrubberDom(nextT);
    drawNow(nextT);
  }, [focusTimeRequest]);

  // Global keyboard shortcut signals from App.tsx
  useEffect(() => {
    if (!activePlaySignal) return;
    handleTogglePlay();
  }, [activePlaySignal]);

  useEffect(() => {
    if (!muteSignal) return;
    onChangeConfig({ enableAudio: !configRef.current.enableAudio });
  }, [muteSignal]);

  useEffect(() => {
    if (!restartSignal) return;
    handleRestart();
  }, [restartSignal]);

  useEffect(() => {
    if (!seekDeltaRequest) return;
    const nextT = Math.max(0, Math.min(planRef.current.duration, timeRef.current + seekDeltaRequest.delta));
    handleScrub(nextT);
  }, [seekDeltaRequest]);

  // Main preview animation loop — zero React setState inside rAF!
  useEffect(() => {
    let rafId = 0;
    lastFrameMsRef.current = performance.now();

    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - lastFrameMsRef.current) / 1000);
      lastFrameMsRef.current = now;

      if (playingRef.current) {
        const prev = timeRef.current;
        let next = prev + dt * speedRef.current;
        const p = planRef.current;
        if (next >= p.duration) {
          next = 0;
          audioRef.current?.resetTriggers();
        }
        timeRef.current = next;
        syncScrubberDom(next);
        if (configRef.current.enableAudio && speedRef.current === 1) {
          audioRef.current?.triggerTimelineEvents(prev, next, p);
        }
        drawNow(next);
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const unlockAudio = () => {
    const ctx = audioRef.current?.ensureContext();
    if (ctx && ctx.state === 'running') {
      setAudioBlockedHint(false);
    }
  };

  const handleTogglePlay = () => {
    setIsPlaying((prev) => {
      const next = !prev;
      if (next && timeRef.current >= planRef.current.duration - 0.15) {
        timeRef.current = 0;
        syncScrubberDom(0);
        audioRef.current?.resetTriggers();
      }
      if (next) unlockAudio();
      return next;
    });
  };

  const handleRestart = () => {
    timeRef.current = 0;
    syncScrubberDom(0);
    audioRef.current?.resetTriggers();
    unlockAudio();
    setIsPlaying(true);
    drawNow(0);
  };

  const handleScrub = (val: number) => {
    timeRef.current = val;
    syncScrubberDom(val);
    audioRef.current?.markTriggersBefore(val, planRef.current);
    drawNow(val);
  };

  const handleExport = async () => {
    setShowExportMenu(false);
    setIsPlaying(false);
    audioRef.current?.stopAmbientBed();
    setExportError(null);
    const controller = new AbortController();
    exportAbortRef.current = controller;

    try {
      const { blob, filename } = await exportGrowthVideo({
        data,
        config,
        format: exportFormat,
        serverHasFfmpeg,
        abortSignal: controller.signal,
        onProgress: (p) => setExportState(p),
      });
      downloadBlob(blob, filename);
      setTimeout(() => setExportState(null), 2000);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Export failed.';
      if (msg !== 'Export cancelled.') setExportError(msg);
      setExportState(null);
    }
  };

  const handleExportCover = async (useCurrentFrame: boolean) => {
    setShowExportMenu(false);
    setCoverBusy(true);
    setExportError(null);
    try {
      const { blob, filename } = await exportCoverPng({
        data,
        config,
        timeSec: useCurrentFrame ? timeRef.current : undefined,
      });
      downloadBlob(blob, filename);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Could not export PNG cover.');
    } finally {
      setCoverBusy(false);
    }
  };

  const sortedMilestones = useMemo(
    () => [...data.milestones].sort((a, b) => a.progress - b.progress),
    [data.milestones]
  );

  const stageAspectClass =
    config.aspect === '9:16'
      ? 'h-[66vh] w-auto max-w-full aspect-[9/16]'
      : config.aspect === '4:5'
      ? 'h-[66vh] w-auto max-w-full aspect-[4/5]'
      : config.aspect === '1:1'
      ? 'h-[64vh] w-auto max-w-full aspect-square'
      : 'w-full max-w-5xl aspect-video';

  // Segment bars for the visual timeline track
  const dur = Math.max(0.1, plan.duration);
  const toPct = (sec: number) => `${Math.max(0, Math.min(100, (sec / dur) * 100))}%`;

  return (
    <div className="flex w-full flex-1 flex-col items-center justify-center gap-3.5 p-4 sm:p-6">
      {/* Canvas frame */}
      <div
        className={`relative overflow-hidden rounded-xl border border-white/12 bg-black shadow-[0_24px_80px_rgba(0,0,0,0.72)] ${stageAspectClass}`}
      >
        <canvas
          ref={canvasRef}
          width={dims.width}
          height={dims.height}
          onClick={() => {
            unlockAudio();
            handleTogglePlay();
          }}
          className="h-full w-full cursor-pointer object-contain"
          aria-label="GrowthReel video preview canvas"
        />

        {/* Audio unlock cue if browser suspended AudioContext */}
        {audioBlockedHint && isPlaying && config.enableAudio && config.audioPreset !== 'silent' && (
          <button
            type="button"
            onClick={unlockAudio}
            className="studio-focus absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-black/75 px-3 py-1.5 text-xs font-medium text-zinc-100 backdrop-blur transition hover:bg-black/90"
          >
            <Volume2 className="h-3.5 w-3.5" />
            Click for sound
          </button>
        )}

        {/* Export overlay */}
        {exportState && (
          <div
            role="status"
            aria-live="polite"
            className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/78 p-6 text-center backdrop-blur-sm"
          >
            <div className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#111316] p-6 shadow-2xl">
              <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white">
                <Loader2 className={`h-5 w-5 ${exportState.phase === 'done' ? '' : 'animate-spin'}`} />
              </div>
              <div className="text-sm font-bold text-white">{exportState.message}</div>
              <div className="mt-1 text-xs text-zinc-400">
                {serverHasFfmpeg
                  ? `Deterministic ${config.resolution} @ ${config.fps}fps FFmpeg render — safe to switch tabs.`
                  : `Keep this tab visible for smooth ${config.resolution} WebM recording.`}
              </div>
              <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-white/12">
                <div
                  className="h-full rounded-full transition-all duration-150"
                  style={{
                    width: `${Math.round(exportState.progress * 100)}%`,
                    backgroundColor: theme.swatch,
                  }}
                />
              </div>
              <div className="mt-2 flex items-center justify-between font-mono-num text-xs text-zinc-400">
                <span>{exportState.phase.toUpperCase()}</span>
                <span>{Math.round(exportState.progress * 100)}%</span>
              </div>
              {exportState.phase !== 'done' && (
                <button
                  type="button"
                  onClick={() => exportAbortRef.current?.abort()}
                  className="studio-focus mt-4 inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/10"
                >
                  <X className="h-3.5 w-3.5" />
                  Cancel
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Empty-milestones callout */}
      {sortedMilestones.length === 0 && (
        <div className="w-full max-w-5xl rounded-xl border border-amber-400/25 bg-amber-950/35 px-4 py-2.5 text-center text-xs text-amber-200">
          No post milestones on this curve yet — add one in the Posts tab or paste an X post URL to create card moments.
        </div>
      )}

      {/* Interactive Timeline & Transport Console */}
      <div className="w-full max-w-5xl rounded-xl border border-white/10 bg-[#111316]/95 px-4 py-3 backdrop-blur-xl">
        {/* Phase track + clickable milestone pins */}
        <div className="relative mb-2.5 pt-2">
          {/* Subtle phase segments */}
          <div className="pointer-events-none relative h-2 w-full overflow-hidden rounded-full bg-white/[0.08]">
            {config.showRewindHook && plan.rewindEnd > 0 && (
              <div
                className="absolute inset-y-0 left-0 bg-white/12"
                style={{ width: toPct(plan.rewindEnd) }}
                title="Opening Hook & Rewind"
              />
            )}
            {plan.segments.map((seg) => (
              <div
                key={`hold-${seg.milestoneId}`}
                className="absolute inset-y-0 rounded-full opacity-45"
                style={{
                  left: toPct(seg.holdStart),
                  width: toPct(seg.holdEnd - seg.holdStart),
                  backgroundColor: theme.swatch,
                }}
              />
            ))}
            <div
              className="absolute inset-y-0 right-0 bg-white/18"
              style={{ left: toPct(plan.collageStart) }}
              title="Recap Collage Finale"
            />
            <div
              ref={fillBarRef}
              className="absolute inset-y-0 left-0 rounded-full"
              style={{ width: '0%', backgroundColor: theme.swatch }}
            />
          </div>

          {/* Clickable Milestone Pins with Hover Tooltip */}
          {plan.segments.map((seg) => {
            const m = sortedMilestones[seg.milestoneIndex];
            if (!m) return null;
            const centerSec = (seg.holdStart + seg.holdEnd) * 0.5;
            const isHovered = hoveredPinId === m.id;
            return (
              <button
                key={seg.milestoneId}
                type="button"
                onClick={() => {
                  handleScrub(centerSec);
                  setIsPlaying(false);
                  onSelectMilestone?.(m.id);
                }}
                onMouseEnter={() => setHoveredPinId(m.id)}
                onMouseLeave={() => setHoveredPinId((cur) => (cur === m.id ? null : cur))}
                onFocus={() => setHoveredPinId(m.id)}
                onBlur={() => setHoveredPinId((cur) => (cur === m.id ? null : cur))}
                style={{ left: toPct(centerSec) }}
                aria-label={`Jump to post ${seg.milestoneIndex + 1}: ${m.dateLabel}`}
                className="studio-focus absolute top-[7px] z-20 h-3 w-3 -translate-x-1/2 rounded-full border border-black bg-white shadow transition hover:scale-125"
              >
                {isHovered && (
                  <span className="pointer-events-none absolute bottom-5 left-1/2 z-30 flex w-44 -translate-x-1/2 flex-col items-start gap-0.5 rounded-lg border border-white/15 bg-[#181b20] p-2 text-left shadow-xl">
                    <span className="text-[11px] font-semibold text-white">
                      #{seg.milestoneIndex + 1} · {m.dateLabel}
                    </span>
                    <span className="line-clamp-2 w-full text-[11px] leading-snug text-zinc-300">
                      {m.text}
                    </span>
                    <span className="font-mono-num text-[11px] font-semibold text-zinc-400">
                      {m.metricType === 'followers' ? '+' : ''}
                      {formatCompact(m.metricValue)} {m.metricType === 'followers' ? 'followers' : 'views'}
                    </span>
                  </span>
                )}
              </button>
            );
          })}

          <input
            ref={rangeInputRef}
            type="range"
            min={0}
            max={plan.duration}
            step={0.02}
            defaultValue={0}
            onChange={(e) => handleScrub(Number(e.target.value))}
            className="studio-range relative z-10 -mt-[11px] block w-full opacity-0"
            aria-label="Timeline scrubber"
          />
        </div>

        {/* Transport & Export Row */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleTogglePlay}
              className="studio-focus inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white text-zinc-950 transition hover:bg-zinc-200"
              aria-label={isPlaying ? 'Pause' : 'Play'}
              title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
            >
              {isPlaying ? (
                <Pause className="h-3.5 w-3.5 fill-current" />
              ) : (
                <Play className="h-3.5 w-3.5 translate-x-px fill-current" />
              )}
            </button>
            <button
              type="button"
              onClick={handleRestart}
              className="studio-focus inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-[#181b20] text-zinc-200 transition hover:bg-white/10"
              aria-label="Restart playback"
              title="Restart (R)"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onChangeConfig({ enableAudio: !config.enableAudio })}
              className={`studio-focus inline-flex h-8 w-8 items-center justify-center rounded-lg border transition ${
                config.enableAudio && config.audioPreset !== 'silent'
                  ? 'border-white/25 bg-white/12 text-white'
                  : 'border-white/10 bg-[#181b20] text-zinc-400 hover:bg-white/10'
              }`}
              aria-label={config.enableAudio ? 'Mute audio' : 'Enable audio'}
              title={config.enableAudio ? 'Mute (M)' : 'Unmute (M)'}
            >
              {config.enableAudio && config.audioPreset !== 'silent' ? (
                <Volume2 className="h-3.5 w-3.5" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" />
              )}
            </button>

            <select
              value={speed}
              onChange={(e) => setSpeed(Number(e.target.value))}
              aria-label="Preview playback speed"
              className="studio-focus h-8 min-w-[58px] rounded-lg border border-white/10 bg-[#181b20] pl-2.5 pr-1 font-mono-num text-xs font-medium text-zinc-200"
            >
              {SPEED_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {s}×
                </option>
              ))}
            </select>

            <span className="ml-1 font-mono-num text-xs font-medium text-zinc-300">
              <span ref={timeLabelRef}>0:00.0</span>{' '}
              <span className="text-zinc-400">/ {formatTimeSec(plan.duration)}</span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Aspect ratio group */}
            <div
              role="group"
              aria-label="Aspect ratio"
              className="flex rounded-lg border border-white/10 bg-[#181b20] p-0.5 text-xs font-medium"
            >
              {ASPECT_OPTIONS.map((aspect) => (
                <button
                  key={aspect}
                  type="button"
                  onClick={() => onChangeConfig({ aspect })}
                  className={`studio-focus rounded-md px-2.5 py-1 transition ${
                    config.aspect === aspect
                      ? 'bg-white font-semibold text-zinc-950'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {aspect}
                </button>
              ))}
            </div>

            {config.aspect === '9:16' && (
              <button
                type="button"
                onClick={() => onChangeConfig({ showSafeZone: !config.showSafeZone })}
                title="Toggle Reels/TikTok safe-zone overlay (preview only)"
                aria-label="Toggle Reels safe-zone guide"
                className={`studio-focus inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium transition ${
                  config.showSafeZone
                    ? 'border-white/30 bg-white/12 text-white'
                    : 'border-white/10 bg-[#181b20] text-zinc-400 hover:text-white'
                }`}
              >
                <Shield className="h-3.5 w-3.5" />
                Safe
              </button>
            )}

            {/* Split export control with Cover PNG & format options */}
            <div className="relative flex items-center">
              <button
                type="button"
                onClick={handleExport}
                disabled={Boolean(exportState) || coverBusy}
                className="studio-focus inline-flex h-8 items-center gap-1.5 rounded-l-lg bg-white px-3.5 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                Export {config.resolution} {effectiveExportLabel}
              </button>
              <button
                type="button"
                onClick={() => setShowExportMenu((v) => !v)}
                disabled={Boolean(exportState)}
                aria-label="More export options"
                className="studio-focus inline-flex h-8 items-center rounded-r-lg border-l border-zinc-300 bg-white px-2 text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-50"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>

              {showExportMenu && (
                <div className="fixed inset-x-4 bottom-20 z-40 rounded-xl border border-white/15 bg-[#181b20] p-2.5 shadow-2xl sm:absolute sm:inset-x-auto sm:bottom-10 sm:right-0 sm:w-56">
                  <div className="mb-1.5 px-1 text-[11px] font-semibold text-zinc-400">
                    Video Format
                  </div>
                  <div className="mb-2 grid grid-cols-2 gap-1.5">
                    {(['mp4', 'webm'] as const).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => setExportFormat(fmt)}
                        className={`studio-focus rounded-md border py-1.5 text-xs font-semibold ${
                          exportFormat === fmt
                            ? 'border-white/40 bg-white/15 text-white'
                            : 'border-white/10 text-zinc-400 hover:text-white'
                        }`}
                      >
                        {fmt.toUpperCase()}
                        {fmt === 'mp4' && serverHasFfmpeg ? ' · H.264' : ''}
                      </button>
                    ))}
                  </div>
                  {!serverHasFfmpeg && exportFormat === 'mp4' && (
                    <p className="mb-2 px-1 text-[11px] text-amber-300">
                      {browserSupportsMp4
                        ? 'Using browser MP4 recording (run locally with FFmpeg for crispest H.264).'
                        : 'Browser records WebM on serverless hosting (run locally with FFmpeg for MP4).'}
                    </p>
                  )}
                  <div className="border-t border-white/10 pt-2">
                    <button
                      type="button"
                      onClick={() => handleExportCover(false)}
                      disabled={coverBusy}
                      className="studio-focus flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-zinc-200 hover:bg-white/10"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      Download Finale Cover PNG
                    </button>
                    <button
                      type="button"
                      onClick={() => handleExportCover(true)}
                      disabled={coverBusy}
                      className="studio-focus flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-zinc-200 hover:bg-white/10"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      Snapshot Current Frame PNG
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {exportError && (
          <p role="alert" className="mt-2 text-xs font-medium text-rose-400">
            {exportError}
          </p>
        )}
      </div>
    </div>
  );
}
