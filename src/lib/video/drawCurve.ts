import { CurveStyle, ThemePalette, VideoProjectData } from '../../types';
import { lerp } from '../format';
import { MONTHS, sampleSeriesAt } from '../generator';
import { traceSmoothPath } from './canvasUtils';

export interface ChartBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export function drawBaselineAndMonths(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  theme: ThemePalette,
  chartBox: ChartBox,
  axisLabels: string[],
  drawProgress: number,
  toScreen: (wx: number, wy: number) => { x: number; y: number },
  scaleUnit: number,
  isPortrait: boolean,
  overviewBlend: number
): void {
  const startPt = toScreen(chartBox.left, chartBox.bottom);
  const endPt = toScreen(chartBox.right, chartBox.bottom);

  ctx.save();
  ctx.strokeStyle = theme.axisLine;
  ctx.lineWidth = Math.max(1.5, 2.2 * scaleUnit);
  ctx.setLineDash([4 * scaleUnit, 9 * scaleUnit]);
  ctx.beginPath();
  ctx.moveTo(startPt.x, startPt.y);
  ctx.lineTo(endPt.x, endPt.y);
  ctx.stroke();
  ctx.restore();

  const labels = axisLabels && axisLabels.length >= 2 ? axisLabels : MONTHS;
  const maxVisible = isPortrait ? 6 : 12;
  const step = Math.max(1, Math.ceil(labels.length / maxVisible));
  const monthFontSize = (isPortrait ? 24 : 28) * scaleUnit;
  ctx.font = `500 ${monthFontSize}px Inter, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  const yOffset = (isPortrait ? 20 : 22) * scaleUnit;
  const maxY = height - monthFontSize - 18 * scaleUnit;

  for (let i = 0; i < labels.length; i += step) {
    const mp = (i + 0.5) / labels.length;
    const pt = toScreen(chartBox.left + mp * (chartBox.right - chartBox.left), chartBox.bottom);
    if (pt.x < -80 || pt.x > width + 80 || pt.y > height + 40) continue;

    const reached = drawProgress >= i / labels.length;
    const baseAlpha = reached ? 1.0 : lerp(0.24, 1.0, overviewBlend);
    ctx.save();
    ctx.globalAlpha = baseAlpha;
    ctx.fillStyle = theme.axisLabel;
    ctx.fillText(labels[i], pt.x, Math.min(maxY, pt.y + yOffset));
    ctx.restore();
  }
}

export function drawGrowthCurve(
  ctx: CanvasRenderingContext2D,
  data: VideoProjectData,
  theme: ThemePalette,
  chartBox: ChartBox,
  drawProgress: number,
  curveStyle: CurveStyle,
  toScreen: (wx: number, wy: number) => { x: number; y: number },
  scaleUnit: number,
  cameraZoom: number
): void {
  const series = data.series;
  if (series.length < 2 || drawProgress <= 0.001) return;

  const totalSegs = series.length - 1;
  const maxIdxFloat = drawProgress * totalSegs;
  const wholeIdx = Math.floor(maxIdxFloat);
  const chartW = chartBox.right - chartBox.left;
  const chartH = chartBox.bottom - chartBox.top;

  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i <= wholeIdx; i++) {
    const p = i / totalSegs;
    pts.push(toScreen(chartBox.left + p * chartW, chartBox.bottom - series[i] * chartH));
  }
  const endVal = sampleSeriesAt(series, drawProgress);
  const endPt = toScreen(chartBox.left + drawProgress * chartW, chartBox.bottom - endVal * chartH);
  pts.push(endPt);

  if (pts.length < 2) return;

  const basePt = toScreen(chartBox.left, chartBox.bottom);
  const topWorldPt = toScreen(chartBox.left, chartBox.top);
  const smooth = curveStyle === 'smooth';

  // 1. Area fill underneath
  ctx.save();
  traceSmoothPath(ctx, pts, smooth);
  ctx.lineTo(endPt.x, basePt.y);
  ctx.lineTo(pts[0].x, basePt.y);
  ctx.closePath();

  const areaGrad = ctx.createLinearGradient(0, topWorldPt.y, 0, basePt.y);
  areaGrad.addColorStop(0, theme.areaTop);
  areaGrad.addColorStop(1, theme.areaBottom);
  ctx.fillStyle = areaGrad;
  ctx.fill();
  ctx.restore();

  const lwScale = lerp(1, 1.15, (cameraZoom - 1) * 0.6);

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // 2. Wide soft glow pass
  traceSmoothPath(ctx, pts, smooth);
  ctx.strokeStyle = theme.lineGlowOuter;
  ctx.lineWidth = (theme.isLight ? 14 : 17) * scaleUnit * lwScale;
  if (!theme.isLight) {
    ctx.shadowColor = theme.lineGlowInner;
    ctx.shadowBlur = 26 * scaleUnit;
  }
  ctx.stroke();

  // 3. Vibrant inner stroke
  traceSmoothPath(ctx, pts, smooth);
  ctx.shadowBlur = theme.isLight ? 0 : 12 * scaleUnit;
  ctx.strokeStyle = theme.lineGlowInner;
  ctx.lineWidth = (theme.isLight ? 6.5 : 8.0) * scaleUnit * lwScale;
  ctx.stroke();

  // 4. Crisp highlight core stroke
  traceSmoothPath(ctx, pts, smooth);
  ctx.shadowBlur = 0;
  ctx.strokeStyle = theme.lineCore;
  ctx.lineWidth = 3.0 * scaleUnit * lwScale;
  ctx.stroke();
  ctx.restore();
}

export function drawMilestoneDot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  theme: ThemePalette,
  scaleUnit: number,
  scale: number
): void {
  const r = 10.5 * scaleUnit * scale;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r + 4.5 * scaleUnit, 0, Math.PI * 2);
  ctx.fillStyle = theme.bgBase;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = theme.isLight ? theme.lineCore : theme.dotCore;
  if (!theme.isLight) {
    ctx.shadowColor = 'rgba(255, 255, 255, 0.55)';
    ctx.shadowBlur = 12 * scaleUnit;
  }
  ctx.fill();
  ctx.restore();
}

export function drawLeadingCursor(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  theme: ThemePalette,
  scaleUnit: number,
  t: number
): void {
  const pulse = 1 + Math.sin(t * 7) * 0.08;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, 36 * scaleUnit * pulse, 0, Math.PI * 2);
  ctx.fillStyle = theme.cursorHalo;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(x, y, 20 * scaleUnit, 0, Math.PI * 2);
  ctx.fillStyle = theme.cursorRing;
  if (!theme.isLight) {
    ctx.shadowColor = theme.cursorRing;
    ctx.shadowBlur = 22 * scaleUnit;
  }
  ctx.fill();

  ctx.beginPath();
  ctx.arc(x, y, 10.5 * scaleUnit, 0, Math.PI * 2);
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();
}
