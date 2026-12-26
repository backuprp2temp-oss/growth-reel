import { TimelinePlan, TimelineSegment, VideoConfig, VideoProjectData } from '../../types';
import { clamp, easeInOutCubic, easeOutBack, lerp } from '../format';

export function buildTimelinePlan(data: VideoProjectData, config: VideoConfig): TimelinePlan {
  const total = config.durationSec;
  const hookDur = config.showRewindHook ? 0.62 : 0;
  const rewindDur = config.showRewindHook ? 0.58 : 0;
  const hookEnd = hookDur;
  const rewindEnd = hookEnd + rewindDur;
  const drawStart = rewindEnd;

  const sorted = [...data.milestones].sort((a, b) => a.progress - b.progress);
  const count = sorted.length;

  const zoomOutDur = 1.0;
  const collageDur =
    count === 0
      ? Math.max(1.8, total * 0.1)
      : config.showRecapCollage
      ? Math.max(2.9, Math.min(4.6, total * 0.135))
      : 1.9;
  const drawEnd = Math.max(drawStart + 4.0, total - zoomOutDur - collageDur);
  const drawBudget = Math.max(4.0, drawEnd - drawStart);

  // Allocate readable time between curve hops and milestone holds
  const holdFrac = count > 0 ? Math.min(0.66, 0.44 + count * 0.024) : 0;
  const totalHoldTime = drawBudget * holdFrac;
  const totalMoveTime = drawBudget - totalHoldTime;
  const holdPerCard = count > 0 ? totalHoldTime / count : 0;

  const segments: TimelineSegment[] = [];
  let cursorTime = drawStart;
  let prevProgress = 0;

  sorted.forEach((m, idx) => {
    const segDelta = Math.max(0.025, m.progress - prevProgress);
    const moveShare = segDelta / 1.08;
    const rawMove = totalMoveTime * moveShare + (idx === 0 ? 0.12 : 0);
    const safeMove = clamp(rawMove, 0.36, Math.max(0.45, totalMoveTime * (idx === 0 ? 0.3 : 0.42)));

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
  });

  // Normalize segments so the final curve hop finishes right at drawEnd
  if (segments.length > 0) {
    const tailMove = Math.max(0.65, drawBudget * 0.095);
    const targetLastEnd = drawEnd - tailMove;
    const actualLastEnd = segments[segments.length - 1].holdEnd;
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

  const zoomOutEnd = Math.min(total - 0.8, drawEnd + zoomOutDur);
  const collageStart = zoomOutEnd - 0.15;
  const totalStatStart = collageStart + Math.min(1.25, collageDur * 0.42);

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

export interface PlaybackState {
  drawProgress: number;
  activeSegment: TimelineSegment | null;
  activeCardAlpha: number;
  activeCardRawT: number;
  overviewBlend: number; // 0 = zoomed draw mode, 1 = full overview
}

export function evaluatePlaybackState(plan: TimelinePlan, timeSec: number): PlaybackState {
  const t = clamp(timeSec, 0, plan.duration);

  if (t < plan.hookEnd) {
    return {
      drawProgress: 1,
      activeSegment: null,
      activeCardAlpha: 0,
      activeCardRawT: 0,
      overviewBlend: 1,
    };
  }
  if (t < plan.rewindEnd) {
    const rp = (t - plan.hookEnd) / Math.max(0.01, plan.rewindEnd - plan.hookEnd);
    return {
      drawProgress: 1 - easeInOutCubic(rp),
      activeSegment: null,
      activeCardAlpha: 0,
      activeCardRawT: 0,
      overviewBlend: 1,
    };
  }
  if (t <= plan.drawEnd) {
    const segs = plan.segments;
    if (segs.length === 0) {
      return {
        drawProgress: easeInOutCubic(
          (t - plan.drawStart) / Math.max(0.01, plan.drawEnd - plan.drawStart)
        ),
        activeSegment: null,
        activeCardAlpha: 0,
        activeCardRawT: 0,
        overviewBlend: 0,
      };
    }
    if (t < segs[0].holdStart) {
      const mp = (t - plan.drawStart) / Math.max(0.01, segs[0].holdStart - plan.drawStart);
      return {
        drawProgress: lerp(0, segs[0].progress, easeInOutCubic(mp)),
        activeSegment: null,
        activeCardAlpha: 0,
        activeCardRawT: 0,
        overviewBlend: 0,
      };
    }
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      if (t >= s.holdStart && t <= s.holdEnd) {
        const localT = (t - s.holdStart) / Math.max(0.01, s.holdEnd - s.holdStart);
        const openDur = 0.16;
        const closeDur = 0.14;
        const alpha =
          localT < openDur
            ? easeOutBack(localT / openDur)
            : localT > 1 - closeDur
            ? 1 - easeInOutCubic((localT - (1 - closeDur)) / closeDur)
            : 1;
        return {
          drawProgress: s.progress,
          activeSegment: s,
          activeCardAlpha: alpha,
          activeCardRawT: localT,
          overviewBlend: 0,
        };
      }
      const next = segs[i + 1];
      if (next && t > s.holdEnd && t < next.holdStart) {
        const mp = (t - s.holdEnd) / Math.max(0.01, next.holdStart - s.holdEnd);
        return {
          drawProgress: lerp(s.progress, next.progress, easeInOutCubic(mp)),
          activeSegment: null,
          activeCardAlpha: 0,
          activeCardRawT: 0,
          overviewBlend: 0,
        };
      }
    }
    const last = segs[segs.length - 1];
    const mp = (t - last.holdEnd) / Math.max(0.01, plan.drawEnd - last.holdEnd);
    return {
      drawProgress: lerp(last.progress, 1, easeInOutCubic(mp)),
      activeSegment: null,
      activeCardAlpha: 0,
      activeCardRawT: 0,
      overviewBlend: 0,
    };
  }

  const outBlend = clamp((t - plan.drawEnd) / Math.max(0.01, plan.zoomOutEnd - plan.drawEnd), 0, 1);
  return {
    drawProgress: 1,
    activeSegment: null,
    activeCardAlpha: 0,
    activeCardRawT: 0,
    overviewBlend: easeInOutCubic(outBlend),
  };
}
