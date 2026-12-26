import express, { Router } from 'express';
import multer from 'multer';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import { MAX_AUDIO_BYTES, MAX_UPLOAD_BYTES } from '../config.js';
import {
  attachRenderAudio,
  cancelRenderSession,
  checkFfmpeg,
  createRenderSession,
  finishRenderSession,
  pushRenderFrame,
  transcodeWebmToMp4,
} from '../services/ffmpeg.js';
import { createRateLimiter, sanitizeFilename } from '../utils/security.js';

const router = Router();

const upload = multer({
  dest: os.tmpdir(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
});

const exportLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 12,
  message: 'Export rate limit reached — please wait a moment.',
});

router.post('/transcode-mp4', exportLimiter, upload.single('video'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Missing video upload.' });
  }
  const hasFfmpeg = await checkFfmpeg();
  if (!hasFfmpeg) {
    await fs.rm(req.file.path, { force: true }).catch(() => {});
    return res.status(501).json({ error: 'FFmpeg is not installed on the server.' });
  }

  const abortController = new AbortController();
  const onClose = () => {
    if (!res.writableEnded) abortController.abort();
  };
  req.on('close', onClose);

  try {
    const { outPath, cleanup } = await transcodeWebmToMp4(req.file.path, abortController.signal);
    const safeName = sanitizeFilename(req.body?.filename || 'x-growth-video');
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.mp4"`);
    res.sendFile(outPath, async (err) => {
      await cleanup();
      if (err && !res.headersSent) {
        res.status(500).json({ error: 'Failed to stream transcoded MP4.' });
      }
    });
  } catch (err) {
    const status = err?.status || (abortController.signal.aborted ? 499 : 500);
    if (!res.headersSent) {
      res.status(status).json({ error: err?.message || 'MP4 transcode failed.' });
    }
  } finally {
    req.off('close', onClose);
    await fs.rm(req.file.path, { force: true }).catch(() => {});
  }
});

// Deterministic frame-by-frame render pipeline (zero dropped frames, background-tab safe)
router.post('/render/start', exportLimiter, async (req, res) => {
  const hasFfmpeg = await checkFfmpeg();
  if (!hasFfmpeg) {
    return res.status(501).json({ error: 'FFmpeg is not installed on the server.' });
  }
  try {
    const { fps, format } = req.body || {};
    const session = await createRenderSession({ fps, format });
    return res.json(session);
  } catch (err) {
    return res.status(err?.status || 500).json({ error: err?.message || 'Could not start render session.' });
  }
});

router.post(
  '/render/:id/frame',
  express.raw({ type: ['image/jpeg', 'application/octet-stream'], limit: '8mb' }),
  async (req, res) => {
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || buf.length < 16) {
      return res.status(400).json({ error: 'Invalid JPEG frame payload.' });
    }
    try {
      const count = await pushRenderFrame(req.params.id, buf);
      return res.json({ ok: true, framesReceived: count });
    } catch (err) {
      return res.status(err?.status || 500).json({ error: err?.message || 'Failed to write frame.' });
    }
  }
);

router.post(
  '/render/:id/audio',
  express.raw({ type: ['audio/wav', 'audio/wave', 'application/octet-stream'], limit: MAX_AUDIO_BYTES }),
  async (req, res) => {
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || buf.length < 44) {
      return res.status(400).json({ error: 'Invalid WAV audio payload.' });
    }
    try {
      await attachRenderAudio(req.params.id, buf);
      return res.json({ ok: true });
    } catch (err) {
      return res.status(err?.status || 500).json({ error: err?.message || 'Failed to attach audio.' });
    }
  }
);

router.post('/render/:id/finish', async (req, res) => {
  try {
    const { filePath, format, cleanup } = await finishRenderSession(req.params.id);
    const safeName = sanitizeFilename(req.body?.filename || 'x-growth-video');
    const mime = format === 'webm' ? 'video/webm' : 'video/mp4';
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}.${format}"`);
    res.sendFile(filePath, async (err) => {
      await cleanup();
      if (err && !res.headersSent) {
        res.status(500).json({ error: 'Failed to stream rendered video.' });
      }
    });
  } catch (err) {
    if (!res.headersSent) {
      res.status(err?.status || 500).json({ error: err?.message || 'Render finish failed.' });
    }
  }
});

router.delete('/render/:id', async (req, res) => {
  const cancelled = await cancelRenderSession(req.params.id);
  res.json({ ok: cancelled });
});

export default router;
