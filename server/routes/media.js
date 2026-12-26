import { Router } from 'express';
import { fetchAvatarBuffer, generateSvgAvatar } from '../services/xClient.js';
import {
  cleanHandle,
  hasValidImageMagicBytes,
  isAllowedImageUrl,
} from '../utils/security.js';

const router = Router();

router.get('/avatar/:username', async (req, res) => {
  const handle = cleanHandle(req.params.username);
  if (!handle) {
    res.setHeader('Content-Type', 'image/svg+xml');
    return res.send(generateSvgAvatar('X'));
  }

  const avatar = await fetchAvatarBuffer(handle);
  if (avatar && hasValidImageMagicBytes(avatar.buffer)) {
    res.setHeader('Content-Type', avatar.contentType);
    res.setHeader('Cache-Control', 'public, max-age=600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(avatar.buffer);
  }

  res.setHeader('Content-Type', 'image/svg+xml');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.send(generateSvgAvatar(handle));
});

router.get('/image-proxy', async (req, res) => {
  const rawUrl = String(req.query.url || '');
  if (!isAllowedImageUrl(rawUrl)) {
    return res.status(400).json({ error: 'Only HTTPS X/Twitter media URLs are permitted.' });
  }

  const candidates = [rawUrl];
  if (rawUrl.includes('pbs.twimg.com') && rawUrl.includes('name=orig')) {
    candidates.push(rawUrl.replace('name=orig', 'name=large'));
  }

  for (const target of candidates) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      let currentUrl = target;
      let upstream = null;

      // Follow up to 2 redirects manually, validating every hop against the allowlist
      for (let hop = 0; hop < 3; hop++) {
        if (!isAllowedImageUrl(currentUrl)) {
          upstream = null;
          break;
        }
        upstream = await fetch(currentUrl, {
          signal: controller.signal,
          redirect: 'manual',
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            Referer: 'https://x.com/',
          },
        });
        if (upstream.status >= 300 && upstream.status < 400) {
          const loc = upstream.headers.get('location');
          if (!loc) {
            upstream = null;
            break;
          }
          currentUrl = new URL(loc, currentUrl).toString();
          upstream = null;
          continue;
        }
        break;
      }

      if (!upstream || !upstream.ok) continue;
      const contentType = upstream.headers.get('content-type') || 'image/jpeg';
      if (!contentType.startsWith('image/')) {
        return res.status(415).json({ error: 'Target is not a valid raster image.' });
      }
      const buffer = Buffer.from(await upstream.arrayBuffer());
      if (buffer.length > 10 * 1024 * 1024) continue;
      if (!hasValidImageMagicBytes(buffer)) {
        return res.status(415).json({ error: 'Response bytes do not match a valid image format.' });
      }

      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=1800');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.send(buffer);
    } catch {
      // Try fallback candidate
    } finally {
      clearTimeout(timer);
    }
  }

  return res.status(502).json({ error: 'Could not proxy image.' });
});

export default router;
