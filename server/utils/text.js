/**
 * Decode common HTML entities returned by X / FxTwitter APIs.
 * @param {string} str
 * @returns {string}
 */
export function decodeHtmlEntities(str = '') {
  return String(str)
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#(\d+);/g, (_m, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n > 0 && n < 0x10ffff ? String.fromCodePoint(n) : '';
    });
}

/**
 * Clean up tweet body text: strip t.co/article URLs, decode entities, collapse redundant spaces.
 * @param {string} raw
 * @returns {string}
 */
export function cleanTweetText(raw = '') {
  return decodeHtmlEntities(String(raw))
    .replace(/https?:\/\/t\.co\/\S+/g, '')
    .replace(/https?:\/\/x\.com\/i\/article\/\S+/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Escape text safely for interpolation into SVG/XML templates.
 * @param {string} str
 * @returns {string}
 */
export function escapeXml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function formatDurationBadge(seconds) {
  const s = Math.round(Number(seconds) || 0);
  if (s <= 0) return undefined;
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export function extractArticleCover(article) {
  if (!article) return undefined;
  const direct =
    article.cover_media?.media_info?.original_img_url ||
    article.cover_media?.url ||
    article.cover_media?.media_url_https;
  if (typeof direct === 'string' && direct.startsWith('https://')) return direct;

  if (Array.isArray(article.media_entities)) {
    for (const ent of article.media_entities) {
      const candidate =
        ent?.media_info?.original_img_url ||
        ent?.url ||
        ent?.media_url_https;
      if (typeof candidate === 'string' && candidate.startsWith('https://')) return candidate;
    }
  }
  return undefined;
}
