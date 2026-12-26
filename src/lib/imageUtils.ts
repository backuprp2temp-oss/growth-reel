/**
 * Compresses a user-selected image file to a bounded-resolution Data URL
 * so screenshots stay crisp on 1080p canvas without bloating memory or IndexedDB.
 */
export async function compressImageFile(
  file: File,
  maxDimension = 1600,
  quality = 0.86
): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read image file.'));
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });

  // Skip resizing tiny images or SVGs
  if (file.type === 'image/svg+xml' || file.size < 180_000) {
    return dataUrl;
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image.'));
      el.src = dataUrl;
    });

    const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
    if (scale >= 0.99 && file.size < 450_000) {
      return dataUrl;
    }

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return dataUrl;

    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const preserveAlpha = file.type === 'image/png' || file.type === 'image/webp';
    const mime = preserveAlpha ? 'image/webp' : 'image/jpeg';
    const compressed = canvas.toDataURL(mime, quality);
    return compressed.length < dataUrl.length ? compressed : dataUrl;
  } catch {
    return dataUrl;
  }
}
