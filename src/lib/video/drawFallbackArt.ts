import { CardStyle, MilestonePost, ThemePalette } from '../../types';
import { formatCompact } from '../format';
import { roundRectPath, wrapText } from './canvasUtils';
import { ImageCache } from './imageCache';

/**
 * Renders either the milestone's real image/screenshot or an honest, topic-agnostic
 * editorial visual card (no fabricated financial placeholder screenshots).
 */
export function drawMilestoneMedia(
  ctx: CanvasRenderingContext2D,
  imageCache: ImageCache,
  x: number,
  y: number,
  w: number,
  h: number,
  m: MilestonePost,
  theme: ThemePalette,
  cardStyle: CardStyle,
  scaleUnit: number
): void {
  const img = imageCache.get(m.imageUrl);
  if (img) {
    const ratio = Math.max(w / img.width, h / img.height);
    const dw = img.width * ratio;
    const dh = img.height * ratio;
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    return;
  }

  const isDarkSurface = cardStyle === 'dark' || (cardStyle === 'glass' && !theme.isLight);
  const accent = isDarkSurface
    ? theme.isLight
      ? '#e2e8f0'
      : theme.lineGlowInner
    : theme.isLight
    ? '#0f172a'
    : theme.lineGlowInner;
  const softBg = isDarkSurface ? '#0b0e13' : '#f1f5f9';
  const softBorder = isDarkSurface ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.09)';

  switch (m.artType) {
    case 'article': {
      ctx.fillStyle = isDarkSurface ? '#141920' : '#f8fafc';
      ctx.fillRect(x, y, w, h);

      // Top editorial stripe
      ctx.fillStyle = accent;
      ctx.fillRect(x, y, w, Math.max(4, h * 0.032));

      const pad = w * 0.07;
      const badgeFont = Math.max(9, 17 * scaleUnit);
      ctx.font = `700 ${badgeFont}px Inter, sans-serif`;
      const badgeLabel = 'ARTICLE';
      const badgeW = ctx.measureText(badgeLabel).width + 24 * scaleUnit;
      const badgeH = Math.max(18, h * 0.11);
      ctx.fillStyle = isDarkSurface ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.08)';
      roundRectPath(ctx, x + pad, y + h * 0.12, badgeW, badgeH, 6 * scaleUnit);
      ctx.fill();
      ctx.fillStyle = accent;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badgeLabel, x + pad + badgeW / 2, y + h * 0.12 + badgeH / 2 + 0.5);
      ctx.textAlign = 'left';

      // Real post headline preview (honest content!)
      ctx.fillStyle = isDarkSurface ? '#f8fafc' : '#0f172a';
      const titleSize = Math.max(11, Math.min(34, h * 0.125));
      ctx.font = `700 ${titleSize}px Inter, sans-serif`;
      ctx.textBaseline = 'top';
      const lines = wrapText(ctx, m.text || 'Featured X Article', w - pad * 2, 2);
      lines.forEach((line, idx) => {
        ctx.fillText(line, x + pad, y + h * 0.34 + idx * titleSize * 1.24);
      });

      // Subtle body rules
      ctx.fillStyle = isDarkSurface ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.14)';
      ctx.fillRect(x + pad, y + h * 0.74, w * 0.76, Math.max(3, h * 0.032));
      ctx.fillRect(x + pad, y + h * 0.82, w * 0.54, Math.max(3, h * 0.032));
      break;
    }

    case 'podcast': {
      const bg = ctx.createLinearGradient(x, y, x + w, y + h);
      bg.addColorStop(0, '#0c0d10');
      bg.addColorStop(1, '#1a1c22');
      ctx.fillStyle = bg;
      ctx.fillRect(x, y, w, h);

      // Theme-matched ambient bokeh
      const g1 = ctx.createRadialGradient(x + w * 0.25, y + h * 0.28, 0, x + w * 0.25, y + h * 0.28, w * 0.42);
      g1.addColorStop(0, theme.isLight ? 'rgba(148,163,184,0.22)' : theme.cursorHalo);
      g1.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g1;
      ctx.fillRect(x, y, w, h);

      // Clean centered waveform bars
      const barCount = 24;
      const barGap = w * 0.012;
      const totalBarW = w * 0.72;
      const barW = Math.max(2, (totalBarW - barGap * (barCount - 1)) / barCount);
      const startX = x + (w - totalBarW) / 2;
      const centerY = y + h * 0.5;
      ctx.fillStyle = theme.isLight ? '#e2e8f0' : theme.lineGlowInner;

      for (let i = 0; i < barCount; i++) {
        const amp = 0.14 + Math.abs(Math.sin(i * 0.65 + 0.8)) * 0.44;
        const bh = Math.max(4, h * amp);
        roundRectPath(ctx, startX + i * (barW + barGap), centerY - bh / 2, barW, bh, barW / 2);
        ctx.fill();
      }
      break;
    }

    case 'video': {
      const bg = ctx.createLinearGradient(x, y, x + w, y + h);
      bg.addColorStop(0, '#0b0e14');
      bg.addColorStop(1, '#1b2029');
      ctx.fillStyle = bg;
      ctx.fillRect(x, y, w, h);

      // Subtle frame corner marks
      const g = ctx.createRadialGradient(x + w * 0.5, y + h * 0.5, 0, x + w * 0.5, y + h * 0.5, w * 0.48);
      g.addColorStop(0, theme.isLight ? 'rgba(255,255,255,0.12)' : theme.cursorHalo);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);

      // Clean play circle
      const r = Math.min(w, h) * 0.17;
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.beginPath();
      ctx.arc(x + w * 0.5, y + h * 0.5, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.38)';
      ctx.lineWidth = Math.max(1.5, 2.5 * scaleUnit);
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      const pr = r * 0.42;
      ctx.beginPath();
      ctx.moveTo(x + w * 0.5 - pr * 0.65, y + h * 0.5 - pr);
      ctx.lineTo(x + w * 0.5 + pr * 1.1, y + h * 0.5);
      ctx.lineTo(x + w * 0.5 - pr * 0.65, y + h * 0.5 + pr);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case 'grid': {
      ctx.fillStyle = softBg;
      ctx.fillRect(x, y, w, h);
      const cols = 4;
      const rows = 2;
      const pad = Math.max(6, w * 0.032);
      const cw = (w - pad * (cols + 1)) / cols;
      const ch = (h - pad * (rows + 1)) / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const bx = x + pad + c * (cw + pad);
          const by = y + pad + r * (ch + pad);
          ctx.fillStyle = isDarkSurface ? '#181d25' : '#ffffff';
          roundRectPath(ctx, bx, by, cw, ch, Math.max(4, 10 * scaleUnit));
          ctx.fill();
          ctx.strokeStyle = softBorder;
          ctx.lineWidth = 1;
          ctx.stroke();

          ctx.fillStyle = accent;
          ctx.globalAlpha = 0.25 + ((r * cols + c) % 4) * 0.18;
          ctx.beginPath();
          ctx.arc(bx + cw * 0.5, by + ch * 0.44, Math.min(cw, ch) * 0.22, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
          ctx.fillStyle = isDarkSurface ? 'rgba(255,255,255,0.16)' : 'rgba(15,23,42,0.14)';
          ctx.fillRect(bx + cw * 0.22, by + ch * 0.74, cw * 0.56, Math.max(2, ch * 0.08));
        }
      }
      break;
    }

    case 'spotlight': {
      const grad = ctx.createLinearGradient(x, y, x + w, y + h);
      grad.addColorStop(0, theme.isLight ? '#111827' : theme.bgCenter);
      grad.addColorStop(1, theme.isLight ? '#1f2937' : '#090a0d');
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, w, h);

      const labelSize = Math.max(10, Math.min(26, h * 0.10));
      ctx.fillStyle = 'rgba(255,255,255,0.68)';
      ctx.font = `600 ${labelSize}px Inter, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(m.dateLabel.toUpperCase(), x + w * 0.5, y + h * 0.34);

      const numSize = Math.max(18, Math.min(82, h * 0.36));
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${numSize}px Inter, sans-serif`;
      const mainLabel =
        m.metricType === 'followers'
          ? `+${formatCompact(m.metricValue)}`
          : formatCompact(m.metricValue);
      ctx.fillText(mainLabel, x + w * 0.5, y + h * 0.58);

      ctx.fillStyle = theme.isLight ? '#e2e8f0' : theme.lineGlowInner;
      ctx.font = `600 ${Math.max(10, numSize * 0.26)}px Inter, sans-serif`;
      ctx.fillText(
        m.metricType === 'followers' ? 'new followers' : 'total views',
        x + w * 0.5,
        y + h * 0.78
      );
      break;
    }

    case 'quote':
    default: {
      const bg = ctx.createLinearGradient(x, y, x + w, y + h);
      if (isDarkSurface) {
        bg.addColorStop(0, '#13171e');
        bg.addColorStop(1, '#0b0d11');
      } else {
        bg.addColorStop(0, '#f8fafc');
        bg.addColorStop(1, '#eef2f6');
      }
      ctx.fillStyle = bg;
      ctx.fillRect(x, y, w, h);

      // Clean accent left rule inside quote poster
      const barW = Math.max(3, w * 0.012);
      ctx.fillStyle = accent;
      roundRectPath(ctx, x + w * 0.07, y + h * 0.2, barW, h * 0.6, barW / 2);
      ctx.fill();

      const textX = x + w * 0.115;
      const textMaxW = w * 0.81;
      const fontSize = Math.max(10, Math.min(34, h * 0.13));
      ctx.fillStyle = isDarkSurface ? '#f1f5f9' : '#0f172a';
      ctx.font = `700 ${fontSize}px Inter, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      const lines = wrapText(ctx, m.text || 'Highlight Post', textMaxW, 3);
      const lh = fontSize * 1.3;
      const totalH = lines.length * lh;
      const startY = y + (h - totalH) * 0.48;
      lines.forEach((line, idx) => {
        ctx.fillText(line, textX, startY + idx * lh);
      });
      break;
    }
  }
}
