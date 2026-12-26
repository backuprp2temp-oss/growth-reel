import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { once } from 'node:events';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MAX_CONCURRENT_FFMPEG, RENDER_SESSION_TTL_MS } from '../config.js';

let ffmpegAvailable = null;
let activeJobs = 0;

/** @type {Map<string, any>} */
const sessions = new Map();

export function checkFfmpeg() {
  return new Promise((resolve) => {
    if (process.env.VERCEL) {
      ffmpegAvailable = false;
      return resolve(false);
    }
    if (ffmpegAvailable !== null) return resolve(ffmpegAvailable);
    execFile('ffmpeg', ['-version'], { timeout: 4000 }, (err) => {
      ffmpegAvailable = !err;
      resolve(ffmpegAvailable);
    });
  });
}

export function getActiveFfmpegJobs() {
  return activeJobs;
}

export function canStartFfmpegJob() {
  return activeJobs < MAX_CONCURRENT_FFMPEG;
}

function runFfmpegArgs(args, { timeoutMs = 120_000, signal } = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    let settled = false;

    const finish = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
      if (err) reject(err);
      else resolve(undefined);
    };

    const onAbort = () => {
      try { proc.kill('SIGKILL'); } catch {}
      finish(new Error('FFmpeg job cancelled.'));
    };

    const timer = setTimeout(() => {
      try { proc.kill('SIGKILL'); } catch {}
      finish(new Error('FFmpeg timed out.'));
    }, timeoutMs);

    if (signal) {
      if (signal.aborted) return onAbort();
      signal.addEventListener('abort', onAbort, { once: true });
    }

    proc.stderr.on('data', (chunk) => {
      if (stderr.length < 16_000) stderr += chunk.toString();
    });
    proc.on('error', (err) => finish(err));
    proc.on('close', (code) => {
      if (code === 0) finish(null);
      else finish(new Error(stderr.slice(-1200) || `FFmpeg exited with code ${code}`));
    });
  });
}

export async function transcodeWebmToMp4(inputPath, signal) {
  if (!canStartFfmpegJob()) {
    const err = new Error('Server is busy encoding another video. Please retry in a moment.');
    err.status = 429;
    throw err;
  }

  activeJobs += 1;
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'growthreel-transcode-'));
  const outPath = path.join(tmpDir, 'output.mp4');

  try {
    await runFfmpegArgs(
      [
        '-y',
        '-i', inputPath,
        '-c:v', 'libx264',
        '-preset', 'fast',
        '-crf', '19',
        '-pix_fmt', 'yuv420p',
        '-movflags', '+faststart',
        '-c:a', 'aac',
        '-b:a', '192k',
        outPath,
      ],
      { timeoutMs: 120_000, signal }
    );
    return {
      outPath,
      cleanup: () => fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {}),
    };
  } catch (err) {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    throw err;
  } finally {
    activeJobs = Math.max(0, activeJobs - 1);
  }
}

export async function createRenderSession({ fps = 30, format = 'mp4' }) {
  if (!canStartFfmpegJob()) {
    const err = new Error('Server is busy encoding another video. Please retry shortly.');
    err.status = 429;
    throw err;
  }

  const safeFps = [15, 24, 30, 60].includes(Number(fps)) ? Number(fps) : 30;
  const safeFormat = format === 'webm' ? 'webm' : 'mp4';
  const sessionId = crypto.randomBytes(12).toString('hex');
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'growthreel-render-'));
  const videoOnlyPath = path.join(tmpDir, `video_only.${safeFormat}`);
  const finalPath = path.join(tmpDir, `final.${safeFormat}`);
  const audioPath = path.join(tmpDir, 'audio.wav');

  const ffmpegArgs =
    safeFormat === 'webm'
      ? [
          '-y',
          '-f', 'image2pipe',
          '-vcodec', 'mjpeg',
          '-framerate', String(safeFps),
          '-i', 'pipe:0',
          '-vf', 'scale=in_range=pc:out_range=tv,format=yuv420p',
          '-c:v', 'libvpx-vp9',
          '-crf', '28',
          '-b:v', '0',
          '-deadline', 'good',
          '-cpu-used', '4',
          '-pix_fmt', 'yuv420p',
          '-color_range', 'tv',
          '-an',
          videoOnlyPath,
        ]
      : [
          '-y',
          '-f', 'image2pipe',
          '-vcodec', 'mjpeg',
          '-framerate', String(safeFps),
          '-i', 'pipe:0',
          '-vf', 'scale=in_range=pc:out_range=tv,format=yuv420p',
          '-c:v', 'libx264',
          '-preset', 'fast',
          '-crf', '18',
          '-pix_fmt', 'yuv420p',
          '-color_range', 'tv',
          '-an',
          videoOnlyPath,
        ];

  const proc = spawn('ffmpeg', ffmpegArgs, { stdio: ['pipe', 'ignore', 'pipe'] });
  activeJobs += 1;

  let stderr = '';
  let exitCode = null;
  let exitErr = null;
  let stdinClosed = false;

  const exitPromise = new Promise((resolve) => {
    proc.stderr.on('data', (chunk) => {
      if (stderr.length < 16_000) stderr += chunk.toString();
    });
    proc.on('error', (err) => {
      exitErr = err;
      resolve();
    });
    proc.on('close', (code) => {
      exitCode = code;
      resolve();
    });
  });

  // Prevent unhandled EPIPE crash if ffmpeg exits early
  proc.stdin.on('error', () => {});

  const session = {
    id: sessionId,
    tmpDir,
    videoOnlyPath,
    finalPath,
    audioPath,
    format: safeFormat,
    fps: safeFps,
    proc,
    exitPromise,
    hasAudio: false,
    framesReceived: 0,
    createdAt: Date.now(),
    lastTouchAt: Date.now(),
    released: false,
    getStderr: () => stderr,
    getExitCode: () => exitCode,
    getExitErr: () => exitErr,
    isStdinClosed: () => stdinClosed,
    markStdinClosed: () => { stdinClosed = true; },
  };

  sessions.set(sessionId, session);
  return { sessionId, fps: safeFps, format: safeFormat };
}

