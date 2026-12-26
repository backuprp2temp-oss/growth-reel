import { CardStyle, MilestonePost, ThemePalette, VideoProjectData } from '../../types';
import { clamp, easeOutCubic, easeOutExpo, formatCompact, formatInt, lerp } from '../format';
import {
  drawBookmarkIcon,
  drawCircularAvatar,
  drawHeartIcon,
  drawReplyIcon,
  drawRetweetIcon,
  drawVerifiedBadge,
  getCardSurfaceColors,
  roundRectPath,
  truncateToWidth,
  wrapText,
} from './canvasUtils';
import { drawMilestoneMedia } from './drawFallbackArt';
import { ImageCache } from './imageCache';

export function drawActivePostCard(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  imageCache: ImageCache,
  data: VideoProjectData,
  m: MilestonePost,
  theme: ThemePalette,
  cardStyle: CardStyle,
  anchor: { x: number; y: number },
  alpha: number,
  localT: number,
  scaleUnit: number,
  layoutMode: 'landscape' | 'portrait' | 'square',
  allowTilt: boolean,
  showAllMetrics: boolean
): void {
  const isPortrait = layoutMode === 'portrait';
  const isSquare = layoutMode === 'square';
  const cardW = (isPortrait ? 880 : isSquare ? 720 : 815) * scaleUnit;
  const cardH = (isPortrait ? 820 : isSquare ? 620 : 865) * scaleUnit;
  const targetX = isPortrait ? width * 0.5 : isSquare ? width * 0.57 : width * 0.725;
  const targetY = isPortrait ? height * 0.70 : isSquare ? height * 0.58 : height * 0.505;
  const tiltRad = allowTilt ? (m.tiltDeg * Math.PI) / 180 : 0;

  const animScale = clamp(alpha, 0, 1.07);
  const easedMove = easeOutCubic(Math.min(1, alpha));
  const curX = lerp(anchor.x, targetX, easedMove);
  const curY = lerp(anchor.y, targetY, easedMove);

  const surface = getCardSurfaceColors(cardStyle, theme);

  // Crisp angled connector line
  const lineTargetX = isPortrait ? curX : curX - cardW * 0.44;
  const lineTargetY = isPortrait ? curY - cardH * 0.42 : curY + cardH * 0.14;

  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.strokeStyle = theme.connectorColor;
  ctx.lineWidth = Math.max(3, 5.2 * scaleUnit);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(anchor.x, anchor.y);
  ctx.lineTo(lineTargetX, lineTargetY);
  ctx.stroke();

  // Card transform
  ctx.translate(curX, curY);
  ctx.rotate(tiltRad * Math.min(1, alpha));
  ctx.scale(animScale, animScale);

  const x = -cardW / 2;
  const y = -cardH / 2;
  const radius = (isSquare ? 30 : 38) * scaleUnit;

  ctx.shadowColor = surface.shadow;
  ctx.shadowBlur = 58 * scaleUnit;
  ctx.shadowOffsetY = 20 * scaleUnit;
  roundRectPath(ctx, x, y, cardW, cardH, radius);
  ctx.fillStyle = surface.fill;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  // Card border (essential for Dark/Glass/Light-Paper contrast)
  roundRectPath(ctx, x, y, cardW, cardH, radius);
  ctx.strokeStyle = surface.border;
  ctx.lineWidth = Math.max(1.5, 2 * scaleUnit);
  ctx.stroke();

  const pad = (isSquare ? 34 : 42) * scaleUnit;
  const innerW = cardW - pad * 2;

  // Header: avatar + truncated displayName + verified badge + @handle · Date
  const avR = (isSquare ? 32 : 40) * scaleUnit;
  const avCx = x + pad + avR;
  const avCy = y + pad + avR;
  drawCircularAvatar(ctx, imageCache, data.avatarUrl, data.username, avCx, avCy, avR, theme);

  const nameSize = (isSquare ? 30 : 35) * scaleUnit;
  ctx.font = `700 ${nameSize}px Inter, sans-serif`;
  ctx.fillStyle = surface.title;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const nameX = avCx + avR + 18 * scaleUnit;
  const nameY = y + pad + 4 * scaleUnit;
  const maxNameW = innerW - avR * 2 - (data.verified ? 60 : 20) * scaleUnit;
  const displayName = truncateToWidth(ctx, data.displayName || data.username, Math.max(80, maxNameW));
  ctx.fillText(displayName, nameX, nameY);

  if (data.verified) {
    const nameW = ctx.measureText(displayName).width;
    drawVerifiedBadge(ctx, nameX + nameW + 22 * scaleUnit, nameY + nameSize * 0.5, 15 * scaleUnit);
  }

  const handleSize = (isSquare ? 24 : 28) * scaleUnit;
  ctx.font = `500 ${handleSize}px Inter, sans-serif`;
  ctx.fillStyle = surface.muted;
  const handleMeta = truncateToWidth(
    ctx,
    `@${data.username} · ${m.dateLabel}`,
    Math.max(80, innerW - avR * 2 - 20 * scaleUnit)
  );
  ctx.fillText(handleMeta, nameX, nameY + nameSize + 6 * scaleUnit);

  // Post body text
  const textSize = (isSquare ? 27 : 32) * scaleUnit;
  const textTop = y + pad + avR * 2 + (isSquare ? 18 : 24) * scaleUnit;
  ctx.font = `500 ${textSize}px Inter, sans-serif`;
  ctx.fillStyle = surface.body;
  const textLines = wrapText(ctx, m.text, innerW, isSquare ? 2 : 3);
  const lineH = textSize * 1.28;
  textLines.forEach((line, idx) => {
    ctx.fillText(line, x + pad, textTop + idx * lineH);
  });

  // Media / honest visual block
  const mediaTop = textTop + Math.max(1, textLines.length) * lineH + (isSquare ? 16 : 20) * scaleUnit;
  const bottomFooterH = (isSquare ? 156 : 190) * scaleUnit;
  const mediaH = Math.max(140 * scaleUnit, y + cardH - bottomFooterH - mediaTop);
  const mediaX = x + pad;

  ctx.save();
  roundRectPath(ctx, mediaX, mediaTop, innerW, mediaH, 22 * scaleUnit);
  ctx.clip();
  drawMilestoneMedia(ctx, imageCache, mediaX, mediaTop, innerW, mediaH, m, theme, cardStyle, scaleUnit);
  ctx.restore();

  roundRectPath(ctx, mediaX, mediaTop, innerW, mediaH, 22 * scaleUnit);
  ctx.strokeStyle = surface.mediaBorder;
  ctx.lineWidth = Math.max(1, 1.5 * scaleUnit);
  ctx.stroke();

  if (m.mediaBadge) {
    const bFont = (isSquare ? 19 : 22) * scaleUnit;
    ctx.font = `700 ${bFont}px Inter, sans-serif`;
    const bw = ctx.measureText(m.mediaBadge).width + 24 * scaleUnit;
    const bh = (isSquare ? 34 : 38) * scaleUnit;
    const bx = mediaX + 16 * scaleUnit;
    const by = mediaTop + mediaH - bh - 16 * scaleUnit;
    roundRectPath(ctx, bx, by, bw, bh, 10 * scaleUnit);
    ctx.fillStyle = 'rgba(10, 12, 16, 0.84)';
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(m.mediaBadge, bx + 12 * scaleUnit, by + bh / 2 + 1 * scaleUnit);
  }

  // Rolling primary metric with auto-fit width guard so large numbers NEVER clip!
  const rollProgress = easeOutExpo(clamp(localT / 0.34, 0, 1));
  const displayVal = m.metricValue * rollProgress;
  const metricY = y + cardH - (isSquare ? 132 : 160) * scaleUnit;

  if (m.metricType === 'followers') {
    const mainStr = `+${formatInt(displayVal)}`;
    const sufLines = (m.metricSuffix || 'followers').split('\n');
    let bigSize = (isSquare ? 68 : 84) * scaleUnit;
    let sufSize = (isSquare ? 23 : 27) * scaleUnit;

    ctx.font = `900 ${bigSize}px Inter, sans-serif`;
    let mainW = ctx.measureText(mainStr).width;
    ctx.font = `600 ${sufSize}px Inter, sans-serif`;
    const maxSufW = Math.max(...sufLines.map((l) => ctx.measureText(l).width));
    const totalW = mainW + 18 * scaleUnit + maxSufW;
    if (totalW > innerW) {
      const fit = innerW / totalW;
      bigSize *= fit;
      sufSize *= fit;
      ctx.font = `900 ${bigSize}px Inter, sans-serif`;
      mainW = ctx.measureText(mainStr).width;
    }

    ctx.font = `900 ${bigSize}px Inter, sans-serif`;
    ctx.fillStyle = surface.metric;
    ctx.textBaseline = 'top';
    ctx.fillText(mainStr, x + pad, metricY + 6 * scaleUnit);

    ctx.font = `600 ${sufSize}px Inter, sans-serif`;
    ctx.fillStyle = surface.muted;
    sufLines.forEach((sLine, idx) => {
      ctx.fillText(
        sLine,
        x + pad + mainW + 18 * scaleUnit,
        metricY + 12 * scaleUnit + idx * sufSize * 1.18
      );
    });
  } else {
    const mainStr = formatCompact(displayVal);
    const sufStr = m.metricSuffix || 'views';
    let bigSize = (isSquare ? 82 : 102) * scaleUnit;
    let sufSize = (isSquare ? 36 : 46) * scaleUnit;

    ctx.font = `900 ${bigSize}px Inter, sans-serif`;
    let mainW = ctx.measureText(mainStr).width;
    ctx.font = `600 ${sufSize}px Inter, sans-serif`;
    const sufW = ctx.measureText(sufStr).width;
    const totalW = mainW + 18 * scaleUnit + sufW;
    if (totalW > innerW) {
      const fit = innerW / totalW;
      bigSize *= fit;
      sufSize *= fit;
      ctx.font = `900 ${bigSize}px Inter, sans-serif`;
      mainW = ctx.measureText(mainStr).width;
    }

    ctx.font = `900 ${bigSize}px Inter, sans-serif`;
    ctx.fillStyle = surface.metric;
    ctx.textBaseline = 'top';
    ctx.fillText(mainStr, x + pad, metricY - 6 * scaleUnit);

    ctx.font = `600 ${sufSize}px Inter, sans-serif`;
    ctx.fillStyle = surface.muted;
    ctx.fillText(sufStr, x + pad + mainW + 18 * scaleUnit, metricY + (bigSize - sufSize) * 0.62);
  }

  // Engagement row: Likes + Reposts (+ optional Replies & Bookmarks)
  const engY = y + cardH - (isSquare ? 44 : 52) * scaleUnit;
  const iconSize = (isSquare ? 20 : 22) * scaleUnit;
  const engFont = (isSquare ? 22 : 25) * scaleUnit;
  ctx.font = `600 ${engFont}px Inter, sans-serif`;
  ctx.fillStyle = surface.muted;
  ctx.textBaseline = 'middle';

  let cursorX = x + pad;
  const gapAfterIcon = 22 * scaleUnit;
  const gapBetweenItems = 30 * scaleUnit;

  const drawItem = (drawFn: (cx: number, cy: number) => void, value: number) => {
    drawFn(cursorX + iconSize * 0.55, engY + 8 * scaleUnit);
    const label = formatCompact(value);
    ctx.fillText(label, cursorX + gapAfterIcon + 10 * scaleUnit, engY + 9 * scaleUnit);
    cursorX += gapAfterIcon + 10 * scaleUnit + ctx.measureText(label).width + gapBetweenItems;
  };

  drawItem((cx, cy) => drawHeartIcon(ctx, cx, cy, iconSize, surface.muted), m.likes);
  drawItem((cx, cy) => drawRetweetIcon(ctx, cx, cy, iconSize, surface.muted), m.retweets);

  if (showAllMetrics) {
    if ((m.replies ?? 0) > 0) {
      drawItem((cx, cy) => drawReplyIcon(ctx, cx, cy, iconSize, surface.muted), m.replies || 0);
    }
    if ((m.bookmarks ?? 0) > 0) {
      drawItem((cx, cy) => drawBookmarkIcon(ctx, cx, cy, iconSize, surface.muted), m.bookmarks || 0);
    }
  }

  ctx.restore();
}
