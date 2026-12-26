import { VideoConfig, VideoProjectData } from '../types';
import { GrowthAudioEngine, renderOfflineAudioWav } from './audio';
import { sanitizeFilename } from './handle';
import { buildTimelinePlan, getDimensions, VideoRenderer } from './videoEngine';

export interface ExportProgress {
  phase: 'preparing' | 'rendering' | 'recording' | 'transcoding' | 'done';
  progress: number; // 0..1
  message: string;
}

function createThrottledProgress(onProgress: (p: ExportProgress) => void, minIntervalMs = 90) {
  let lastEmit = 0;
  return (p: ExportProgress, force = false) => {
    const now = performance.now();
    if (force || p.phase === 'done' || now - lastEmit >= minIntervalMs) {
      lastEmit = now;
      onProgress(p);
    }
  };
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality = 0.92): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode canvas frame.'));
      },
      'image/jpeg',
      quality
    );
  });
}

/**
 * Exports a single crisp high-res PNG cover image (e.g., Polaroid Recap Finale or current frame).
 */
export async function exportCoverPng(options: {
  data: VideoProjectData;
  config: VideoConfig;
  timeSec?: number;
}): Promise<{ blob: Blob; filename: string }> {
  const { data, config } = options;
  const { width, height } = getDimensions(config);
  const plan = buildTimelinePlan(data, config);
  const targetTime = options.timeSec ?? Math.max(0, plan.duration - 0.15);

  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize 2D canvas.');

  const renderer = new VideoRenderer();
  await renderer.waitForAssets(data, 4500);
  renderer.renderFrame(ctx, width, height, data, config, plan, targetTime);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Failed to export PNG.'))), 'image/png');
  });
  const safeName = sanitizeFilename(`${data.username}-growth-cover-${data.yearLabel}`);
  return { blob, filename: `${safeName}.png` };
}

/**
 * Deterministic frame-by-frame export via local FFmpeg pipe.
 * Zero dropped frames, works even when tab is minimized, sample-accurate audio.
 */
