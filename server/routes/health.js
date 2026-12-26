import { Router } from 'express';
import { checkFfmpeg, getActiveFfmpegJobs } from '../services/ffmpeg.js';

const router = Router();

router.get('/health', async (_req, res) => {
  res.json({
    ok: true,
    ffmpeg: await checkFfmpeg(),
    activeRenders: getActiveFfmpegJobs(),
  });
});

export default router;
