import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const PORT = Number(process.env.PORT) || 3001;
export const HOST = process.env.HOST || '127.0.0.1';
export const DIST_DIR = path.resolve(__dirname, '../dist');

export const FX_BASE = 'https://api.fxtwitter.com/2';
export const CACHE_TTL_MS = 1000 * 60 * 5;
export const AVATAR_CACHE_TTL_MS = 1000 * 60 * 10;

export const ALLOWED_IMAGE_HOSTS = ['twimg.com', 'unavatar.io'];

export const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  `http://localhost:${PORT}`,
  `http://127.0.0.1:${PORT}`,
  ...(process.env.VERCEL_URL ? [`https://${process.env.VERCEL_URL}`] : []),
  ...(process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? [`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`]
    : []),
];

export function getAllowedOrigins() {
  const env = process.env.ALLOWED_ORIGINS;
  if (!env) return DEFAULT_ALLOWED_ORIGINS;
  return env
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export const MAX_CONCURRENT_FFMPEG = 2;
export const MAX_UPLOAD_BYTES = 120 * 1024 * 1024;
export const MAX_AUDIO_BYTES = 40 * 1024 * 1024;
export const RENDER_SESSION_TTL_MS = 1000 * 60 * 5;
