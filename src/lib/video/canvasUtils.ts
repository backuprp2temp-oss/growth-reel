import { CardStyle, ThemePalette } from '../../types';
import { ImageCache } from './imageCache';

export function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

export function truncateToWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let s = text;
  while (s.length > 0 && ctx.measureText(`${s}…`).width > maxWidth) {
    s = s.slice(0, -1).trimEnd();
  }
  return s ? `${s}…` : '';
}

export function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const paragraphs = String(text || '').split('\n');
  const lines: string[] = [];
  let truncated = false;

  for (let pi = 0; pi < paragraphs.length; pi++) {
    const para = paragraphs[pi];
    if (!para.trim()) {
      if (lines.length < maxLines) lines.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';
    for (let wi = 0; wi < words.length; wi++) {
      const word = words[wi];
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width <= maxWidth) {
        current = test;
      } else {
        if (current) lines.push(current);
        current = word;
        if (lines.length >= maxLines) {
          truncated = true;
          break;
        }
      }
    }
    if (current && lines.length < maxLines) {
      lines.push(current);
    } else if (current && lines.length >= maxLines) {
      truncated = true;
    }
    if (lines.length >= maxLines) {
      if (pi < paragraphs.length - 1) truncated = true;
      break;
    }
  }

  const finalLines = lines.slice(0, maxLines);
  if (truncated && finalLines.length > 0) {
    const lastIdx = finalLines.length - 1;
    finalLines[lastIdx] = truncateToWidth(
      ctx,
      finalLines[lastIdx].replace(/[.,;:\s]+$/, '') + '…',
      maxWidth
    );
  }
  return finalLines;
}

export function getCardSurfaceColors(cardStyle: CardStyle, theme: ThemePalette) {
  if (cardStyle === 'dark') {
    return {
      fill: '#111418',
      border: 'rgba(255, 255, 255, 0.14)',
      title: '#f8fafc',
      body: '#e5e7eb',
      muted: '#9ca3af',
      metric: '#ffffff',
      mediaBorder: 'rgba(255, 255, 255, 0.10)',
      shadow: 'rgba(0, 0, 0, 0.60)',
    };
  }
  if (cardStyle === 'glass') {
    return theme.isLight
      ? {
          fill: 'rgba(255, 255, 255, 0.82)',
          border: 'rgba(15, 23, 42, 0.16)',
          title: '#0f172a',
          body: '#1e293b',
          muted: '#475569',
          metric: '#020617',
          mediaBorder: 'rgba(15, 23, 42, 0.12)',
          shadow: 'rgba(15, 23, 42, 0.18)',
        }
      : {
          fill: 'rgba(16, 20, 26, 0.84)',
          border: theme.badgeBorder,
          title: '#f8fafc',
          body: '#e2e8f0',
          muted: '#a1a1aa',
          metric: '#ffffff',
          mediaBorder: 'rgba(255, 255, 255, 0.12)',
          shadow: 'rgba(0, 0, 0, 0.56)',
        };
  }
  return {
    fill: '#ffffff',
    border: 'rgba(15, 23, 42, 0.08)',
    title: '#0f1419',
    body: '#0f1419',
    muted: '#536471',
    metric: '#09090b',
    mediaBorder: 'rgba(15, 20, 25, 0.09)',
    shadow: theme.isLight ? 'rgba(15, 23, 42, 0.20)' : 'rgba(0, 0, 0, 0.50)',
  };
}

export function drawCircularAvatar(
  ctx: CanvasRenderingContext2D,
  imageCache: ImageCache,
  url: string,
  fallbackText: string,
  cx: number,
  cy: number,
  r: number,
  theme: ThemePalette
): void {
  const img = imageCache.get(url);
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();

  if (img) {
    const ratio = Math.max((r * 2) / img.width, (r * 2) / img.height);
    const dw = img.width * ratio;
    const dh = img.height * ratio;
    ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh);
  } else {
    const grad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    grad.addColorStop(0, theme.isLight ? '#1f2937' : theme.badgeBg);
    grad.addColorStop(1, theme.lineGlowInner);
    ctx.fillStyle = grad;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${r * 0.85}px Inter, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText((fallbackText.slice(0, 2) || 'X').toUpperCase(), cx, cy + r * 0.05);
  }
  ctx.restore();
}

