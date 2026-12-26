/**
 * @param {string} [raw]
 * @returns {string}
 */
export function cleanHandle(raw = '') {
  return String(raw)
    .trim()
    .replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i, '')
    .replace(/^@+/, '')
    .split(/[/?#]/)[0]
    .replace(/[^a-zA-Z0-9_]/g, '')
    .slice(0, 15);
}

/**
 * @param {string} [raw]
 * @param {string} [fallback]
 * @returns {string}
 */
export function sanitizeFilename(raw = '', fallback = 'growthreel') {
  const cleaned = String(raw)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || fallback;
}
