import { VideoConfig } from '../../types';

export interface RenderDimensions {
  width: number;
  height: number;
}

function makeEven(n: number): number {
  const r = Math.round(n);
  return r % 2 === 0 ? r : r + 1;
}

export function getDimensions(config: VideoConfig): RenderDimensions {
  const is1080 = config.resolution === '1080p';
  switch (config.aspect) {
    case '9:16':
      return is1080 ? { width: 1080, height: 1920 } : { width: 720, height: 1280 };
    case '1:1':
      return is1080 ? { width: 1080, height: 1080 } : { width: 720, height: 720 };
    case '4:5': {
      const w = is1080 ? 1080 : 720;
      return { width: w, height: makeEven((w * 5) / 4) };
    }
    case '16:9':
    default:
      return is1080 ? { width: 1920, height: 1080 } : { width: 1280, height: 720 };
  }
}
