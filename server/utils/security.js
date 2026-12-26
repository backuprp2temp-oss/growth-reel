import { ALLOWED_IMAGE_HOSTS, getAllowedOrigins } from '../config.js';
export { cleanHandle, sanitizeFilename } from '../../shared/handle.mjs';

/**
 * Strictly allow only HTTPS images hosted on verified X/Twitter media domains or unavatar.io.
 * Prevents SSRF against loopback, RFC1918, IPv6, decimal IPs, and arbitrary internal hosts.
 * @param {string} raw
 * @returns {boolean}
 */
export function isAllowedImageUrl(raw) {
  try {
    const u = new URL(String(raw || ''));
    if (u.protocol !== 'https:') return false;
    if (u.username || u.password) return false;
    if (u.port && u.port !== '443') return false;
    const host = u.hostname.toLowerCase();
    return ALLOWED_IMAGE_HOSTS.some(
      (allowed) => host === allowed || host.endsWith(`.${allowed}`)
    );
  } catch {
    return false;
  }
}

/**
 * Inspect first bytes of an image buffer to verify it is actually a raster image.
 * Rejects HTML/SVG/scripts masquerading with an image Content-Type.
 * @param {Buffer} buf
 * @returns {boolean}
 */
export function hasValidImageMagicBytes(buf) {
  if (!buf || buf.length < 12) return false;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return true;
  }
  // GIF: GIF87a / GIF89a
  if (
    buf[0] === 0x47 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x38 &&
    (buf[4] === 0x37 || buf[4] === 0x39) &&
    buf[5] === 0x61
  ) {
    return true;
  }
  // WebP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return true;
  }
  return false;
}

export function createCorsOptions() {
  const allowedSet = new Set(getAllowedOrigins());
  return {
    origin(origin, callback) {
      if (!origin || allowedSet.has(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    methods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
  };
}

/**
 * Request-aware CORS delegate allowing explicit allowlist origins plus same-host
 * requests on Vercel preview/production/custom domains while blocking cross-site origins.
 */
export function createCorsOptionsDelegate() {
  const allowedSet = new Set(getAllowedOrigins());
  return (req, callback) => {
    const origin = req.headers.origin;
    if (!origin || allowedSet.has(origin)) {
      return callback(null, { origin: true, methods: ['GET', 'POST', 'DELETE', 'OPTIONS'] });
    }
    try {
      const originHost = new URL(origin).host.toLowerCase();
      const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
        .split(',')[0]
        .trim()
        .toLowerCase();
      if (reqHost && originHost === reqHost) {
        return callback(null, { origin: true, methods: ['GET', 'POST', 'DELETE', 'OPTIONS'] });
      }
    } catch {
      // Invalid Origin header
    }
    return callback(null, { origin: false });
  };
}

/**
 * Lightweight in-memory sliding-window rate limiter per IP.
 * @param {{ windowMs: number, max: number, message?: string }} opts
 */
export function createRateLimiter({ windowMs, max, message = 'Too many requests, please wait a moment.' }) {
  const hits = new Map();

  // Periodic cleanup of stale IP buckets
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [ip, timestamps] of hits) {
      const fresh = timestamps.filter((t) => now - t < windowMs);
      if (fresh.length === 0) hits.delete(ip);
      else hits.set(ip, fresh);
    }
  }, Math.max(30_000, windowMs));
  timer.unref?.();

  return (req, res, next) => {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const now = Date.now();
    const list = (hits.get(ip) || []).filter((t) => now - t < windowMs);
    if (list.length >= max) {
      return res.status(429).json({ error: message });
    }
    list.push(now);
    hits.set(ip, list);
    return next();
  };
}