export function drawVerifiedBadge(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number
): void {
  ctx.save();
  ctx.fillStyle = '#1d9bf0';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(2, r * 0.22);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.42, cy + r * 0.02);
  ctx.lineTo(cx - r * 0.12, cy + r * 0.34);
  ctx.lineTo(cx + r * 0.45, cy - r * 0.3);
  ctx.stroke();
  ctx.restore();
}

export function drawHeartIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  s: number,
  color: string
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.5, s * 0.115);
  ctx.translate(cx, cy);
  const r = s * 0.48;
  ctx.beginPath();
  ctx.moveTo(0, r * 0.8);
  ctx.bezierCurveTo(-r * 1.15, r * 0.1, -r * 1.1, -r * 0.85, 0, -r * 0.3);
  ctx.bezierCurveTo(r * 1.1, -r * 0.85, r * 1.15, r * 0.1, 0, r * 0.8);
  ctx.stroke();
  ctx.restore();
}

export function drawRetweetIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  s: number,
  color: string
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.5, s * 0.115);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const w = s * 0.55;
  const h = s * 0.36;
  ctx.beginPath();
  ctx.moveTo(cx - w, cy - h * 0.2);
  ctx.lineTo(cx - w, cy - h);
  ctx.lineTo(cx + w * 0.55, cy - h);
  ctx.moveTo(cx + w * 0.25, cy - h - s * 0.18);
  ctx.lineTo(cx + w * 0.55, cy - h);
  ctx.lineTo(cx + w * 0.25, cy - h + s * 0.18);
  ctx.moveTo(cx + w, cy + h * 0.2);
  ctx.lineTo(cx + w, cy + h);
  ctx.lineTo(cx - w * 0.55, cy + h);
  ctx.moveTo(cx - w * 0.25, cy + h - s * 0.18);
  ctx.lineTo(cx - w * 0.55, cy + h);
  ctx.lineTo(cx - w * 0.25, cy + h + s * 0.18);
  ctx.stroke();
  ctx.restore();
}

export function drawReplyIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  s: number,
  color: string
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.5, s * 0.115);
  ctx.lineJoin = 'round';
  const r = s * 0.44;
  ctx.beginPath();
  ctx.arc(cx, cy - r * 0.08, r, Math.PI * 0.8, Math.PI * 0.28, false);
  ctx.lineTo(cx - r * 0.8, cy + r * 0.88);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

export function drawBookmarkIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  s: number,
  color: string
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(1.5, s * 0.115);
  ctx.lineJoin = 'round';
  const w = s * 0.34;
  const h = s * 0.46;
  ctx.beginPath();
  ctx.moveTo(cx - w, cy - h);
  ctx.lineTo(cx + w, cy - h);
  ctx.lineTo(cx + w, cy + h);
  ctx.lineTo(cx, cy + h * 0.35);
  ctx.lineTo(cx - w, cy + h);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

/**
 * Traces a smooth Catmull-Rom-like quadratic path through polyline points
 * without overshooting wildly at steep growth spikes.
 */
export function traceSmoothPath(
  ctx: CanvasRenderingContext2D,
  pts: Array<{ x: number; y: number }>,
  smooth: boolean
): void {
  if (pts.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  if (!smooth || pts.length < 3) {
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    return;
  }
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i].x + pts[i + 1].x) * 0.5;
    const my = (pts[i].y + pts[i + 1].y) * 0.5;
    ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
  }
  const last = pts[pts.length - 1];
  ctx.lineTo(last.x, last.y);
}
