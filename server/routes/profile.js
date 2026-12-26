import { Router } from 'express';
import { scanAccountProfile } from '../services/xClient.js';
import { cleanHandle, createRateLimiter } from '../utils/security.js';

const router = Router();
const profileLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 20,
  message: 'Too many profile scans — please wait a minute.',
});

router.get('/profile/:username', profileLimiter, async (req, res) => {
  const handle = cleanHandle(req.params.username);
  if (!handle) {
    return res.status(400).json({ error: 'Please enter a valid X username.' });
  }
  const result = await scanAccountProfile(handle, req.query.refresh === '1');
  if (result.status !== 200) {
    return res.status(result.status).json({ error: result.error });
  }
  return res.json(result.data);
});

router.get('/profile/:username/stream', profileLimiter, async (req, res) => {
  const handle = cleanHandle(req.params.username);
  if (!handle) {
    return res.status(400).json({ error: 'Please enter a valid X username.' });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let closed = false;
  req.on('close', () => {
    closed = true;
  });

  const sendEvent = (event, data) => {
    if (closed) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const result = await scanAccountProfile(handle, req.query.refresh === '1', (progress) => {
      sendEvent('progress', progress);
    });
    if (result.status !== 200) {
      sendEvent('error', { status: result.status, error: result.error });
    } else {
      sendEvent('result', result.data);
    }
  } catch (err) {
    sendEvent('error', { status: 500, error: err?.message || 'Unexpected error scanning profile.' });
  } finally {
    if (!closed) res.end();
  }
});

export default router;
