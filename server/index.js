import express from 'express';
import path from 'node:path';
import { createApiApp } from './app.js';
import { DIST_DIR, HOST, PORT } from './config.js';

const app = createApiApp();

// Serve built frontend in standalone local production mode
app.use(express.static(DIST_DIR));
app.get('/{*splat}', (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(DIST_DIR, 'index.html'), (err) => {
    if (err) res.status(404).send('Run npm run build first or use npm run dev');
  });
});

app.listen(PORT, HOST, () => {
  console.log(`GrowthReel server listening on http://${HOST}:${PORT}`);
});
