import {
  MilestonePost,
  ThemePalette,
  TimelinePlan,
  TimelineSegment,
  VideoConfig,
  VideoProjectData,
} from '../types';
import {
  clamp,
  easeInOutCubic,
  easeOutBack,
  easeOutCubic,
  easeOutExpo,
  formatCompact,
  formatInt,
  formatSignedGain,
  lerp,
} from './format';
import { MONTHS, sampleSeriesAt } from './generator';
import { THEMES } from './themes';

export interface RenderDimensions {
  width: number;
  height: number;
}

export function getDimensions(config: VideoConfig): RenderDimensions {
  const longEdge = config.resolution === '1080p' ? 1920 : 1280;
  const shortEdge = config.resolution === '1080p' ? 1080 : 720;
  return config.aspect === '16:9'
    ? { width: longEdge, height: shortEdge }
    : { width: shortEdge, height: longEdge };
}

export function buildTimelinePlan(data: VideoProjectData, config: VideoConfig): TimelinePlan {
  const total = config.durationSec;
  const hookDur = config.showRewindHook ? 0.65 : 0;
  const rewindDur = config.showRewindHook ? 0.62 : 0;
  const hookEnd = hookDur;
  const rewindEnd = hookEnd + rewindDur;
  const drawStart = rewindEnd;

  const zoomOutDur = 1.05;
  const collageDur = config.showRecapCollage ? Math.max(2.9, total * 0.12) : 1.8;
  const drawEnd = total - zoomOutDur - collageDur;
  const drawBudget = Math.max(6, drawEnd - drawStart);

  const sorted = [...data.milestones].sort((a, b) => a.progress - b.progress);
  const count = sorted.length;

  // Allocate time cleanly between drawing hops and milestone card holds
  const holdFrac = count > 0 ? Math.min(0.62, 0.42 + count * 0.025) : 0;
  const totalHoldTime = drawBudget * holdFrac;
  const totalMoveTime = drawBudget - totalHoldTime;
  const holdPerCard = count > 0 ? totalHoldTime / count : 0;

  const segments: TimelineSegment[] = [];
  let cursorTime = drawStart;
  let prevProgress = 0;

  sorted.forEach((m, idx) => {
    const segDelta = Math.max(0.02, m.progress - prevProgress);
    const totalRemainingProgress = Math.max(0.02, 1 - prevProgress);
    // Distribute move time proportional to curve distance, weighted gently
    const moveShare = segDelta / (1 - (sorted.length > 0 ? 0 : 0) + 0.08);
    const moveTime = Math.max(
      0.42,
      Math.min(totalMoveTime * 0.42, totalMoveTime * moveShare * 0.96 + (idx === 0 ? 0.12 : 0))
    );
    const safeMove = idx === 0 ? Math.min(moveTime, totalMoveTime * 0.28) : moveTime;
    const startTime = cursorTime;
    const holdStart = startTime + safeMove;
    const holdEnd = holdStart + holdPerCard;
    segments.push({
      milestoneId: m.id,
      milestoneIndex: idx,
      progress: m.progress,
      startTime,
      holdStart,
      holdEnd,
      endTime: holdEnd,
    });
    cursorTime = holdEnd;
    prevProgress = m.progress;
    void totalRemainingProgress;
  });

  // Normalize segments so the final move finishes right at drawEnd
  if (segments.length > 0) {
    const tailMove = Math.max(0.75, drawBudget * 0.1);
    const targetLastEnd = drawEnd - tailMove;
    const actualLastEnd = segments[segments.length - 1].holdEnd;
    if (actualLastEnd !== targetLastEnd) {
      const span = Math.max(0.1, actualLastEnd - drawStart);
      const targetSpan = Math.max(0.1, targetLastEnd - drawStart);
      const scale = targetSpan / span;
      for (const s of segments) {
        s.startTime = drawStart + (s.startTime - drawStart) * scale;
        s.holdStart = drawStart + (s.holdStart - drawStart) * scale;
        s.holdEnd = drawStart + (s.holdEnd - drawStart) * scale;
        s.endTime = s.holdEnd;
      }
    }
  }

  const zoomOutEnd = drawEnd + zoomOutDur;
  const collageStart = zoomOutEnd - 0.15;
  const totalStatStart = collageStart + Math.min(1.35, collageDur * 0.45);

  return {
    duration: total,
    hookEnd,
    rewindEnd,
    drawStart,
    drawEnd,
    zoomOutEnd,
    collageStart,
    totalStatStart,
    segments,
  };
}

interface ImageCacheEntry {
  img: HTMLImageElement;
  loaded: boolean;
  failed: boolean;
}

export class VideoRenderer {
  private imageCache = new Map<string, ImageCacheEntry>();
  private onAssetLoad?: () => void;

  constructor(onAssetLoad?: () => void) {
    this.onAssetLoad = onAssetLoad;
  }

