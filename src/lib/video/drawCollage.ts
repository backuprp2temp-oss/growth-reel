import { CardStyle, MilestonePost, ThemePalette, VideoProjectData } from '../../types';
import { clamp, easeOutBack, easeOutExpo, formatCompact, lerp } from '../format';
import { getCardSurfaceColors, roundRectPath } from './canvasUtils';
import { ChartBox, drawMilestoneDot } from './drawCurve';
import { drawMilestoneMedia } from './drawFallbackArt';
import { ImageCache } from './imageCache';

export function drawRecapCollage(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  imageCache: ImageCache,
  _data: VideoProjectData,
  milestones: MilestonePost[],
  theme: ThemePalette,
  cardStyle: CardStyle,
  chartBox: ChartBox,
  getPointWorld: (p: number) => { x: number; y: number },
  toScreen: (wx: number, wy: number) => { x: number; y: number },
  elapsed: number,
  scaleUnit: number,
  layoutMode: 'landscape' | 'portrait' | 'square',
  allowTilt: boolean
): void {
  const count = milestones.length;
  if (count === 0) return;

  const isPortrait = layoutMode === 'portrait';
  const isSquare = layoutMode === 'square';
  const surface = getCardSurfaceColors(cardStyle, theme);

  // Dynamically fit portrait/square grids strictly ABOVE the finale views stat so nothing EVER clips or overlaps
  const cols = isPortrait ? (count > 6 ? 4 : 3) : isSquare ? Math.min(4, count) : 4;
  const rows = Math.ceil(count / cols);

  let cardW = 212 * scaleUnit;
  let cardH = 200 * scaleUnit;
  let slots: Array<{ m: MilestonePost; anchor: { x: number; y: number }; cx: number; cy: number; idx: number }>;

  if (isPortrait || isSquare) {
    const bandTop = chartBox.bottom + (isPortrait ? 52 : 34) * scaleUnit;
    const bandBottom = height - (isPortrait ? 250 : 210) * scaleUnit;
    const availH = Math.max(160 * scaleUnit, bandBottom - bandTop);
    const availW = width * 0.90;
    const gapX = 18 * scaleUnit;
    const gapY = 20 * scaleUnit;

    const maxCardW = (availW - gapX * (cols - 1)) / cols;
    const maxCardH = (availH - gapY * (rows - 1)) / rows;
    cardW = Math.min(maxCardW, maxCardH * 1.04, (isPortrait ? 260 : 220) * scaleUnit);
    cardH = Math.min(maxCardH, cardW * 0.98);

    const gridTotalW = cols * cardW + (cols - 1) * gapX;
    const gridTotalH = rows * cardH + (rows - 1) * gapY;
    const startX = (width - gridTotalW) / 2 + cardW / 2;
    const startY = bandTop + (availH - gridTotalH) / 2 + cardH / 2;

    slots = milestones.map((m, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      return {
        m,
        anchor: toScreen(getPointWorld(m.progress).x, getPointWorld(m.progress).y),
        cx: startX + col * (cardW + gapX),
        cy: startY + row * (cardH + gapY),
        idx,
      };
    });
  } else {
    // Landscape: alternate above/below cleanly while reserving bottom-right quadrant for finale views stat
    const countScale = count >= 8 ? 0.92 : 1.0;
    cardW = 206 * scaleUnit * countScale;
    cardH = 194 * scaleUnit * countScale;
    const reserveRightX = width - 480 * scaleUnit;

    slots = milestones.map((m, idx) => {
      const anchor = toScreen(getPointWorld(m.progress).x, getPointWorld(m.progress).y);
      const above = idx % 2 === 0;
      const safeMaxX = above ? width - cardW * 0.62 : Math.min(reserveRightX, width - cardW * 0.62);
      const cx = clamp(anchor.x, cardW * 0.62, Math.max(cardW * 0.62, safeMaxX));
      const cy = above
        ? clamp(anchor.y - 210 * scaleUnit, height * 0.34, height * 0.56)
        : clamp(anchor.y + 215 * scaleUnit, height * 0.44, height * 0.82);
      return { m, anchor, cx, cy, idx };
    });

    // Multi-pass repulsion so cards keep clean breathing room
    for (let pass = 0; pass < 10; pass++) {
      for (let i = 0; i < slots.length; i++) {
        for (let j = i + 1; j < slots.length; j++) {
          const a = slots[i];
          const b = slots[j];
          const dx = b.cx - a.cx;
          const dy = b.cy - a.cy;
          const minX = cardW * 1.1;
          const minY = cardH * 0.98;
          if (Math.abs(dx) < minX && Math.abs(dy) < minY) {
            const push = (minX - Math.abs(dx)) * 0.52 * (dx >= 0 ? 1 : -1);
            const maxA = a.idx % 2 === 0 ? width - cardW * 0.62 : reserveRightX;
            const maxB = b.idx % 2 === 0 ? width - cardW * 0.62 : reserveRightX;
            a.cx = clamp(a.cx - push, cardW * 0.6, Math.max(cardW * 0.6, maxA));
            b.cx = clamp(b.cx + push, cardW * 0.6, Math.max(cardW * 0.6, maxB));
          }
        }
      }
    }
  }

  // Connector lines behind Polaroids
  for (const s of slots) {
    const popT = clamp((elapsed - s.idx * 0.12) / 0.34, 0, 1);
    if (popT <= 0.01) continue;
    const eased = easeOutBack(popT);
    const curX = lerp(s.anchor.x, s.cx, Math.min(1, eased));
    const curY = lerp(s.anchor.y, s.cy, Math.min(1, eased));

    ctx.save();
    ctx.globalAlpha = clamp(popT * 1.3, 0, isPortrait || isSquare ? 0.32 : 0.85);
    ctx.strokeStyle = theme.connectorColor;
    ctx.lineWidth = Math.max(2, (isPortrait || isSquare ? 2.4 : 3.8) * scaleUnit);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(s.anchor.x, s.anchor.y);
    ctx.lineTo(curX, curY);
    ctx.stroke();
    ctx.restore();
  }

  // Miniature Polaroid cards
  for (const s of slots) {
    const popT = clamp((elapsed - s.idx * 0.12) / 0.36, 0, 1);
    if (popT <= 0.01) continue;
    const eased = easeOutBack(popT);
    const curX = lerp(s.anchor.x, s.cx, Math.min(1, eased));
    const curY = lerp(s.anchor.y, s.cy, Math.min(1, eased));
    const tilt = allowTilt ? ((s.idx % 2 === 0 ? -1.4 : 1.4) * Math.PI) / 180 : 0;

    ctx.save();
    ctx.translate(curX, curY);
    ctx.rotate(tilt);
    ctx.scale(eased, eased);

    const x = -cardW / 2;
    const y = -cardH / 2;
    ctx.shadowColor = surface.shadow;
    ctx.shadowBlur = 28 * scaleUnit;
    ctx.shadowOffsetY = 10 * scaleUnit;
    roundRectPath(ctx, x, y, cardW, cardH, 18 * scaleUnit);
    ctx.fillStyle = surface.fill;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    roundRectPath(ctx, x, y, cardW, cardH, 18 * scaleUnit);
    ctx.strokeStyle = surface.border;
    ctx.lineWidth = Math.max(1, 1.5 * scaleUnit);
    ctx.stroke();

    const pad = 11 * scaleUnit;
    const footerH = 48 * scaleUnit;
    const imgH = Math.max(40 * scaleUnit, cardH - pad - footerH);
    ctx.save();
    roundRectPath(ctx, x + pad, y + pad, cardW - pad * 2, imgH, 11 * scaleUnit);
    ctx.clip();
    drawMilestoneMedia(
      ctx,
      imageCache,
      x + pad,
      y + pad,
      cardW - pad * 2,
      imgH,
      s.m,
      theme,
      cardStyle,
      scaleUnit * 0.42
    );
    ctx.restore();

    // Auto-fitted mini metric footer
    const labelMain =
      s.m.metricType === 'followers'
        ? `+${formatCompact(s.m.metricValue)}`
        : formatCompact(s.m.metricValue);
    const labelSub = s.m.metricType === 'followers' ? 'followers' : 'views';
    const availW = cardW - pad * 2 - 4 * scaleUnit;
    let mainSize = Math.min(30 * scaleUnit, footerH * 0.62);
    let subSize = mainSize * 0.56;
    const gap = 6 * scaleUnit;

    ctx.font = `900 ${mainSize}px Inter, sans-serif`;
    let mw = ctx.measureText(labelMain).width;
    ctx.font = `600 ${subSize}px Inter, sans-serif`;
    const sw = ctx.measureText(labelSub).width;
    if (mw + gap + sw > availW) {
      const fit = availW / (mw + gap + sw);
      mainSize *= fit;
      subSize *= fit;
      ctx.font = `900 ${mainSize}px Inter, sans-serif`;
      mw = ctx.measureText(labelMain).width;
    }

    const footerY = y + cardH - footerH * 0.48;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = `900 ${mainSize}px Inter, sans-serif`;
    ctx.fillStyle = surface.metric;
    ctx.fillText(labelMain, x + pad + 2 * scaleUnit, footerY);
    ctx.font = `600 ${subSize}px Inter, sans-serif`;
    ctx.fillStyle = surface.muted;
    ctx.fillText(labelSub, x + pad + 2 * scaleUnit + mw + gap, footerY + 1.5 * scaleUnit);

    ctx.restore();
  }

  // Re-emphasize dots using the active theme (fixes emerald ring bleed!)
  for (const s of slots) {
    drawMilestoneDot(ctx, s.anchor.x, s.anchor.y, theme, scaleUnit, 0.9);
  }
}

