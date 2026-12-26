import { BgPattern, ThemePalette } from '../../types';
import { lerp } from '../format';

let grainCanvasCache: HTMLCanvasElement | null = null;

function getGrainPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  if (typeof document === 'undefined') return null;
  if (!grainCanvasCache) {
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = 160;
    const gctx = c.getContext('2d');
    if (!gctx) return null;
    const img = gctx.createImageData(160, 160);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.floor(Math.random() * 255);
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 10;
    }
    gctx.putImageData(img, 0, 0);
    grainCanvasCache = c;
  }
  return ctx.createPattern(grainCanvasCache, 'repeat');
}

export function drawBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  theme: ThemePalette,
  bgPattern: BgPattern,
  headScreen: { x: number; y: number },
  camFocusX: number,
  camFocusY: number,
  cameraZoom: number,
  scaleUnit: number
): void {
  ctx.fillStyle = theme.bgBase;
  ctx.fillRect(0, 0, width, height);

  // Subtle center radial wash
  const baseGlow = ctx.createRadialGradient(
    width * 0.5,
    height * 0.48,
    0,
    width * 0.5,
    height * 0.48,
    Math.max(width, height) * 0.68
  );
  baseGlow.addColorStop(0, theme.bgCenter);
  baseGlow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = baseGlow;
  ctx.fillRect(0, 0, width, height);

  // Theme-matched cursor halo (fixes emerald leak across non-emerald themes!)
  const halo = ctx.createRadialGradient(
    headScreen.x,
    headScreen.y,
    0,
    headScreen.x,
    headScreen.y,
    560 * scaleUnit
  );
  halo.addColorStop(0, theme.cursorHalo);
  halo.addColorStop(0.45, theme.cursorMid);
  halo.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, width, height);

  if (bgPattern === 'dots') {
    const spacing = 58 * scaleUnit * lerp(1, 1.15, (cameraZoom - 1) * 0.6);
    const offsetX = ((-camFocusX * 0.35) % spacing + spacing) % spacing;
    const offsetY = ((-camFocusY * 0.35) % spacing + spacing) % spacing;
    const radius = 1.9 * scaleUnit;
    ctx.fillStyle = theme.dotColor;
    for (let x = offsetX; x < width + spacing; x += spacing) {
      for (let y = offsetY; y < height + spacing; y += spacing) {
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (bgPattern === 'grid') {
    const spacing = 84 * scaleUnit * lerp(1, 1.12, (cameraZoom - 1) * 0.6);
    const offsetX = ((-camFocusX * 0.35) % spacing + spacing) % spacing;
    const offsetY = ((-camFocusY * 0.35) % spacing + spacing) % spacing;
    ctx.save();
    ctx.strokeStyle = theme.gridColor;
    ctx.lineWidth = Math.max(1, 1.1 * scaleUnit);
    ctx.beginPath();
    for (let x = offsetX; x < width + spacing; x += spacing) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = offsetY; y < height + spacing; y += spacing) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();
    ctx.restore();
  } else if (bgPattern === 'grain') {
    const pattern = getGrainPattern(ctx);
    if (pattern) {
      ctx.save();
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
  }
}

export function drawVignette(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  theme: ThemePalette
): void {
  const vig = ctx.createRadialGradient(
    width * 0.5,
    height * 0.5,
    Math.min(width, height) * 0.36,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.8
  );
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, theme.vignetteColor);
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, width, height);
}
