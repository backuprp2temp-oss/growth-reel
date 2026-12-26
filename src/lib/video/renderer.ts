import { TimelinePlan, VideoConfig, VideoProjectData } from '../../types';
import { clamp, easeOutCubic, lerp } from '../format';
import { sampleSeriesAt } from '../generator';
import { THEMES } from '../themes';
import { drawBackground, drawVignette } from './drawBackground';
import { drawFinalViewsStat, drawRecapCollage } from './drawCollage';
import {
  ChartBox,
  drawBaselineAndMonths,
  drawGrowthCurve,
  drawLeadingCursor,
  drawMilestoneDot,
} from './drawCurve';
import { drawHeaderHud } from './drawHud';
import { drawActivePostCard } from './drawPostCard';
import { ImageCache, sharedImageCache } from './imageCache';
import { evaluatePlaybackState } from './timeline';

export interface RenderOptions {
  /** When true, draws preview-only Reels/TikTok safe-zone guides (never exported). */
  showSafeZoneOverlay?: boolean;
}

export class VideoRenderer {
  private imageCache: ImageCache;

  constructor(onAssetLoad?: () => void, imageCache: ImageCache = sharedImageCache) {
    this.imageCache = imageCache;
    if (onAssetLoad) {
      this.imageCache.setOnLoad(onAssetLoad);
    }
  }

  public preloadAssets(data: VideoProjectData): void {
    this.imageCache.preload(data);
  }

  public async waitForAssets(data: VideoProjectData, timeoutMs = 4500): Promise<void> {
    await this.imageCache.waitForAssets(data, timeoutMs);
  }