  private getImage(url?: string): HTMLImageElement | null {
    if (!url) return null;
    const existing = this.imageCache.get(url);
    if (existing) {
      return existing.loaded && !existing.failed ? existing.img : null;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const entry: ImageCacheEntry = { img, loaded: false, failed: false };
    this.imageCache.set(url, entry);
    img.onload = () => {
      entry.loaded = true;
      this.onAssetLoad?.();
    };
    img.onerror = () => {
      entry.failed = true;
    };
    img.src = url;
    return null;
  }

  public preloadAssets(data: VideoProjectData): void {
    this.getImage(data.avatarUrl);
    for (const m of data.milestones) {
      if (m.imageUrl) this.getImage(m.imageUrl);
    }
  }

  public async waitForAssets(data: VideoProjectData, timeoutMs = 4500): Promise<void> {
    const urls = [data.avatarUrl, ...data.milestones.map((m) => m.imageUrl).filter(Boolean) as string[]];
    const unique = Array.from(new Set(urls));
    const promises = unique.map(
      (url) =>
        new Promise<void>((resolve) => {
          const existing = this.imageCache.get(url);
          if (existing && (existing.loaded || existing.failed)) return resolve();
          const img = existing?.img || new Image();
          if (!existing) {
            img.crossOrigin = 'anonymous';
            const entry: ImageCacheEntry = { img, loaded: false, failed: false };
            this.imageCache.set(url, entry);
            img.src = url;
          }
          const done = () => resolve();
          img.addEventListener('load', done, { once: true });
          img.addEventListener('error', done, { once: true });
        })
    );
    await Promise.race([
      Promise.all(promises),
      new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
  }

  public renderFrame(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    data: VideoProjectData,
    config: VideoConfig,
    plan: TimelinePlan,
    timeSec: number
  ): void {
    const theme = THEMES[config.themeId] || THEMES.emerald;
    const t = clamp(timeSec, 0, plan.duration);
    const isPortrait = height > width;
    const scaleUnit = isPortrait ? width / 1080 : height / 1080;
    const sortedMilestones = [...data.milestones].sort((a, b) => a.progress - b.progress);

    // 1. Evaluate playback state
    let drawProgress = 0;
    let activeSegment: TimelineSegment | null = null;
    let activeCardAlpha = 0; // 0..1 pop progress
    let activeCardRawT = 0; // 0..1 time through hold
    let cameraZoom = 1;
    let camFocusX = 0.5;
    let camFocusY = 0.5;
    let isOverviewMode = false;

    if (t < plan.hookEnd) {
      drawProgress = 1;
      isOverviewMode = true;
    } else if (t < plan.rewindEnd) {
      const rp = (t - plan.hookEnd) / Math.max(0.01, plan.rewindEnd - plan.hookEnd);
      drawProgress = 1 - easeInOutCubic(rp);
      isOverviewMode = true;
    } else if (t <= plan.drawEnd) {
      // Find whether moving or holding on a milestone
      const segs = plan.segments;
      if (segs.length === 0) {
        drawProgress = easeInOutCubic((t - plan.drawStart) / Math.max(0.01, plan.drawEnd - plan.drawStart));
      } else if (t < segs[0].holdStart) {
        const mp = (t - plan.drawStart) / Math.max(0.01, segs[0].holdStart - plan.drawStart);
        drawProgress = lerp(0, segs[0].progress, easeInOutCubic(mp));
      } else {
        let found = false;
        for (let i = 0; i < segs.length; i++) {
          const s = segs[i];
          if (t >= s.holdStart && t <= s.holdEnd) {
            drawProgress = s.progress;
            activeSegment = s;
            const localT = (t - s.holdStart) / Math.max(0.01, s.holdEnd - s.holdStart);
            activeCardRawT = localT;
            const openDur = 0.16;
            const closeDur = 0.14;
            if (localT < openDur) {
              activeCardAlpha = easeOutBack(localT / openDur);
            } else if (localT > 1 - closeDur) {
              activeCardAlpha = 1 - easeInOutCubic((localT - (1 - closeDur)) / closeDur);
            } else {
              activeCardAlpha = 1;
            }
            found = true;
            break;
          }
          const next = segs[i + 1];
          if (next && t > s.holdEnd && t < next.holdStart) {
            const mp = (t - s.holdEnd) / Math.max(0.01, next.holdStart - s.holdEnd);
            drawProgress = lerp(s.progress, next.progress, easeInOutCubic(mp));
            found = true;
            break;
          }
        }
        if (!found) {
          const last = segs[segs.length - 1];
          const mp = (t - last.holdEnd) / Math.max(0.01, plan.drawEnd - last.holdEnd);
          drawProgress = lerp(last.progress, 1, easeInOutCubic(mp));
        }
      }
    } else {
      drawProgress = 1;
      isOverviewMode = true;
    }

    // 2. Define base chart geometry in screen coords (when zoom = 1)
    const chartBox = isPortrait
      ? {
          left: width * 0.08,
          right: width * 0.92,
          top: height * 0.245,
          bottom: height * 0.515,
        }
      : {
          left: width * 0.032,
          right: width * 0.925,
          top: height * 0.14,
          bottom: height * 0.895,
        };
    const chartW = chartBox.right - chartBox.left;
    const chartH = chartBox.bottom - chartBox.top;

    const getPointWorld = (progress: number) => {
      const val = sampleSeriesAt(data.series, progress);
      return {
        x: chartBox.left + progress * chartW,
        y: chartBox.bottom - val * chartH,
      };
    };

    const headWorld = getPointWorld(drawProgress);

    // 3. Camera smooth zoom & pan
    if (t >= plan.drawStart && t < plan.zoomOutEnd) {
      const introZoom = easeOutCubic((t - plan.drawStart) / 0.9);
      const outZoom =
        t > plan.drawEnd
          ? 1 - easeInOutCubic((t - plan.drawEnd) / Math.max(0.01, plan.zoomOutEnd - plan.drawEnd))
          : 1;
      const targetZoom = isPortrait ? 1.28 : 1.56;
      cameraZoom = lerp(1, targetZoom, introZoom * outZoom);

      // Anchor leading head cleanly to left-lower region so card fits cleanly on right (16:9)
      const desiredScreenX = isPortrait ? width * 0.44 : width * 0.285;
      const desiredScreenY = isPortrait ? height * 0.44 : height * 0.805;

      const worldCenterX = headWorld.x + (width * 0.5 - desiredScreenX) / cameraZoom;
      const worldCenterY = headWorld.y + (height * 0.5 - desiredScreenY) / cameraZoom;

      camFocusX = lerp(width * 0.5, worldCenterX, introZoom * outZoom);
      camFocusY = lerp(height * 0.5, worldCenterY, introZoom * outZoom);
    } else {
      cameraZoom = 1;
      camFocusX = width * 0.5;
      camFocusY = height * 0.5;
    }

    const toScreen = (wx: number, wy: number) => ({
      x: (wx - camFocusX) * cameraZoom + width * 0.5,
      y: (wy - camFocusY) * cameraZoom + height * 0.5,
    });

    const headScreen = toScreen(headWorld.x, headWorld.y);

    // 4. Draw dark atmosphere + dynamic emerald dot grid
    this.drawBackground(ctx, width, height, theme, headScreen, camFocusX, camFocusY, cameraZoom, scaleUnit);

    // 5. Draw baseline & dynamic chronological ticks
    this.drawBaselineAndMonths(ctx, width, height, chartBox, data.axisLabels, drawProgress, toScreen, scaleUnit, isPortrait, isOverviewMode);

    // 6. Draw glowing area & curve up to drawProgress
    this.drawGrowthCurve(ctx, data, theme, chartBox, drawProgress, toScreen, scaleUnit, cameraZoom);

    // 7. Draw milestone dots along already-drawn portion
    for (let i = 0; i < sortedMilestones.length; i++) {
      const m = sortedMilestones[i];
      if (m.progress > drawProgress + 0.002) continue;
      const pt = toScreen(getPointWorld(m.progress).x, getPointWorld(m.progress).y);
      const isActive = activeSegment && activeSegment.milestoneId === m.id && activeCardAlpha > 0.05;
      this.drawMilestoneDot(ctx, pt.x, pt.y, theme, scaleUnit, isActive ? 1.25 : 1.0);
    }

    // 8. Draw leading cursor dot
    this.drawLeadingCursor(ctx, headScreen.x, headScreen.y, theme, scaleUnit, t);

    // 9. Persistent Top-Left Follower HUD
    const currentFollowers = lerp(
      data.startFollowers,
      data.endFollowers,
      sampleSeriesAt(data.series, drawProgress)
    );
    this.drawHeaderHud(ctx, width, height, data, theme, currentFollowers, scaleUnit, isPortrait);

    // 10. Active Floating X Post Card during milestone pause
    if (activeSegment && activeCardAlpha > 0.02) {
      const m = sortedMilestones[activeSegment.milestoneIndex];
      if (m) {
        const anchor = toScreen(getPointWorld(m.progress).x, getPointWorld(m.progress).y);
        this.drawActivePostCard(
          ctx,
          width,
          height,
          data,
          m,
          anchor,
          activeCardAlpha,
          activeCardRawT,
          scaleUnit,
          isPortrait,
          config.cardTilt
        );
      }
    }

    // 11. Recap Collage Finale (Mini Polaroids + Total Views Stat)
    if (config.showRecapCollage && t >= plan.collageStart) {
      const collageElapsed = t - plan.collageStart;
      this.drawRecapCollage(
        ctx,
        width,
        height,
        data,
        sortedMilestones,
        getPointWorld,
        toScreen,
        collageElapsed,
        scaleUnit,
        isPortrait,
        config.cardTilt
      );
    }

    if (t >= plan.totalStatStart) {
      const statElapsed = t - plan.totalStatStart;
      this.drawFinalViewsStat(ctx, width, height, data, theme, statElapsed, scaleUnit, isPortrait);
    }

    // Subtle film vignette for studio depth
    const vig = ctx.createRadialGradient(
      width * 0.5,
      height * 0.5,
      Math.min(width, height) * 0.36,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.78
    );
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.42)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, width, height);
  }

  private drawBackground(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    theme: ThemePalette,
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
      width * 0.52,
      height * 0.52,
      0,
      width * 0.52,
      height * 0.52,
      Math.max(width, height) * 0.65
    );
    baseGlow.addColorStop(0, theme.bgCenter);
    baseGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = baseGlow;
    ctx.fillRect(0, 0, width, height);

    // Dynamic ambient glow anchored around the live leading cursor
    const halo = ctx.createRadialGradient(
      headScreen.x,
      headScreen.y,
      0,
      headScreen.x,
      headScreen.y,
      540 * scaleUnit
    );
    halo.addColorStop(0, theme.cursorHalo);
    halo.addColorStop(0.45, 'rgba(16, 185, 129, 0.05)');
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, width, height);

