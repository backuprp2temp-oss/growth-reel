import cors from 'cors';
import express from 'express';
import exportRoutes from './routes/export.js';
import healthRoutes from './routes/health.js';
import mediaRoutes from './routes/media.js';
import postsRoutes from './routes/posts.js';
import profileRoutes from './routes/profile.js';
import { createCorsOptionsDelegate } from './utils/security.js';

export function createApiApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(cors(createCorsOptionsDelegate()));
  app.use(express.json({ limit: '4mb' }));

  app.use('/api', (_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  app.use('/api', healthRoutes);
  app.use('/api', mediaRoutes);
  app.use('/api', profileRoutes);
  app.use('/api', postsRoutes);
  app.use('/api', exportRoutes);

  // Clean JSON 404 for unknown API paths (never return SPA HTML for /api/*)
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Clean JSON error handler (handles Multer LIMIT_FILE_SIZE, invalid JSON, etc.)
  app.use((err, _req, res, _next) => {
    if (res.headersSent) return;
    if (err?.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: 'Uploaded file exceeds the maximum allowed size.' });
    }
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON request body.' });
    }
    console.error('API error:', err);
    const status = Number(err?.status) || 500;
    return res.status(status).json({ error: err?.message || 'Internal server error.' });
  });

  return app;
}
