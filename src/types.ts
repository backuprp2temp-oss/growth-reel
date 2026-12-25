export type ThemeId = 'emerald' | 'ocean' | 'gold' | 'rose';

export interface ThemePalette {
  id: ThemeId;
  name: string;
  bgBase: string;
  bgCenter: string;
  dotColor: string;
  lineGlowOuter: string;
  lineGlowInner: string;
  lineCore: string;
  areaTop: string;
  areaBottom: string;
  badgeBg: string;
  badgeBorder: string;
  badgeText: string;
  cursorHalo: string;
  cursorRing: string;
  swatch: string;
}

export type MilestoneMetricType = 'views' | 'followers';
export type MilestoneArtType = 'chart' | 'dashboard' | 'metrics' | 'article' | 'podcast' | 'grid' | 'selfie' | 'custom';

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
  totalViewsLabel: string; // e.g. "views across 84 posts" or "views in one year"
  axisLabels: string[]; // Dynamic chronological labels matching real fetched posts
  dateRangeLabel: string;
  yearLabel: string;
  subtitleLabel: string; // e.g. "followers"
  /** Normalized 0..1 curve samples (length e.g. 160) */
  series: number[];
  milestones: MilestonePost[];
  /** Extra real fetched posts from X so users can swap/add in 1 click */
  availablePosts: RealXPost[];
  source: 'live-timeline' | 'live-profile' | 'csv';
  sourceNote: string;
}

export interface VideoConfig {
  aspect: '16:9' | '9:16';
  resolution: '1080p' | '720p';
  durationSec: 18 | 25 | 33;
  themeId: ThemeId;
  showRewindHook: boolean;
  enableAudio: boolean;
  cardTilt: boolean;
  showRecapCollage: boolean;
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