  public renderFrame(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    data: VideoProjectData,
    config: VideoConfig,
    plan: TimelinePlan,
    timeSec: number,
    options?: RenderOptions
  ): void {
    const theme = THEMES[config.themeId] || THEMES.emerald;
    const t = clamp(timeSec, 0, plan.duration);
    const layoutMode: 'landscape' | 'portrait' | 'square' =
      height > width * 1.15 ? 'portrait' : width > height * 1.15 ? 'landscape' : 'square';
    const scaleUnit =
      layoutMode === 'portrait'
        ? width / 1080
        : layoutMode === 'square'
        ? width / 1080
        : height / 1080;

    const sortedMilestones = [...data.milestones].sort((a, b) => a.progress - b.progress);
    const state = evaluatePlaybackState(plan, t);

    // 1. Base chart geometry
    const chartBox: ChartBox =
      layoutMode === 'portrait'
        ? { left: width * 0.08, right: width * 0.92, top: height * 0.25, bottom: height * 0.51 }
        : layoutMode === 'square'
        ? { left: width * 0.07, right: width * 0.93, top: height * 0.28, bottom: height * 0.58 }
        : { left: width * 0.036, right: width * 0.925, top: height * 0.145, bottom: height * 0.89 };

    const chartW = chartBox.right - chartBox.left;
    const chartH = chartBox.bottom - chartBox.top;

    const getPointWorld = (progress: number) => {
      const val = sampleSeriesAt(data.series, progress);
      return {
        x: chartBox.left + progress * chartW,
        y: chartBox.bottom - val * chartH,
      };
    };

    const headWorld = getPointWorld(state.drawProgress);

    // 2. Smooth camera zoom & pan
    let cameraZoom = 1;
    let camFocusX = width * 0.5;
    let camFocusY = height * 0.5;

    if (t >= plan.drawStart && t < plan.zoomOutEnd) {
      const introZoom = easeOutCubic((t - plan.drawStart) / 0.85);
      const outZoom = 1 - state.overviewBlend;
      const targetZoom = layoutMode === 'portrait' ? 1.24 : layoutMode === 'square' ? 1.22 : 1.54;
      const blend = introZoom * outZoom;
      cameraZoom = lerp(1, targetZoom, blend);

      const desiredScreenX =
        layoutMode === 'portrait'
          ? width * 0.44
          : layoutMode === 'square'
          ? width * 0.24
          : width * 0.285;
      const desiredScreenY =
        layoutMode === 'portrait'
          ? height * 0.44
          : layoutMode === 'square'
          ? height * 0.62
          : height * 0.805;

      const worldCenterX = headWorld.x + (width * 0.5 - desiredScreenX) / cameraZoom;
      const worldCenterY = headWorld.y + (height * 0.5 - desiredScreenY) / cameraZoom;
      camFocusX = lerp(width * 0.5, worldCenterX, blend);
      camFocusY = lerp(height * 0.5, worldCenterY, blend);
    }

    const toScreen = (wx: number, wy: number) => ({
      x: (wx - camFocusX) * cameraZoom + width * 0.5,
      y: (wy - camFocusY) * cameraZoom + height * 0.5,
    });

    const headScreen = toScreen(headWorld.x, headWorld.y);

    // 3. Background & pattern
    drawBackground(
      ctx,
      width,
      height,
      theme,
      config.bgPattern,
      headScreen,
      camFocusX,
      camFocusY,
      cameraZoom,
      scaleUnit
    );

    // 4. Baseline & chronological ticks (smooth fade on overview)
    drawBaselineAndMonths(
      ctx,
      width,
      height,
      theme,
      chartBox,
      data.axisLabels,
      state.drawProgress,
      toScreen,
      scaleUnit,
      layoutMode === 'portrait',
      state.overviewBlend
    );

    // 5. Growth curve
    drawGrowthCurve(
      ctx,
      data,
      theme,
      chartBox,
      state.drawProgress,
      config.curveStyle,
      toScreen,
      scaleUnit,
      cameraZoom
    );

    // 6. Milestone dots
    for (const m of sortedMilestones) {
      if (m.progress > state.drawProgress + 0.002) continue;
      const pt = toScreen(getPointWorld(m.progress).x, getPointWorld(m.progress).y);
      const isActive =
        state.activeSegment && state.activeSegment.milestoneId === m.id && state.activeCardAlpha > 0.05;
      drawMilestoneDot(ctx, pt.x, pt.y, theme, scaleUnit, isActive ? 1.25 : 1.0);
    }

    // 7. Leading cursor dot
    drawLeadingCursor(ctx, headScreen.x, headScreen.y, theme, scaleUnit, t);

    // 8. Persistent Top-Left HUD
    const currentFollowers = lerp(
      data.startFollowers,
      data.endFollowers,
      sampleSeriesAt(data.series, state.drawProgress)
    );
    drawHeaderHud(
      ctx,
      width,
      height,
      this.imageCache,
      data,
      theme,
      currentFollowers,
      scaleUnit,
      layoutMode
    );

    // 9. Active Floating Post Card
    if (state.activeSegment && state.activeCardAlpha > 0.02) {
      const m = sortedMilestones[state.activeSegment.milestoneIndex];
      if (m) {
        const anchor = toScreen(getPointWorld(m.progress).x, getPointWorld(m.progress).y);
        drawActivePostCard(
          ctx,
          width,
          height,
          this.imageCache,
          data,
          m,
          theme,
          config.cardStyle,
          anchor,
          state.activeCardAlpha,
          state.activeCardRawT,
          scaleUnit,
          layoutMode,
          config.cardTilt,
          config.showAllMetrics
        );
      }
    }

    // 10. Recap Collage Finale
    if (config.showRecapCollage && t >= plan.collageStart && sortedMilestones.length > 0) {
      drawRecapCollage(
        ctx,
        width,
        height,
        this.imageCache,
        data,
        sortedMilestones,
        theme,
        config.cardStyle,
        chartBox,
        getPointWorld,
        toScreen,
        t - plan.collageStart,
        scaleUnit,
        layoutMode,
        config.cardTilt
      );
    }

    // 11. Finale Total Views Stat (+ optional CTA & watermark)
    if (t >= plan.totalStatStart) {
      drawFinalViewsStat(
        ctx,
        width,
        height,
        data,
        theme,
        t - plan.totalStatStart,
        scaleUnit,
        layoutMode,
        config.outroCta,
        config.showWatermark
      );
    }

    drawVignette(ctx, width, height, theme);

    // Preview-only Reels/TikTok safe-zone overlay (never rendered in exports)
    if (options?.showSafeZoneOverlay && layoutMode === 'portrait') {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
      ctx.lineWidth = Math.max(1.5, 2 * scaleUnit);
      ctx.setLineDash([8 * scaleUnit, 8 * scaleUnit]);
      const topSafe = height * 0.085;
      const bottomSafe = height * 0.80;
      const rightSafe = width * 0.86;
      ctx.strokeRect(width * 0.05, topSafe, rightSafe - width * 0.05, bottomSafe - topSafe);
      ctx.setLineDash([]);
      ctx.font = `600 ${20 * scaleUnit}px Inter, sans-serif`;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.textAlign = 'left';
      ctx.fillText('Reels / TikTok Safe Zone', width * 0.06, topSafe + 24 * scaleUnit);
      ctx.restore();
    }
  }
}
