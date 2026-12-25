import { VideoConfig, VideoProjectData } from '../types';
import { GrowthAudioEngine } from './audio';
import { buildTimelinePlan, getDimensions, VideoRenderer } from './videoEngine';

export interface ExportProgress {
  phase: 'preparing' | 'recording' | 'transcoding' | 'done';
  progress: number; // 0..1
  message: string;
}

function pickBestMimeType(): { mimeType: string; ext: 'mp4' | 'webm' } {
  const candidates: Array<{ mimeType: string; ext: 'mp4' | 'webm' }> = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' },
    { mimeType: 'video/mp4', ext: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9,opus', ext: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm' },
    { mimeType: 'video/webm', ext: 'webm' },
  ];
  for (const c of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(c.mimeType)) {
      return c;
    }
  }
  return { mimeType: 'video/webm', ext: 'webm' };
}

export async function exportGrowthVideo(options: {
  data: VideoProjectData;
  config: VideoConfig;
  format: 'mp4' | 'webm';
  serverHasFfmpeg: boolean;
  onProgress: (p: ExportProgress) => void;
  abortSignal?: AbortSignal;
}): Promise<{ blob: Blob; filename: string }> {
  const { data, config, format, serverHasFfmpeg, onProgress, abortSignal } = options;
  const { width, height } = getDimensions(config);
  const fps = 30;
  const plan = buildTimelinePlan(data, config);

  onProgress({ phase: 'preparing', progress: 0.05, message: 'Loading avatar & post media…' });

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize 2D canvas for export.');

  const renderer = new VideoRenderer();
  await renderer.waitForAssets(data, 4000);

  const canvasStream = canvas.captureStream(fps);

  const audioEngine = new GrowthAudioEngine();
  audioEngine.setEnabled(config.enableAudio);
  audioEngine.resetTriggers();
  const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];
  if (config.enableAudio) {
    const aStream = audioEngine.getAudioStream();
    if (aStream) {
      tracks.push(...aStream.getAudioTracks());
    }
  }

  const combinedStream = new MediaStream(tracks);
  const preferred = format === 'webm'
    ? { mimeType: MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus') ? 'video/webm;codecs=vp9,opus' : 'video/webm', ext: 'webm' as const }
    : pickBestMimeType();

  const recorder = new MediaRecorder(combinedStream, {
    mimeType: preferred.mimeType,
    videoBitsPerSecond: config.resolution === '1080p' ? 8_000_000 : 4_500_000,
    audioBitsPerSecond: 128_000,
  });

  const chunks: Blob[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const stopped = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: preferred.mimeType }));
    recorder.onerror = (e) => reject(e);
  });

  // Render first frame before starting recorder so frame 0 is never black
  renderer.renderFrame(ctx, width, height, data, config, plan, 0);

  recorder.start(250);
  if (config.enableAudio) {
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

      onProgress({
        phase: 'recording',
        progress: clampedT / plan.duration,
        message: `Rendering ${Math.round(clampedT)}s / ${Math.round(plan.duration)}s…`,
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

  const safeName = `${data.username.toLowerCase()}-x-growth-${data.yearLabel}`;

  // If user asked for MP4 and MediaRecorder produced WebM, transcode cleanly via backend FFmpeg
  if (format === 'mp4' && preferred.ext === 'webm' && serverHasFfmpeg) {
    onProgress({ phase: 'transcoding', progress: 0.92, message: 'Encoding universal H.264 MP4…' });
    try {
      const form = new FormData();
      form.append('video', recordedBlob, `${safeName}.webm`);
      const res = await fetch('/api/transcode-mp4', { method: 'POST', body: form });
      if (res.ok) {
        const mp4Blob = await res.blob();
        onProgress({ phase: 'done', progress: 1, message: 'MP4 ready!' });
        return { blob: mp4Blob, filename: `${safeName}.mp4` };
      }
    } catch {
      // Fallback to WebM below if transcode endpoint fails
    }
  }

  onProgress({ phase: 'done', progress: 1, message: `${preferred.ext.toUpperCase()} ready!` });
  return { blob: recordedBlob, filename: `${safeName}.${preferred.ext}` };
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