async function exportDeterministicViaFfmpeg(options: {
  data: VideoProjectData;
  config: VideoConfig;
  format: 'mp4' | 'webm';
  emit: (p: ExportProgress, force?: boolean) => void;
  abortSignal?: AbortSignal;
}): Promise<{ blob: Blob; filename: string }> {
  const { data, config, format, emit, abortSignal } = options;
  const { width, height } = getDimensions(config);
  const fps = config.fps || 30;
  const plan = buildTimelinePlan(data, config);
  const totalFrames = Math.max(1, Math.round(plan.duration * fps));
  const safeBase = sanitizeFilename(`${data.username}-x-growth-${data.yearLabel}`);

  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }

  emit({ phase: 'preparing', progress: 0.03, message: 'Loading assets & preparing encoder…' }, true);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize 2D canvas for export.');

  const renderer = new VideoRenderer();
  await renderer.waitForAssets(data, 4500);

  if (abortSignal?.aborted) throw new Error('Export cancelled.');

  // Start server FFmpeg render session
  const startRes = await fetch('/api/render/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fps, format }),
    signal: abortSignal,
  });
  if (!startRes.ok) {
    const errJson = await startRes.json().catch(() => ({}));
    throw new Error(errJson?.error || 'Could not start FFmpeg render session.');
  }
  const { sessionId } = (await startRes.json()) as { sessionId: string };

  const cancelSession = () => {
    fetch(`/api/render/${sessionId}`, { method: 'DELETE' }).catch(() => {});
  };

  try {
    // Render deterministic OfflineAudioContext WAV track in parallel before finishing
    const audioPromise =
      config.enableAudio && config.audioPreset !== 'silent'
        ? renderOfflineAudioWav(plan, config.audioPreset, config.audioVolume)
        : Promise.resolve(null);

    const frameStartMs = performance.now();
    for (let i = 0; i < totalFrames; i++) {
      if (abortSignal?.aborted) {
        cancelSession();
        throw new Error('Export cancelled.');
      }

      const t = Math.min(plan.duration, i / fps);
      renderer.renderFrame(ctx, width, height, data, config, plan, t);

      const blob = await canvasToJpegBlob(canvas, config.resolution === '1080p' ? 0.92 : 0.89);
      const frameRes = await fetch(`/api/render/${sessionId}/frame`, {
        method: 'POST',
        headers: { 'Content-Type': 'image/jpeg' },
        body: blob,
        signal: abortSignal,
      });
      if (!frameRes.ok) {
        const errJson = await frameRes.json().catch(() => ({}));
        throw new Error(errJson?.error || `Failed uploading frame ${i + 1}.`);
      }

      const pct = (i + 1) / totalFrames;
      const elapsedSec = Math.max(0.01, (performance.now() - frameStartMs) / 1000);
      const etaSec = Math.max(0, Math.round((elapsedSec / pct) * (1 - pct)));
      emit({
        phase: 'rendering',
        progress: 0.06 + pct * 0.82,
        message: `Rendering frame ${i + 1}/${totalFrames} (${fps}fps) · ~${etaSec}s left`,
      });
    }

    emit({ phase: 'transcoding', progress: 0.91, message: 'Muxing audio & finalizing file…' }, true);

    const wavBuffer = await audioPromise;
    if (wavBuffer) {
      const audioRes = await fetch(`/api/render/${sessionId}/audio`, {
        method: 'POST',
        headers: { 'Content-Type': 'audio/wav' },
        body: wavBuffer,
        signal: abortSignal,
      });
      if (!audioRes.ok) {
        throw new Error('Could not attach rendered audio track.');
      }
    }

    const finishRes = await fetch(`/api/render/${sessionId}/finish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: safeBase }),
      signal: abortSignal,
    });
    if (!finishRes.ok) {
      const errJson = await finishRes.json().catch(() => ({}));
      throw new Error(errJson?.error || 'FFmpeg failed finalizing the video.');
    }

    const finalBlob = await finishRes.blob();
    emit({ phase: 'done', progress: 1, message: `${format.toUpperCase()} ready!` }, true);
    return { blob: finalBlob, filename: `${safeBase}.${format}` };
  } catch (err) {
    cancelSession();
    if (abortSignal?.aborted) {
      throw new Error('Export cancelled.');
    }
    throw err;
  }
}

/**
 * Browser-only fallback recorder used only when FFmpeg is not available on the server.
 */
async function exportFallbackMediaRecorder(options: {
  data: VideoProjectData;
  config: VideoConfig;
  format: 'mp4' | 'webm';
  emit: (p: ExportProgress, force?: boolean) => void;
  abortSignal?: AbortSignal;
}): Promise<{ blob: Blob; filename: string }> {
  const { data, config, format, emit, abortSignal } = options;
  const { width, height } = getDimensions(config);
  const fps = config.fps || 30;
  const plan = buildTimelinePlan(data, config);
  const safeBase = sanitizeFilename(`${data.username}-x-growth-${data.yearLabel}`);

  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }

  emit({ phase: 'preparing', progress: 0.05, message: 'Loading avatar & post media…' }, true);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize 2D canvas for export.');

  const renderer = new VideoRenderer();
  await renderer.waitForAssets(data, 4500);

  const canvasStream = canvas.captureStream(fps);
  const audioEngine = new GrowthAudioEngine();
  audioEngine.setPreset(config.audioPreset);
  audioEngine.setVolume(config.audioVolume);
  audioEngine.setEnabled(config.enableAudio);
  audioEngine.resetTriggers();

  const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];
  if (config.enableAudio && config.audioPreset !== 'silent') {
    const aStream = audioEngine.getAudioStream();
    if (aStream) tracks.push(...aStream.getAudioTracks());
  }

  const mp4Candidates = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1.4D401F,mp4a.40.2',
    'video/mp4',
  ];
  const webmCandidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];

  const supports = (m: string) =>
    typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m);

  const nativeMp4 = format === 'mp4' ? mp4Candidates.find(supports) : undefined;
  const webmType = webmCandidates.find(supports);
  const mimeType = nativeMp4 || webmType || 'video/webm';
  const ext: 'mp4' | 'webm' = nativeMp4 ? 'mp4' : 'webm';

  const recorder = new MediaRecorder(new MediaStream(tracks), {
    mimeType,
    videoBitsPerSecond: config.resolution === '1080p' ? 8_000_000 : 4_500_000,
    audioBitsPerSecond: 128_000,
  });

  const chunks: Blob[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const stopped = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
    recorder.onerror = (e) => reject(e);
  });

  renderer.renderFrame(ctx, width, height, data, config, plan, 0);
  recorder.start(250);
  if (config.enableAudio && config.audioPreset !== 'silent') {
    audioEngine.startAmbientBed();
  }

  const startMs = performance.now();
  let prevTime = 0;

  await new Promise<void>((resolve, reject) => {
    const tick = () => {
      if (abortSignal?.aborted) {
        try { recorder.stop(); } catch {}
        audioEngine.dispose();
        reject(new Error('Export cancelled.'));
        return;
      }
      const elapsedSec = (performance.now() - startMs) / 1000;
      const clampedT = Math.min(plan.duration, elapsedSec);

      renderer.renderFrame(ctx, width, height, data, config, plan, clampedT);
      if (config.enableAudio) {
        audioEngine.triggerTimelineEvents(prevTime, clampedT, plan);
      }
      prevTime = clampedT;

      emit({
        phase: 'recording',
        progress: clampedT / plan.duration,
        message: `Recording ${Math.round(clampedT)}s / ${Math.round(plan.duration)}s…`,
      });

      if (elapsedSec >= plan.duration + 0.08) {
        resolve();
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  audioEngine.stopAmbientBed();
  await new Promise((r) => setTimeout(r, 120));
  recorder.stop();
  const recordedBlob = await stopped;
  audioEngine.dispose();

  emit({ phase: 'done', progress: 1, message: `${ext.toUpperCase()} ready!` }, true);
  return { blob: recordedBlob, filename: `${safeBase}.${ext}` };
}

export async function exportGrowthVideo(options: {
  data: VideoProjectData;
  config: VideoConfig;
  format: 'mp4' | 'webm';
  serverHasFfmpeg: boolean;
  onProgress: (p: ExportProgress) => void;
  abortSignal?: AbortSignal;
}): Promise<{ blob: Blob; filename: string }> {
  const emit = createThrottledProgress(options.onProgress);
  if (options.serverHasFfmpeg) {
    return exportDeterministicViaFfmpeg({
      data: options.data,
      config: options.config,
      format: options.format,
      emit,
      abortSignal: options.abortSignal,
    });
  }
  return exportFallbackMediaRecorder({
    data: options.data,
    config: options.config,
    format: options.format,
    emit,
    abortSignal: options.abortSignal,
  });
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