function releaseSlot(session) {
  if (!session.released) {
    session.released = true;
    activeJobs = Math.max(0, activeJobs - 1);
  }
}

export async function pushRenderFrame(sessionId, jpegBuffer) {
  const session = sessions.get(sessionId);
  if (!session) {
    const err = new Error('Render session not found or expired.');
    err.status = 404;
    throw err;
  }
  if (session.isStdinClosed() || session.proc.killed || session.getExitCode() !== null) {
    const err = new Error('Render encoder is no longer accepting frames.');
    err.status = 409;
    throw err;
  }
  session.lastTouchAt = Date.now();
  const ok = session.proc.stdin.write(jpegBuffer);
  if (!ok) {
    await once(session.proc.stdin, 'drain');
  }
  session.framesReceived += 1;
  return session.framesReceived;
}

export async function attachRenderAudio(sessionId, wavBuffer) {
  const session = sessions.get(sessionId);
  if (!session) {
    const err = new Error('Render session not found or expired.');
    err.status = 404;
    throw err;
  }
  session.lastTouchAt = Date.now();
  await fs.writeFile(session.audioPath, wavBuffer);
  session.hasAudio = true;
}

export async function finishRenderSession(sessionId) {
  const session = sessions.get(sessionId);
  if (!session) {
    const err = new Error('Render session not found or expired.');
    err.status = 404;
    throw err;
  }

  try {
    if (!session.isStdinClosed()) {
      session.markStdinClosed();
      session.proc.stdin.end();
    }
    await session.exitPromise;

    if (session.getExitErr() || session.getExitCode() !== 0) {
      throw new Error(session.getStderr().slice(-1000) || 'FFmpeg video encoding failed.');
    }

    if (session.hasAudio) {
      const audioArgs =
        session.format === 'webm'
          ? ['-c:a', 'libopus', '-b:a', '128k']
          : ['-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart'];
      await runFfmpegArgs([
        '-y',
        '-i', session.videoOnlyPath,
        '-i', session.audioPath,
        '-c:v', 'copy',
        ...audioArgs,
        '-shortest',
        session.finalPath,
      ]);
    } else if (session.format === 'mp4') {
      await runFfmpegArgs([
        '-y',
        '-i', session.videoOnlyPath,
        '-c:v', 'copy',
        '-movflags', '+faststart',
        session.finalPath,
      ]);
    } else {
      await fs.copyFile(session.videoOnlyPath, session.finalPath);
    }

    sessions.delete(sessionId);
    releaseSlot(session);

    return {
      filePath: session.finalPath,
      format: session.format,
      cleanup: () => fs.rm(session.tmpDir, { recursive: true, force: true }).catch(() => {}),
    };
  } catch (err) {
    await cancelRenderSession(sessionId);
    throw err;
  }
}

export async function cancelRenderSession(sessionId) {
  const session = sessions.get(sessionId);
  if (!session) return false;
  sessions.delete(sessionId);
  try {
    if (!session.isStdinClosed()) {
      session.markStdinClosed();
      session.proc.stdin.destroy();
    }
    if (session.getExitCode() === null) {
      session.proc.kill('SIGKILL');
    }
  } catch {}
  await session.exitPromise.catch(() => {});
  releaseSlot(session);
  await fs.rm(session.tmpDir, { recursive: true, force: true }).catch(() => {});
  return true;
}

// Reap stale abandoned sessions every 60s
const reaper = setInterval(() => {
  const now = Date.now();
  for (const [id, s] of sessions) {
    if (now - s.lastTouchAt > RENDER_SESSION_TTL_MS) {
      cancelRenderSession(id).catch(() => {});
    }
  }
}, 60_000);
reaper.unref?.();
