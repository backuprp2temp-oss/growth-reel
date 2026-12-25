import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { GrowthAudioEngine } from '../lib/audio';
import { downloadBlob, exportGrowthVideo, ExportProgress } from '../lib/exporter';
import { formatTimeSec } from '../lib/format';
import { buildTimelinePlan, getDimensions, VideoRenderer } from '../lib/videoEngine';
import { VideoConfig, VideoProjectData } from '../types';

interface VideoStageProps {
  data: VideoProjectData;
  config: VideoConfig;
  serverHasFfmpeg: boolean;
  onChangeConfig: (patch: Partial<VideoConfig>) => void;
  focusTimeRequest?: { time: number; nonce: number } | null;
}

export function VideoStage({
  data,
  config,
  serverHasFfmpeg,
  onChangeConfig,
  focusTimeRequest,
}: VideoStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<VideoRenderer | null>(null);
  const audioRef = useRef<GrowthAudioEngine | null>(null);
  const timeRef = useRef<number>(0);
  const playingRef = useRef<boolean>(true);
  const lastFrameMsRef = useRef<number>(0);
  const dataRef = useRef(data);
  const configRef = useRef(config);
  const planRef = useRef(buildTimelinePlan(data, config));
  const exportAbortRef = useRef<AbortController | null>(null);

  const [isPlaying, setIsPlaying] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [exportState, setExportState] = useState<ExportProgress | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportFormat, setExportFormat] = useState<'mp4' | 'webm'>('mp4');

  const plan = useMemo(() => buildTimelinePlan(data, config), [data, config]);
  const dims = useMemo(() => getDimensions(config), [config]);

  dataRef.current = data;
  configRef.current = config;
  planRef.current = plan;
  playingRef.current = isPlaying;

  // Render helper for instant redraw on edits/scrubs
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
      t
    );
  };

  useEffect(() => {
    rendererRef.current = new VideoRenderer(() => {
      drawNow(timeRef.current);
    });
    audioRef.current = new GrowthAudioEngine();
    return () => {
      audioRef.current?.dispose();
      exportAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    rendererRef.current?.preloadAssets(data);
    drawNow(timeRef.current);
  }, [data, config, dims.width, dims.height]);

  useEffect(() => {
    audioRef.current?.setEnabled(config.enableAudio && isPlaying);
    if (!config.enableAudio || !isPlaying) {
      audioRef.current?.stopAmbientBed();
    } else if (isPlaying) {
      audioRef.current?.startAmbientBed();
    }
  }, [config.enableAudio, isPlaying]);

  // Allow editor milestone click to jump preview directly to that card!
  useEffect(() => {
    if (!focusTimeRequest) return;
    timeRef.current = focusTimeRequest.time;
    setCurrentTime(focusTimeRequest.time);
    setIsPlaying(false);
    drawNow(focusTimeRequest.time);
  }, [focusTimeRequest]);

  // Main preview animation loop
  useEffect(() => {
    let rafId = 0;
    lastFrameMsRef.current = performance.now();

    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - lastFrameMsRef.current) / 1000);
      lastFrameMsRef.current = now;

      if (playingRef.current) {
        const prev = timeRef.current;
        let next = prev + dt;
        const p = planRef.current;
        if (next >= p.duration) {
          next = 0;
          audioRef.current?.resetTriggers();
        }
        timeRef.current = next;
        setCurrentTime(next);
        if (configRef.current.enableAudio) {
          audioRef.current?.triggerTimelineEvents(prev, next, p);
        }
        drawNow(next);
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const handleTogglePlay = () => {
    const next = !isPlaying;
    if (next && timeRef.current >= plan.duration - 0.15) {
      timeRef.current = 0;
      setCurrentTime(0);
      audioRef.current?.resetTriggers();
    }
    if (next) {
      audioRef.current?.ensureContext();
    }
    setIsPlaying(next);
  };

  const handleRestart = () => {
    timeRef.current = 0;
    setCurrentTime(0);
    audioRef.current?.resetTriggers();
    audioRef.current?.ensureContext();
    setIsPlaying(true);
    drawNow(0);
  };

  const handleScrub = (val: number) => {
    timeRef.current = val;
    setCurrentTime(val);
    audioRef.current?.resetTriggers();
    drawNow(val);
  };

  const handleExport = async () => {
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
      setTimeout(() => setExportState(null), 2200);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Export failed.';
      if (msg !== 'Export cancelled.') {
        setExportError(msg);
      }
      setExportState(null);
    }
  };

  const isPortrait = config.aspect === '9:16';

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 p-4 sm:p-6">
      {/* Canvas frame */}
      <div
        className={`relative overflow-hidden rounded-2xl border border-white/10 bg-[#020503] shadow-[0_24px_90px_rgba(0,0,0,0.75)] ${
          isPortrait ? 'h-[68vh] w-auto max-w-full aspect-[9/16]' : 'w-full max-w-5xl aspect-video'
        }`}
      >
        <canvas
          ref={canvasRef}
          width={dims.width}
          height={dims.height}
          onClick={handleTogglePlay}
          className="h-full w-full cursor-pointer object-contain"
        />

        {/* Export overlay */}
        {exportState && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/75 p-6 text-center backdrop-blur-sm">
            <div className="w-full max-w-sm rounded-2xl border border-emerald-400/25 bg-[#09120d]/95 p-6 shadow-2xl">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-300">
                <Loader2 className={`h-6 w-6 ${exportState.phase === 'done' ? '' : 'animate-spin'}`} />
              </div>
              <div className="text-base font-bold text-white">{exportState.message}</div>
              <div className="mt-1 text-xs text-zinc-400">
                Keep this tab visible for silky-smooth {config.resolution} rendering.
              </div>
              <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-emerald-400 transition-all duration-150"
                  style={{ width: `${Math.round(exportState.progress * 100)}%` }}
                />
              </div>
              <div className="mt-2 flex items-center justify-between text-xs font-mono-num text-zinc-400">
                <span>{exportState.phase.toUpperCase()}</span>
                <span>{Math.round(exportState.progress * 100)}%</span>
              </div>
              {exportState.phase !== 'done' && (
                <button
                  type="button"
                  onClick={() => exportAbortRef.current?.abort()}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-white/10"
                >
                  <X className="h-3.5 w-3.5" />
                  Cancel
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Controls & Timeline Bar */}
      <div className="w-full max-w-5xl rounded-2xl border border-white/[0.09] bg-[#0a120d]/90 px-4 py-3.5 backdrop-blur-xl">
        {/* Scrubber with milestone markers */}
        <div className="relative mb-3 flex items-center">
          <div className="pointer-events-none absolute inset-x-0 h-[5px] rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-emerald-400"
              style={{ width: `${(currentTime / Math.max(0.1, plan.duration)) * 100}%` }}
            />
            {plan.segments.map((seg) => {
              const leftPct = ((seg.holdStart + seg.holdEnd) * 0.5 / Math.max(0.1, plan.duration)) * 100;
              return (
                <span
                  key={seg.milestoneId}
                  style={{ left: `${leftPct}%` }}
                  className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-black bg-white shadow"
                />
              );
            })}
          </div>
          <input
            type="range"
            min={0}
            max={plan.duration}
            step={0.03}
            value={currentTime}
            onChange={(e) => handleScrub(Number(e.target.value))}
            className="studio-range relative z-10 w-full opacity-90"
            aria-label="Timeline scrubber"
          />
        </div>

        {/* Transport & Export Row */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleTogglePlay}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-emerald-400 text-zinc-950 transition hover:bg-emerald-300"
              title={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 translate-x-0.5 fill-current" />}
            </button>
            <button
              type="button"
              onClick={handleRestart}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-zinc-200 transition hover:bg-white/10"
              title="Restart"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onChangeConfig({ enableAudio: !config.enableAudio })}
              className={`inline-flex h-9 w-9 items-center justify-center rounded-full border transition ${
                config.enableAudio
                  ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300'
                  : 'border-white/10 bg-white/[0.04] text-zinc-400 hover:bg-white/10'
              }`}
              title={config.enableAudio ? 'Mute SFX' : 'Enable SFX'}
            >
              {config.enableAudio ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>
            <span className="ml-1 font-mono-num text-xs font-medium text-zinc-300">
              {formatTimeSec(currentTime)} <span className="text-zinc-500">/ {formatTimeSec(plan.duration)}</span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Aspect toggle */}
            <div className="flex rounded-full border border-white/10 bg-white/[0.03] p-0.5 text-xs font-semibold">
              {(['16:9', '9:16'] as const).map((aspect) => (
                <button
                  key={aspect}
                  type="button"
                  onClick={() => onChangeConfig({ aspect })}
                  className={`select-none rounded-full px-3 py-1 ${
                    config.aspect === aspect
                      ? 'bg-white text-[#09090b] font-bold'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {aspect}
                </button>
              ))}
            </div>

            {/* Format selector */}
            <select
              value={exportFormat}
              onChange={(e) => setExportFormat(e.target.value as 'mp4' | 'webm')}
              className="h-9 rounded-full border border-white/10 bg-[#0d1711] px-3 text-xs font-semibold text-zinc-200 outline-none"
              aria-label="Export format"
            >
              <option value="mp4">MP4 {serverHasFfmpeg ? '(H.264)' : ''}</option>
              <option value="webm">WebM</option>
            </select>

            <button
              type="button"
              onClick={handleExport}
              disabled={Boolean(exportState)}
              className="inline-flex h-9 items-center gap-2 rounded-full bg-emerald-400 px-5 text-xs font-bold text-zinc-950 shadow-[0_0_24px_rgba(52,211,153,0.3)] transition hover:bg-emerald-300 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              Export {config.resolution}
            </button>
          </div>
        </div>

        {exportError && (
          <p className="mt-2 text-xs font-medium text-rose-400">{exportError}</p>
        )}
      </div>
    </div>
  );
}