export function drawFinalViewsStat(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  data: VideoProjectData,
  theme: ThemePalette,
  elapsed: number,
  scaleUnit: number,
  layoutMode: 'landscape' | 'portrait' | 'square',
  outroCta: string,
  showWatermark: boolean
): void {
  const isPortrait = layoutMode === 'portrait';
  const isSquare = layoutMode === 'square';
  const enter = easeOutBack(clamp(elapsed / 0.45, 0, 1));
  const countRoll = easeOutExpo(clamp(elapsed / 0.9, 0, 1));
  const valStr = formatCompact(data.totalViews * countRoll);

  ctx.save();
  const x = isPortrait || isSquare ? width * 0.5 : width - 86 * scaleUnit;
  const y = isPortrait ? height - 130 * scaleUnit : isSquare ? height - 96 * scaleUnit : height - 138 * scaleUnit;

  ctx.translate(x, y);
  ctx.scale(0.88 + 0.12 * enter, 0.88 + 0.12 * enter);
  ctx.globalAlpha = clamp(elapsed / 0.25, 0, 1);

  ctx.textAlign = isPortrait || isSquare ? 'center' : 'right';
  ctx.textBaseline = 'bottom';

  const bigSize = (isPortrait ? 96 : isSquare ? 82 : 114) * scaleUnit;
  ctx.font = `900 ${bigSize}px Inter, sans-serif`;
  ctx.fillStyle = theme.textPrimary;
  if (!theme.isLight) {
    ctx.shadowColor = theme.lineGlowOuter;
    ctx.shadowBlur = 28 * scaleUnit;
  }
  ctx.fillText(valStr, 0, 0);
  ctx.shadowBlur = 0;

  ctx.font = `600 ${(isPortrait ? 28 : isSquare ? 24 : 32) * scaleUnit}px Inter, sans-serif`;
  ctx.fillStyle = theme.textSecondary;
  ctx.fillText(data.totalViewsLabel || 'views across posts', 0, (isPortrait ? 34 : 38) * scaleUnit);

  if (outroCta.trim()) {
    ctx.font = `500 ${(isPortrait ? 23 : 22) * scaleUnit}px Inter, sans-serif`;
    ctx.fillStyle = theme.badgeText;
    ctx.fillText(outroCta.trim(), 0, (isPortrait ? 70 : 72) * scaleUnit);
  }
  ctx.restore();

  if (showWatermark) {
    ctx.save();
    ctx.globalAlpha = 0.42 * clamp(elapsed / 0.4, 0, 1);
    ctx.font = `600 ${18 * scaleUnit}px Inter, sans-serif`;
    ctx.fillStyle = theme.textSecondary;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText('GrowthReel', 48 * scaleUnit, height - 32 * scaleUnit);
    ctx.restore();
  }
}
