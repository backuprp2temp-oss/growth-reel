import cors from 'cors';
import express from 'express';
import path from 'node:path';
import { DIST_DIR, HOST, PORT } from './config.js';
import exportRoutes from './routes/export.js';
import healthRoutes from './routes/health.js';
import mediaRoutes from './routes/media.js';
import postsRoutes from './routes/posts.js';
import profileRoutes from './routes/profile.js';
import { createCorsOptions } from './utils/security.js';

const app = express();
app.disable('x-powered-by');
app.use(cors(createCorsOptions()));
app.use(express.json({ limit: '4mb' }));

// Security headers for API responses
app.use('/api', (_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  next();
});

app.use('/api', healthRoutes);
app.use('/api', mediaRoutes);
app.use('/api', profileRoutes);
app.use('/api', postsRoutes);
app.use('/api', exportRoutes);

// Serve built frontend in production
app.use(express.static(DIST_DIR));
app.get('/{*splat}', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(DIST_DIR, 'index.html'), (err) => {
    if (err) res.status(404).send('Run npm run build first or use npm run dev');
  });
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
  const status = Number(err?.status) || 500;
  return res.status(status).json({ error: err?.message || 'Internal server error.' });
});

app.listen(PORT, HOST, () => {
  console.log(`GrowthReel server listening on http://${HOST}:${PORT}`);
});
