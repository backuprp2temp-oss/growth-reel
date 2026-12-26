import { Router } from 'express';
import { enrichPostsByIds, lookupTweetByUrl } from '../services/xClient.js';

const router = Router();

router.post('/enrich-posts', async (req, res) => {
  const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
  const ids = Array.from(
    new Set(
      rawIds
        .map((id) => String(id).replace(/\D/g, ''))
        .filter((id) => id.length >= 5 && id.length <= 25)
    )
  ).slice(0, 12);

  if (ids.length === 0) {
    return res.status(400).json({ error: 'Provide up to 12 valid tweet IDs.' });
  }

  const enriched = await enrichPostsByIds(ids);
  return res.json({ enriched, count: Object.keys(enriched).length });
});

router.get('/tweet', async (req, res) => {
  const rawUrl = String(req.query.url || '').trim();
  const result = await lookupTweetByUrl(rawUrl);
  if (result.error === 'invalid') {
    return res.status(400).json({
      error: 'Paste a valid X post URL like https://x.com/user/status/123456',
    });
  }
  if (result.error || !result.data) {
    return res.status(502).json({
      error: 'Could not reach that X post right now. Please double-check the URL.',
    });
  }
  return res.json(result.data);
});

export default router;
