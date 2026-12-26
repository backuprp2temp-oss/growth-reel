export type ThemeId =
  | 'emerald'
  | 'ocean'
  | 'gold'
  | 'rose'
  | 'violet'
  | 'mono'
  | 'paper';

export type AspectRatio = '16:9' | '9:16' | '1:1' | '4:5';
export type CardStyle = 'light' | 'dark' | 'glass';
export type BgPattern = 'dots' | 'grid' | 'clean' | 'grain';
export type CurveStyle = 'smooth' | 'crisp';
export type AudioPreset = 'synth' | 'minimal' | 'silent';

export interface ThemePalette {
  id: ThemeId;
  name: string;
  isLight: boolean;
  bgBase: string;
  bgCenter: string;
  dotColor: string;
  gridColor: string;
  lineGlowOuter: string;
  lineGlowInner: string;
  lineCore: string;
  areaTop: string;
  areaBottom: string;
  badgeBg: string;
  badgeBorder: string;
  badgeText: string;
  cursorHalo: string;
  cursorMid: string;
  cursorRing: string;
  textPrimary: string;
  textSecondary: string;
  axisLine: string;
  axisLabel: string;
  vignetteColor: string;
  connectorColor: string;
  dotCore: string;
  swatch: string;
  accentHex: string;
}

export type MilestoneMetricType = 'views' | 'followers';
export type MilestoneArtType =
  | 'quote'
  | 'article'
  | 'podcast'
  | 'video'
  | 'grid'
  | 'spotlight'
  | 'custom';

export interface RealXPost {
  id: string;
  url: string;
  text: string;
  createdAt: string;
  timestamp: number;
  dateLabel: string;
  monthIndex: number;
  year: number;
  likes: number;
  retweets: number;
  replies: number;
  bookmarks: number;
  views: number;
  imageUrl?: string;
  mediaType: 'image' | 'video' | 'article' | 'none';
  mediaBadge?: string;
  isReply?: boolean;
}

export interface MilestonePost {
  id: string;
  url?: string;
  /** Position along the curve (0..1) */
  progress: number;
  dateLabel: string;
  text: string;
  metricType: MilestoneMetricType;
  /** Primary metric number (real views or follower gain) */
  metricValue: number;
  metricSuffix: string; // e.g., "views" or "followers\nin 2 days"
  likes: number;
  retweets: number;
  replies?: number;
  bookmarks?: number;
  mediaBadge?: string; // e.g. "X Article", "1:08", "0:21"
  imageUrl?: string;
  artType: MilestoneArtType;
  /** Tilt direction in degrees for playful floating card feel */
  tiltDeg: number;
  /** Recap position offset preference ('above' | 'below') */
  collageSide: 'above' | 'below';
  /** Extra follower jump contributed right after this milestone */
  followerJumpWeight: number;
}

export interface VideoProjectData {
  username: string;
  displayName: string;
  avatarUrl: string;
  verified: boolean;
  startFollowers: number;
  endFollowers: number;
  totalViews: number;
  totalViewsLabel: string;
  axisLabels: string[];
  dateRangeLabel: string;
  yearLabel: string;
  subtitleLabel: string;
  /** Normalized 0..1 curve samples */
  series: number[];
  milestones: MilestonePost[];
  /** Extra real fetched posts from X so users can swap/add in 1 click */
  availablePosts: RealXPost[];
  /** Available years when loaded from an X Archive */
  archiveYears?: number[];
  source: 'live-timeline' | 'live-profile' | 'csv' | 'archive' | 'demo';
  sourceNote: string;
}

export interface VideoConfig {
  aspect: AspectRatio;
  resolution: '1080p' | '720p';
  fps: 30 | 60;
  durationSec: 18 | 25 | 33 | 45;
  themeId: ThemeId;
  cardStyle: CardStyle;
  bgPattern: BgPattern;
  curveStyle: CurveStyle;
  showRewindHook: boolean;
  showRecapCollage: boolean;
  showAllMetrics: boolean;
  showSafeZone: boolean;
  cardTilt: boolean;
  enableAudio: boolean;
  audioPreset: AudioPreset;
  audioVolume: number; // 0..1
  outroCta: string;
  showWatermark: boolean;
}

export interface TimelineSegment {
  milestoneId: string;
  milestoneIndex: number;
  progress: number;
  startTime: number;
  holdStart: number;
  holdEnd: number;
  endTime: number;
}

export interface TimelinePlan {
  duration: number;
  hookEnd: number;
  rewindEnd: number;
  drawStart: number;
  drawEnd: number;
  zoomOutEnd: number;
  collageStart: number;
  totalStatStart: number;
  segments: TimelineSegment[];
}
