import { ThemePalette, VideoProjectData } from '../../types';
import { formatInt, formatSignedGain } from '../format';
import { drawCircularAvatar, roundRectPath, truncateToWidth } from './canvasUtils';
import { ImageCache } from './imageCache';

export function drawHeaderHud(
  ctx: CanvasRenderingContext2D,
  width: number,
  _height: number,
  imageCache: ImageCache,
  data: VideoProjectData,
  theme: ThemePalette,
  currentFollowers: number,
  scaleUnit: number,
  layoutMode: 'landscape' | 'portrait' | 'square'
): void {
  const isPortrait = layoutMode === 'portrait';
  const isSquare = layoutMode === 'square';
  const padX = (isPortrait ? 64 : isSquare ? 62 : 74) * scaleUnit;
  const padY = (isPortrait ? 86 : isSquare ? 54 : 54) * scaleUnit;
  const maxHudWidth = isPortrait ? width - padX * 2 : isSquare ? width * 0.56 : width * 0.45;

  const avatarSize = (isPortrait ? 62 : isSquare ? 64 : 74) * scaleUnit;
  const avatarCenterX = padX + avatarSize / 2;
  const avatarCenterY = padY + avatarSize / 2;

  drawCircularAvatar(
    ctx,
    imageCache,
    data.avatarUrl,
    data.username,
    avatarCenterX,
    avatarCenterY,
    avatarSize / 2,
    theme
  );

  ctx.save();
  const labelSize = (isPortrait ? 36 : isSquare ? 34 : 42) * scaleUnit;
  ctx.font = `600 ${labelSize}px Inter, sans-serif`;
  ctx.fillStyle = theme.textPrimary;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const labelX = padX + avatarSize + 20 * scaleUnit;
  const labelText = truncateToWidth(
    ctx,
    `@${data.username} ${data.subtitleLabel || 'followers'}`,
    Math.max(120, maxHudWidth - avatarSize - 24 * scaleUnit)
  );
  ctx.fillText(labelText, labelX, avatarCenterY + 1 * scaleUnit);

  // Massive tabular follower counter — auto-scales down if 100M+ digits would collide with card
  const countStr = formatInt(currentFollowers);
  let countSize = (isPortrait ? 132 : isSquare ? 124 : 156) * scaleUnit;
  ctx.font = `800 ${countSize}px Inter, sans-serif`;
  const countW = ctx.measureText(countStr).width;
  if (countW > maxHudWidth) {
    countSize *= maxHudWidth / countW;
    ctx.font = `800 ${countSize}px Inter, sans-serif`;
  }

  const countY = padY + avatarSize + (isPortrait ? 18 : 16) * scaleUnit;
  ctx.fillStyle = theme.textPrimary;
  ctx.textBaseline = 'top';
  if (!theme.isLight) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
    ctx.shadowBlur = 22 * scaleUnit;
  }
  ctx.fillText(countStr, padX - 3 * scaleUnit, countY);
  ctx.shadowBlur = 0;

  // Pill badge: ▲ 154,110  +246%
  const { deltaText, pctText, isPositive } = formatSignedGain(currentFollowers, data.startFollowers);
  const arrow = isPositive ? '▲' : '▼';
  const pillText = `${arrow} ${deltaText}  ${pctText}`;
  const pillFontSize = (isPortrait ? 32 : isSquare ? 30 : 37) * scaleUnit;
  ctx.font = `700 ${pillFontSize}px Inter, sans-serif`;
  const metrics = ctx.measureText(pillText);
  const pillPadX = 24 * scaleUnit;
  const pillH = (isPortrait ? 58 : isSquare ? 56 : 64) * scaleUnit;
  const pillW = metrics.width + pillPadX * 2;
  const pillY = countY + countSize + (isPortrait ? 10 : 14) * scaleUnit;

  roundRectPath(ctx, padX, pillY, pillW, pillH, pillH / 2);
  ctx.fillStyle = theme.badgeBg;
  ctx.fill();
  ctx.strokeStyle = theme.badgeBorder;
  ctx.lineWidth = Math.max(1.5, 2 * scaleUnit);
  ctx.stroke();

  ctx.fillStyle = isPositive ? theme.badgeText : '#fb7185';
  ctx.textBaseline = 'middle';
  ctx.fillText(pillText, padX + pillPadX, pillY + pillH / 2 + 1 * scaleUnit);
  ctx.restore();
}
