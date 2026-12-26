import { describe, expect, it } from 'vitest';
import { cleanHandle, sanitizeFilename } from '../shared/handle.mjs';
import { BoundedTTLCache } from '../server/utils/cache.js';
import { hasValidImageMagicBytes, isAllowedImageUrl } from '../server/utils/security.js';
import { cleanTweetText, decodeHtmlEntities, escapeXml } from '../server/utils/text.js';

describe('shared handle helpers', () => {
  it('cleans URLs, @ prefixes, query params, and caps length', () => {
    expect(cleanHandle('https://x.com/levelsio/status/123?s=20')).toBe('levelsio');
    expect(cleanHandle('  @@vercel_dev#top ')).toBe('vercel_dev');
    expect(cleanHandle('a'.repeat(40))).toHaveLength(15);
    expect(cleanHandle('!!!')).toBe('');
  });

  it('sanitizes filenames safely', () => {
    expect(sanitizeFilename('My/Crazy Handle:2026')).toBe('my-crazy-handle-2026');
    expect(sanitizeFilename('///', 'fallback')).toBe('fallback');
  });
});

describe('server SSRF and media security helpers', () => {
  it('allows only HTTPS X/Twitter media hosts', () => {
    expect(isAllowedImageUrl('https://pbs.twimg.com/media/abc.jpg')).toBe(true);
    expect(isAllowedImageUrl('https://unavatar.io/x/vercel')).toBe(true);
    expect(isAllowedImageUrl('http://pbs.twimg.com/media/abc.jpg')).toBe(false);
    expect(isAllowedImageUrl('https://169.254.169.254/latest/meta-data/')).toBe(false);
    expect(isAllowedImageUrl('https://172.16.0.1/secret.png')).toBe(false);
    expect(isAllowedImageUrl('https://[::1]/local.png')).toBe(false);
    expect(isAllowedImageUrl('https://2130706433/int-ip.png')).toBe(false);
    expect(isAllowedImageUrl('https://evil.com/pbs.twimg.com.jpg')).toBe(false);
    expect(isAllowedImageUrl('https://user:pass@pbs.twimg.com/media/a.jpg')).toBe(false);
  });

  it('validates real raster image magic bytes', () => {
    expect(hasValidImageMagicBytes(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe(true);
    expect(hasValidImageMagicBytes(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]))).toBe(true);
    expect(hasValidImageMagicBytes(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBe(false);
    expect(hasValidImageMagicBytes(Buffer.from('<html>not image</html>'))).toBe(false);
  });
});

describe('BoundedTTLCache', () => {
  it('evicts oldest entry when maxEntries is exceeded', () => {
    const cache = new BoundedTTLCache(2, 60_000);
    cache.set('a', 1);
    cache.set('b', 2);
    expect(cache.get('a')).toBe(1); // touch 'a' so 'b' becomes oldest
    cache.set('c', 3);
    expect(cache.size).toBe(2);
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe(1);
    expect(cache.get('c')).toBe(3);
  });
});

describe('text sanitization utilities', () => {
  it('decodes entities and strips t.co URLs cleanly', () => {
    expect(decodeHtmlEntities('A &amp; B &lt;3 &quot;hi&quot;')).toBe('A & B <3 "hi"');
    expect(cleanTweetText('Launch day &amp; demo! https://t.co/xyz123   woo')).toBe('Launch day & demo! woo');
    expect(escapeXml('<script>"&\'')).toBe('&lt;script&gt;&quot;&amp;&apos;');
  });
});