    // Subtle parallax dot matrix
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
  }

  private drawBaselineAndMonths(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    chartBox: { left: number; right: number; top: number; bottom: number },
    axisLabels: string[],
    drawProgress: number,
    toScreen: (wx: number, wy: number) => { x: number; y: number },
    scaleUnit: number,
    isPortrait: boolean,
    isOverviewMode: boolean
  ): void {
    const startPt = toScreen(chartBox.left, chartBox.bottom);
    const endPt = toScreen(chartBox.right, chartBox.bottom);

    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = Math.max(1.5, 2.2 * scaleUnit);
    ctx.setLineDash([4 * scaleUnit, 9 * scaleUnit]);
    ctx.beginPath();
    ctx.moveTo(startPt.x, startPt.y);
    ctx.lineTo(endPt.x, endPt.y);
    ctx.stroke();
    ctx.restore();

    const labels = axisLabels && axisLabels.length >= 2 ? axisLabels : MONTHS;
    const monthFontSize = (isPortrait ? 24 : 29) * scaleUnit;
    ctx.font = `500 ${monthFontSize}px Inter, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';

    const yOffset = (isPortrait ? 22 : 24) * scaleUnit;
    for (let i = 0; i < labels.length; i++) {
      const mp = (i + 0.35) / labels.length;
      const pt = toScreen(chartBox.left + mp * (chartBox.right - chartBox.left), chartBox.bottom);
      if (pt.x < -80 || pt.x > width + 80 || pt.y > height + 40) continue;
      const reached = drawProgress >= i / labels.length || isOverviewMode;
      const fade = reached ? 0.56 : 0.14;
      ctx.fillStyle = `rgba(255, 255, 255, ${fade})`;
      ctx.fillText(labels[i], pt.x, Math.min(height - monthFontSize - 18 * scaleUnit, pt.y + yOffset));
    }
  }

  private drawGrowthCurve(
    ctx: CanvasRenderingContext2D,
    data: VideoProjectData,
    theme: ThemePalette,
    chartBox: { left: number; right: number; top: number; bottom: number },
    drawProgress: number,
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

    // 1. Area gradient fill underneath
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pts[0].x, basePt.y);
    for (const pt of pts) ctx.lineTo(pt.x, pt.y);
    ctx.lineTo(endPt.x, basePt.y);
    ctx.closePath();

    const areaGrad = ctx.createLinearGradient(0, topWorldPt.y, 0, basePt.y);
    areaGrad.addColorStop(0, theme.areaTop);
    areaGrad.addColorStop(1, theme.areaBottom);
    ctx.fillStyle = areaGrad;
    ctx.fill();
    ctx.restore();

    const buildLinePath = () => {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
    };

    const lwScale = lerp(1, 1.15, (cameraZoom - 1) * 0.6);

    // 2. Wide soft neon glow pass
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    buildLinePath();
    ctx.strokeStyle = theme.lineGlowOuter;
    ctx.lineWidth = 17 * scaleUnit * lwScale;
    ctx.shadowColor = theme.lineGlowInner;
    ctx.shadowBlur = 28 * scaleUnit;
    ctx.stroke();

    // 3. Vibrant inner stroke
    buildLinePath();
    ctx.shadowBlur = 12 * scaleUnit;
    ctx.strokeStyle = theme.lineGlowInner;
    ctx.lineWidth = 8.2 * scaleUnit * lwScale;
    ctx.stroke();

    // 4. Crisp highlight core stroke
    buildLinePath();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = theme.lineCore;
    ctx.lineWidth = 3.2 * scaleUnit * lwScale;
    ctx.stroke();
    ctx.restore();
  }

  private drawMilestoneDot(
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
    ctx.arc(x, y, r + 4 * scaleUnit, 0, Math.PI * 2);
    ctx.fillStyle = theme.bgBase;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(255, 255, 255, 0.55)';
    ctx.shadowBlur = 12 * scaleUnit;
    ctx.fill();
    ctx.restore();
  }

  private drawLeadingCursor(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    theme: ThemePalette,
    scaleUnit: number,
    t: number
  ): void {
    const pulse = 1 + Math.sin(t * 7) * 0.08;
    ctx.save();
    // Outer translucent glow ring
    ctx.beginPath();
    ctx.arc(x, y, 36 * scaleUnit * pulse, 0, Math.PI * 2);
    ctx.fillStyle = theme.cursorHalo;
    ctx.fill();

    // Mid neon ring
    ctx.beginPath();
    ctx.arc(x, y, 20 * scaleUnit, 0, Math.PI * 2);
    ctx.fillStyle = theme.cursorRing;
    ctx.shadowColor = theme.cursorRing;
    ctx.shadowBlur = 24 * scaleUnit;
    ctx.fill();

    // Crisp white core
    ctx.beginPath();
    ctx.arc(x, y, 10.5 * scaleUnit, 0, Math.PI * 2);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();
  }

  private drawHeaderHud(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    data: VideoProjectData,
    theme: ThemePalette,
    currentFollowers: number,
    scaleUnit: number,
    isPortrait: boolean
  ): void {
    const padX = (isPortrait ? 64 : 74) * scaleUnit;
    const padY = (isPortrait ? 88 : 54) * scaleUnit;

    // Avatar + @username followers row
    const avatarSize = (isPortrait ? 62 : 76) * scaleUnit;
    const avatarCenterX = padX + avatarSize / 2;
    const avatarCenterY = padY + avatarSize / 2;

    this.drawCircularAvatar(ctx, data.avatarUrl, data.username, avatarCenterX, avatarCenterY, avatarSize / 2, theme);

    ctx.save();
    const labelSize = (isPortrait ? 38 : 44) * scaleUnit;
    ctx.font = `600 ${labelSize}px Inter, sans-serif`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`@${data.username} ${data.subtitleLabel || 'followers'}`, padX + avatarSize + 20 * scaleUnit, avatarCenterY + 1 * scaleUnit);

    // Massive tabular follower counter
    const countSize = (isPortrait ? 136 : 162) * scaleUnit;
    const countY = padY + avatarSize + (isPortrait ? 18 : 16) * scaleUnit;
    ctx.font = `800 ${countSize}px Inter, sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'top';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 24 * scaleUnit;
    ctx.fillText(formatInt(currentFollowers), padX - 4 * scaleUnit, countY);
    ctx.shadowBlur = 0;

    // Pill badge: ▲ 154,110 +246%
    const { deltaText, pctText } = formatSignedGain(currentFollowers, data.startFollowers);
    const pillText = `▲ ${deltaText}  ${pctText}`;
    const pillFontSize = (isPortrait ? 34 : 39) * scaleUnit;
    ctx.font = `700 ${pillFontSize}px Inter, sans-serif`;
    const metrics = ctx.measureText(pillText);
    const pillPadX = 24 * scaleUnit;
    const pillH = (isPortrait ? 60 : 66) * scaleUnit;
    const pillW = metrics.width + pillPadX * 2;
    const pillY = countY + countSize + (isPortrait ? 10 : 12) * scaleUnit;

    this.roundRectPath(ctx, padX, pillY, pillW, pillH, pillH / 2);
    ctx.fillStyle = theme.badgeBg;
    ctx.fill();
    ctx.strokeStyle = theme.badgeBorder;
    ctx.lineWidth = Math.max(1.5, 2 * scaleUnit);
    ctx.stroke();

    ctx.fillStyle = theme.badgeText;
    ctx.textBaseline = 'middle';
    ctx.fillText(pillText, padX + pillPadX, pillY + pillH / 2 + 1 * scaleUnit);
    ctx.restore();

    void width;
    void height;
  }

  private drawCircularAvatar(
    ctx: CanvasRenderingContext2D,
    url: string,
    fallbackText: string,
    cx: number,
    cy: number,
    r: number,
    theme: ThemePalette
  ): void {
    const img = this.getImage(url);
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
      grad.addColorStop(0, theme.badgeBg);
      grad.addColorStop(1, theme.lineGlowInner);
      ctx.fillStyle = grad;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 ${r * 0.9}px Inter, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText((fallbackText.slice(0, 2) || 'X').toUpperCase(), cx, cy + r * 0.06);
    }
    ctx.restore();
  }

  private drawActivePostCard(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    data: VideoProjectData,
    m: MilestonePost,
    anchor: { x: number; y: number },
    alpha: number,
    localT: number,
    scaleUnit: number,
    isPortrait: boolean,
    allowTilt: boolean
  ): void {
    const cardW = (isPortrait ? 860 : 815) * scaleUnit;
    const cardH = (isPortrait ? 810 : 865) * scaleUnit;
    const targetX = isPortrait ? width * 0.5 : width * 0.72;
    const targetY = isPortrait ? height * 0.695 : height * 0.505;
    const tiltRad = allowTilt ? (m.tiltDeg * Math.PI) / 180 : 0;

    const animScale = clamp(alpha, 0, 1.08);
    const curX = lerp(anchor.x, targetX, easeOutCubic(Math.min(1, alpha)));
    const curY = lerp(anchor.y, targetY, easeOutCubic(Math.min(1, alpha)));

    // Crisp angled white connector line from dot to card edge
    const lineStart = anchor;
    const lineTargetX = isPortrait ? curX : curX - cardW * 0.44;
    const lineTargetY = isPortrait ? curY - cardH * 0.42 : curY + cardH * 0.14;

    ctx.save();
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(3, 5.5 * scaleUnit);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(lineStart.x, lineStart.y);
    ctx.lineTo(lineTargetX, lineTargetY);
    ctx.stroke();

    // Card transform
    ctx.translate(curX, curY);
    ctx.rotate(tiltRad * Math.min(1, alpha));
    ctx.scale(animScale, animScale);

    const x = -cardW / 2;
    const y = -cardH / 2;
    const radius = 38 * scaleUnit;

    // Elevation shadow + pure white X card surface
    ctx.shadowColor = 'rgba(0, 0, 0, 0.52)';
    ctx.shadowBlur = 64 * scaleUnit;
    ctx.shadowOffsetY = 22 * scaleUnit;
    this.roundRectPath(ctx, x, y, cardW, cardH, radius);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;

    const pad = 42 * scaleUnit;
    const innerW = cardW - pad * 2;

    // Header: avatar + Name + verified checkmark + @handle · Date
    const avR = 40 * scaleUnit;
    const avCx = x + pad + avR;
    const avCy = y + pad + avR;
    this.drawCircularAvatar(ctx, data.avatarUrl, data.username, avCx, avCy, avR, THEMES.emerald);

    const nameSize = 35 * scaleUnit;
    ctx.font = `700 ${nameSize}px Inter, sans-serif`;
    ctx.fillStyle = '#0f1419';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const nameX = avCx + avR + 18 * scaleUnit;
    const nameY = y + pad + 4 * scaleUnit;
    ctx.fillText(data.displayName, nameX, nameY);

    if (data.verified) {
      const nameW = ctx.measureText(data.displayName).width;
      this.drawVerifiedBadge(ctx, nameX + nameW + 22 * scaleUnit, nameY + nameSize * 0.5, 16 * scaleUnit);
    }

    const handleSize = 28 * scaleUnit;
    ctx.font = `500 ${handleSize}px Inter, sans-serif`;
    ctx.fillStyle = '#536471';
    ctx.fillText(`@${data.username} · ${m.dateLabel}`, nameX, nameY + nameSize + 6 * scaleUnit);

    // Post body text
    const textSize = 32 * scaleUnit;
    const textTop = y + pad + avR * 2 + 24 * scaleUnit;
    ctx.font = `500 ${textSize}px Inter, sans-serif`;
    ctx.fillStyle = '#0f1419';
    const textLines = this.wrapText(ctx, m.text, innerW, 3);
    const lineH = textSize * 1.28;
    textLines.forEach((line, idx) => {
      ctx.fillText(line, x + pad, textTop + idx * lineH);
    });

    // Media / Rich Thumbnail block
    const mediaTop = textTop + Math.max(1, textLines.length) * lineH + 20 * scaleUnit;
    const bottomFooterH = 190 * scaleUnit;
    const mediaH = Math.max(180 * scaleUnit, y + cardH - bottomFooterH - mediaTop);
    const mediaX = x + pad;

    ctx.save();
    this.roundRectPath(ctx, mediaX, mediaTop, innerW, mediaH, 24 * scaleUnit);
    ctx.clip();
    this.drawMilestoneMedia(ctx, mediaX, mediaTop, innerW, mediaH, m, scaleUnit);
    ctx.restore();

    // Subtle media border
    this.roundRectPath(ctx, mediaX, mediaTop, innerW, mediaH, 24 * scaleUnit);
    ctx.strokeStyle = 'rgba(15, 20, 25, 0.08)';
    ctx.lineWidth = Math.max(1, 1.5 * scaleUnit);
    ctx.stroke();

    // Optional badge pill (X Article, 1:44:01, etc.)
    if (m.mediaBadge) {
      const bFont = 22 * scaleUnit;
      ctx.font = `700 ${bFont}px Inter, sans-serif`;
      const bw = ctx.measureText(m.mediaBadge).width + 24 * scaleUnit;
      const bh = 38 * scaleUnit;
      const bx = mediaX + 16 * scaleUnit;
      const by = mediaTop + mediaH - bh - 16 * scaleUnit;
      this.roundRectPath(ctx, bx, by, bw, bh, 10 * scaleUnit);
      ctx.fillStyle = 'rgba(15, 20, 25, 0.82)';
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textBaseline = 'middle';
      ctx.fillText(m.mediaBadge, bx + 12 * scaleUnit, by + bh / 2 + 1 * scaleUnit);
    }

    // Counting big metric (e.g., "3.7M views" or "+13,054 followers in 2 days")
    const rollProgress = easeOutExpo(clamp(localT / 0.34, 0, 1));
    const displayVal = m.metricValue * rollProgress;
    const metricY = y + cardH - 160 * scaleUnit;

    if (m.metricType === 'followers') {
      const mainStr = `+${formatInt(displayVal)}`;
      const bigSize = 86 * scaleUnit;
      ctx.font = `900 ${bigSize}px Inter, sans-serif`;
      ctx.fillStyle = '#09090b';
      ctx.textBaseline = 'top';
      ctx.fillText(mainStr, x + pad, metricY + 6 * scaleUnit);

      const mainW = ctx.measureText(mainStr).width;
      const sufLines = m.metricSuffix.split('\n');
      const sufSize = 28 * scaleUnit;
      ctx.font = `600 ${sufSize}px Inter, sans-serif`;
      ctx.fillStyle = '#3f3f46';
      sufLines.forEach((sLine, idx) => {
        ctx.fillText(sLine, x + pad + mainW + 18 * scaleUnit, metricY + 14 * scaleUnit + idx * sufSize * 1.18);
      });
    } else {
      const mainStr = formatCompact(displayVal);
      const bigSize = 104 * scaleUnit;
      ctx.font = `900 ${bigSize}px Inter, sans-serif`;
      ctx.fillStyle = '#09090b';
      ctx.textBaseline = 'top';
      ctx.fillText(mainStr, x + pad, metricY - 6 * scaleUnit);

      const mainW = ctx.measureText(mainStr).width;
      ctx.font = `600 ${48 * scaleUnit}px Inter, sans-serif`;
      ctx.fillStyle = '#3f3f46';
      ctx.fillText(m.metricSuffix || 'views', x + pad + mainW + 18 * scaleUnit, metricY + 34 * scaleUnit);
    }

    // Engagement row: heart + likes, retweet + RTs
    const engY = y + cardH - 52 * scaleUnit;
    this.drawHeartIcon(ctx, x + pad + 14 * scaleUnit, engY + 8 * scaleUnit, 22 * scaleUnit);
    ctx.font = `600 ${25 * scaleUnit}px Inter, sans-serif`;
    ctx.fillStyle = '#3f3f46';
    ctx.textBaseline = 'middle';
    const likesStr = formatCompact(m.likes);
    ctx.fillText(likesStr, x + pad + 34 * scaleUnit, engY + 9 * scaleUnit);
    const likesW = ctx.measureText(likesStr).width;

    const rtX = x + pad + 62 * scaleUnit + likesW;
    this.drawRetweetIcon(ctx, rtX + 12 * scaleUnit, engY + 8 * scaleUnit, 23 * scaleUnit);
    ctx.fillText(formatCompact(m.retweets), rtX + 36 * scaleUnit, engY + 9 * scaleUnit);

    ctx.restore();
  }

  private drawRecapCollage(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    data: VideoProjectData,
    milestones: MilestonePost[],
    getPointWorld: (p: number) => { x: number; y: number },
    toScreen: (wx: number, wy: number) => { x: number; y: number },
    elapsed: number,
    scaleUnit: number,
    isPortrait: boolean,
    allowTilt: boolean
  ): void {
    const count = milestones.length;
    if (count === 0) return;

    // Precompute smart non-overlapping collage card centers
    const colsPortrait = count > 6 ? 4 : 3;
    const rowsPortrait = Math.ceil(count / colsPortrait);
    const cardW = (isPortrait ? (colsPortrait === 4 ? 222 : 284) : 216) * scaleUnit;
    const cardH = (isPortrait ? (colsPortrait === 4 ? 216 : 254) : 208) * scaleUnit;

    const slots = milestones.map((m, idx) => {
      const anchor = toScreen(getPointWorld(m.progress).x, getPointWorld(m.progress).y);
      let cx: number;
      let cy: number;

      if (isPortrait) {
        const col = idx % colsPortrait;
        const row = Math.floor(idx / colsPortrait);
        const gridW = width * 0.92;
        const cellW = gridW / colsPortrait;
        cx = width * 0.04 + cellW * (col + 0.5);
        const startY = rowsPortrait >= 2 ? height * 0.635 : height * 0.69;
        const rowStep = (cardH + 28 * scaleUnit);
        cy = startY + row * rowStep;
      } else {
        // Horizontal smart distribution alternating above/below curve
        const above = m.collageSide === 'above';
        if (above) {
          cx = clamp(anchor.x + (idx === 0 ? 52 : idx === 1 ? 115 : idx === 2 ? 195 : 20) * scaleUnit, cardW * 0.58, width * 0.58);
          cy = clamp(anchor.y - 235 * scaleUnit, height * 0.39, height * 0.54);
        } else {
          cx = clamp(anchor.x + (idx === 3 ? -38 : idx === 4 ? 112 : idx === count - 1 ? 76 : -18) * scaleUnit, width * 0.25, width - cardW * 0.58);
          cy = clamp(anchor.y + 245 * scaleUnit, height * 0.45, height * 0.815);
        }
      }
      return { m, anchor, cx, cy, idx };
    });

    // Multi-pass repulsion for landscape Polaroids so adjacent cards have clean breathing room
    if (!isPortrait) {
      for (let pass = 0; pass < 8; pass++) {
        for (let i = 0; i < slots.length; i++) {
          for (let j = i + 1; j < slots.length; j++) {
            const a = slots[i];
            const b = slots[j];
            const dx = b.cx - a.cx;
            const dy = b.cy - a.cy;
            const minX = cardW * 1.11;
            const minY = cardH * 0.98;
            if (Math.abs(dx) < minX && Math.abs(dy) < minY) {
              const push = (minX - Math.abs(dx)) * 0.52 * (dx >= 0 ? 1 : -1);
              a.cx = clamp(a.cx - push, cardW * 0.56, width - cardW * 0.56);
              b.cx = clamp(b.cx + push, cardW * 0.56, width - cardW * 0.56);
            }
          }
        }
      }
    }

    // Draw connector lines first so cards layer cleanly on top
    for (const s of slots) {
      const popT = clamp((elapsed - s.idx * 0.14) / 0.34, 0, 1);
      if (popT <= 0.01) continue;
      const eased = easeOutBack(popT);
      const curX = lerp(s.anchor.x, s.cx, Math.min(1, eased));
      const curY = lerp(s.anchor.y, s.cy, Math.min(1, eased));

      ctx.save();
      ctx.globalAlpha = clamp(popT * 1.4, 0, isPortrait ? 0.38 : 0.95);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(2, (isPortrait ? 2.6 : 4.2) * scaleUnit);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(s.anchor.x, s.anchor.y);
      ctx.lineTo(curX, curY);
      ctx.stroke();
      ctx.restore();
    }

    // Draw crisp miniature Polaroid cards
    for (const s of slots) {
      const popT = clamp((elapsed - s.idx * 0.14) / 0.36, 0, 1);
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
      ctx.shadowColor = 'rgba(0,0,0,0.48)';
      ctx.shadowBlur = 32 * scaleUnit;
      ctx.shadowOffsetY = 12 * scaleUnit;
      this.roundRectPath(ctx, x, y, cardW, cardH, 20 * scaleUnit);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.shadowColor = 'transparent';

      const pad = 12 * scaleUnit;
      const imgH = cardH - 64 * scaleUnit;
      ctx.save();
      this.roundRectPath(ctx, x + pad, y + pad, cardW - pad * 2, imgH, 12 * scaleUnit);
      ctx.clip();
      this.drawMilestoneMedia(ctx, x + pad, y + pad, cardW - pad * 2, imgH, s.m, scaleUnit * 0.45);
      ctx.restore();

      // Auto-fit mini metric footer so text NEVER overflows card edge
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      const labelMain =
        s.m.metricType === 'followers'
          ? `+${formatCompact(s.m.metricValue)}`
          : formatCompact(s.m.metricValue);
      const labelSub = s.m.metricType === 'followers' ? 'followers' : 'views';

      const innerAvailW = cardW - pad * 2 - 4 * scaleUnit;
      let mainSize = 34 * scaleUnit;
      let subSize = 19 * scaleUnit;
      const gap = 7 * scaleUnit;
      ctx.font = `900 ${mainSize}px Inter, sans-serif`;
      let mw = ctx.measureText(labelMain).width;
      ctx.font = `600 ${subSize}px Inter, sans-serif`;
      let sw = ctx.measureText(labelSub).width;
      if (mw + gap + sw > innerAvailW) {
        const fit = innerAvailW / (mw + gap + sw);
        mainSize *= fit;
        subSize *= fit;
        ctx.font = `900 ${mainSize}px Inter, sans-serif`;
        mw = ctx.measureText(labelMain).width;
      }

      const footerY = y + cardH - 27 * scaleUnit;
      ctx.font = `900 ${mainSize}px Inter, sans-serif`;
      ctx.fillStyle = '#09090b';
      ctx.fillText(labelMain, x + pad + 2 * scaleUnit, footerY);
      ctx.font = `600 ${subSize}px Inter, sans-serif`;
      ctx.fillStyle = '#52525b';
      ctx.fillText(labelSub, x + pad + 2 * scaleUnit + mw + gap, footerY + 2.5 * scaleUnit);

      ctx.restore();
    }

    // Re-emphasize white dots on top of lines
    for (const s of slots) {
      this.drawMilestoneDot(ctx, s.anchor.x, s.anchor.y, THEMES.emerald, scaleUnit, 0.92);
    }

    void data;
  }

  private drawFinalViewsStat(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    data: VideoProjectData,
    theme: ThemePalette,
    elapsed: number,
    scaleUnit: number,
    isPortrait: boolean
  ): void {
    const enter = easeOutBack(clamp(elapsed / 0.45, 0, 1));
    const countRoll = easeOutExpo(clamp(elapsed / 0.95, 0, 1));
    const valStr = formatCompact(data.totalViews * countRoll);

    ctx.save();
    const x = isPortrait ? width * 0.5 : width - 92 * scaleUnit;
    const y = isPortrait ? height * 0.915 : height - 155 * scaleUnit;

    ctx.translate(x, y);
    ctx.scale(0.88 + 0.12 * enter, 0.88 + 0.12 * enter);
    ctx.globalAlpha = clamp(elapsed / 0.25, 0, 1);

    ctx.textAlign = isPortrait ? 'center' : 'right';
    ctx.textBaseline = 'bottom';

    const bigSize = (isPortrait ? 104 : 118) * scaleUnit;
    ctx.font = `900 ${bigSize}px Inter, sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = theme.lineGlowOuter;
    ctx.shadowBlur = 32 * scaleUnit;
    ctx.fillText(valStr, 0, 0);
    ctx.shadowBlur = 0;

    ctx.font = `600 ${(isPortrait ? 32 : 34) * scaleUnit}px Inter, sans-serif`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.fillText(data.totalViewsLabel || 'views across posts', 0, (isPortrait ? 38 : 42) * scaleUnit);
    ctx.restore();
  }

  private drawMilestoneMedia(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    m: MilestonePost,
    scaleUnit: number
  ): void {
    // Use real uploaded/proxied image if provided and loaded
    const img = this.getImage(m.imageUrl);
    if (img) {
      const ratio = Math.max(w / img.width, h / img.height);
      const dw = img.width * ratio;
      const dh = img.height * ratio;
      ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
      return;
    }

    // Crisp editorial generated visuals matching the reference video aesthetic
    switch (m.artType) {
      case 'chart': {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(x, y, w, h);
        // grid lines
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
        ctx.lineWidth = Math.max(1, 1.2 * scaleUnit);
        for (let i = 1; i <= 4; i++) {
          const gy = y + (h * i) / 5;
          ctx.beginPath();
          ctx.moveTo(x + w * 0.05, gy);
          ctx.lineTo(x + w * 0.87, gy);
          ctx.stroke();
        }
        // exponential blue chart line
        ctx.beginPath();
        const pts = [0.06, 0.05, 0.14, 0.12, 0.28, 0.24, 0.21, 0.19, 0.42, 0.36, 0.62, 0.56, 0.9];
        pts.forEach((p, idx) => {
          const px = x + w * (0.06 + (idx / (pts.length - 1)) * 0.78);
          const py = y + h * (0.9 - p * 0.78);
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.strokeStyle = '#1d9bf0';
        ctx.lineWidth = Math.max(2, 4.5 * scaleUnit);
        ctx.lineJoin = 'round';
        ctx.stroke();
        // Right axis numbers
        ctx.fillStyle = '#334155';
        ctx.font = `600 ${Math.max(10, 20 * scaleUnit)}px Inter, sans-serif`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ['7.5 M', '5.6 M', '3.8 M', '1.9 M'].forEach((lbl, idx) => {
          ctx.fillText(lbl, x + w * 0.88, y + h * (0.14 + idx * 0.24));
        });
        break;
      }
      case 'dashboard': {
        ctx.fillStyle = '#090d12';
        ctx.fillRect(x, y, w, h);
        const cols = 4;
        const rows = 3;
        const pad = 8 * scaleUnit;
        const cw = (w - pad * (cols + 1)) / cols;
        const ch = (h - pad * (rows + 1)) / rows;
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const bx = x + pad + c * (cw + pad);
            const by = y + pad + r * (ch + pad);
            ctx.fillStyle = '#111827';
            this.roundRectPath(ctx, bx, by, cw, ch, 5 * scaleUnit);
            ctx.fill();
            const isGreen = (r + c) % 2 === 0;
            ctx.strokeStyle = isGreen ? '#22c55e' : '#f97316';
            ctx.lineWidth = Math.max(1.2, 2.2 * scaleUnit);
            ctx.beginPath();
            ctx.moveTo(bx + cw * 0.12, by + ch * 0.72);
            ctx.lineTo(bx + cw * 0.35, by + ch * 0.48);
            ctx.lineTo(bx + cw * 0.62, by + ch * (isGreen ? 0.54 : 0.68));
            ctx.lineTo(bx + cw * 0.88, by + ch * (isGreen ? 0.24 : 0.36));
            ctx.stroke();
          }
        }
        break;
      }
      case 'metrics': {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x, y, w, h);
        ctx.fillStyle = '#64748b';
        ctx.font = `600 ${Math.max(10, 20 * scaleUnit)}px Inter, sans-serif`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText('Account Value  ·  All time', x + w * 0.06, y + h * 0.08);
        ctx.fillStyle = '#0f172a';
        ctx.font = `800 ${Math.max(14, 42 * scaleUnit)}px Inter, sans-serif`;
        ctx.fillText('$10,038,721', x + w * 0.06, y + h * 0.2);
        ctx.fillStyle = '#16a34a';
        ctx.font = `700 ${Math.max(10, 24 * scaleUnit)}px Inter, sans-serif`;
        ctx.fillText('+$656,539 (+246%)', x + w * 0.06, y + h * 0.39);
        // green spark area
        ctx.beginPath();
        ctx.moveTo(x, y + h);
        ctx.lineTo(x, y + h * 0.82);
        ctx.lineTo(x + w * 0.25, y + h * 0.74);
        ctx.lineTo(x + w * 0.55, y + h * 0.68);
        ctx.lineTo(x + w * 0.78, y + h * 0.52);
        ctx.lineTo(x + w, y + h * 0.44);
        ctx.lineTo(x + w, y + h);
        ctx.closePath();
        const gg = ctx.createLinearGradient(0, y + h * 0.4, 0, y + h);
        gg.addColorStop(0, 'rgba(34, 197, 94, 0.28)');
        gg.addColorStop(1, 'rgba(34, 197, 94, 0.02)');
        ctx.fillStyle = gg;
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(x, y + h * 0.82);
        ctx.lineTo(x + w * 0.25, y + h * 0.74);
        ctx.lineTo(x + w * 0.55, y + h * 0.68);
        ctx.lineTo(x + w * 0.78, y + h * 0.52);
        ctx.lineTo(x + w, y + h * 0.44);
        ctx.strokeStyle = '#16a34a';
        ctx.lineWidth = Math.max(2, 4 * scaleUnit);
        ctx.stroke();
        break;
      }
      case 'article': {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(x, y, w, h);
        // Mock clean brokerage / summary card
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(x, y, w, h * 0.16);
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(x + w * 0.05, y + h * 0.24, w * 0.9, h * 0.12);
        ctx.fillStyle = '#22c55e';
        ctx.fillRect(x + w * 0.05, y + h * 0.24, w * 0.02, h * 0.12);
        ctx.fillStyle = '#0f172a';
        ctx.font = `700 ${Math.max(10, 26 * scaleUnit)}px Inter, sans-serif`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText('Positions  ·  Gain / Loss', x + w * 0.06, y + h * 0.44);
        ctx.fillStyle = '#16a34a';
        ctx.font = `800 ${Math.max(12, 34 * scaleUnit)}px Inter, sans-serif`;
        ctx.fillText('+326.7%', x + w * 0.06, y + h * 0.62);
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(x + w * 0.06, y + h * 0.82, w * 0.6, h * 0.06);
        break;
      }
      case 'podcast': {
        const bg = ctx.createLinearGradient(x, y, x + w, y + h);
        bg.addColorStop(0, '#09090b');
        bg.addColorStop(0.55, '#1c1917');
        bg.addColorStop(1, '#292524');
        ctx.fillStyle = bg;
        ctx.fillRect(x, y, w, h);
        // Warm studio bokeh lights
        const glow1 = ctx.createRadialGradient(x + w * 0.22, y + h * 0.25, 0, x + w * 0.22, y + h * 0.25, w * 0.35);
        glow1.addColorStop(0, 'rgba(34, 197, 94, 0.22)');
        glow1.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = glow1;
        ctx.fillRect(x, y, w, h);
        const glow2 = ctx.createRadialGradient(x + w * 0.82, y + h * 0.35, 0, x + w * 0.82, y + h * 0.35, w * 0.38);
        glow2.addColorStop(0, 'rgba(251, 191, 36, 0.24)');
        glow2.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = glow2;
        ctx.fillRect(x, y, w, h);
        // Podcast silhouette + mic
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.beginPath();
        ctx.arc(x + w * 0.5, y + h * 0.36, h * 0.16, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(x + w * 0.5, y + h * 0.78, w * 0.2, h * 0.32, 0, 0, Math.PI * 2);
        ctx.fill();
        // Mic boom line
        ctx.strokeStyle = 'rgba(255,255,255,0.35)';
        ctx.lineWidth = Math.max(2, 6 * scaleUnit);
        ctx.beginPath();
        ctx.moveTo(x + w * 0.62, y + h * 0.92);
        ctx.lineTo(x + w * 0.78, y + h * 0.55);
        ctx.stroke();
        // Audio waveform bars
        const barCount = 12;
        ctx.fillStyle = '#34d399';
        for (let i = 0; i < barCount; i++) {
          const bh = h * (0.06 + Math.abs(Math.sin(i * 0.9 + 0.4)) * 0.14);
          ctx.fillRect(x + w * 0.08 + i * (w * 0.028), y + h * 0.88 - bh, w * 0.016, bh);
        }
        break;
      }
      case 'grid': {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x, y, w, h);
        const cols = 4;
        const rows = 2;
        const colors = ['#0f766e', '#1d4ed8', '#334155', '#065f46', '#7c2d12', '#4c1d95', '#155e75', '#374151'];
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const cx = x + (w / cols) * (c + 0.5);
            const cy = y + (h / rows) * (r + 0.44);
            const rad = Math.min(w / cols, h / rows) * 0.27;
            ctx.fillStyle = colors[(r * cols + c) % colors.length];
            ctx.beginPath();
            ctx.arc(cx, cy, rad, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#cbd5e1';
            ctx.fillRect(cx - rad * 0.75, cy + rad + 6 * scaleUnit, rad * 1.5, Math.max(3, 7 * scaleUnit));
          }
        }
        break;
      }
      case 'selfie':
      default: {
        const bg = ctx.createLinearGradient(x, y, x + w, y + h);
        bg.addColorStop(0, '#0f2018');
        bg.addColorStop(1, '#1e3a2f');
        ctx.fillStyle = bg;
        ctx.fillRect(x, y, w, h);
        // Split video + chart overlay aesthetic
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fillRect(x + w * 0.52, y + h * 0.14, w * 0.42, h * 0.72);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = Math.max(2, 4 * scaleUnit);
        ctx.beginPath();
        ctx.moveTo(x + w * 0.56, y + h * 0.65);
        ctx.lineTo(x + w * 0.68, y + h * 0.42);
        ctx.lineTo(x + w * 0.8, y + h * 0.5);
        ctx.lineTo(x + w * 0.9, y + h * 0.28);
        ctx.stroke();
        // Play button circle on left
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.beginPath();
        ctx.arc(x + w * 0.28, y + h * 0.5, Math.min(w, h) * 0.14, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        const pr = Math.min(w, h) * 0.055;
        ctx.moveTo(x + w * 0.28 - pr * 0.6, y + h * 0.5 - pr);
        ctx.lineTo(x + w * 0.28 + pr * 1.1, y + h * 0.5);
        ctx.lineTo(x + w * 0.28 - pr * 0.6, y + h * 0.5 + pr);
        ctx.closePath();
        ctx.fill();
        break;
      }
    }
  }

  private drawVerifiedBadge(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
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

  private drawHeartIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number): void {
    ctx.save();
    ctx.strokeStyle = '#3f3f46';
    ctx.lineWidth = Math.max(1.5, s * 0.12);
    ctx.translate(cx, cy);
    const r = s * 0.48;
    ctx.beginPath();
    ctx.moveTo(0, r * 0.8);
    ctx.bezierCurveTo(-r * 1.15, r * 0.1, -r * 1.1, -r * 0.85, 0, -r * 0.3);
    ctx.bezierCurveTo(r * 1.1, -r * 0.85, r * 1.15, r * 0.1, 0, r * 0.8);
    ctx.stroke();
    ctx.restore();
  }

  private drawRetweetIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, s: number): void {
    ctx.save();
    ctx.strokeStyle = '#3f3f46';
    ctx.lineWidth = Math.max(1.5, s * 0.12);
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

  private wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
    const paragraphs = text.split('\n');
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
      let last = finalLines[lastIdx].replace(/[.,;:\s]+$/, '');
      while (last.length > 0 && ctx.measureText(`${last}…`).width > maxWidth) {
        last = last.slice(0, -1).trimEnd();
      }
      finalLines[lastIdx] = `${last}…`;
    }
    return finalLines;
  }

  private roundRectPath(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ): void {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }
}
