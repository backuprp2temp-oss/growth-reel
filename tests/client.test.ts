import { describe, expect, it } from 'vitest';
import { parseTweetsArchiveFiles } from '../src/lib/archiveParser';
import { mergeRealPost, parseAnalyticsCsv } from '../src/lib/generator';
import { createSampleProject } from '../src/lib/sampleProject';
import { buildTimelinePlan, evaluatePlaybackState } from '../src/lib/video/timeline';
import { RealXPost, VideoConfig } from '../src/types';

const BASE_CONFIG: VideoConfig = {
  aspect: '16:9',
  resolution: '1080p',
  fps: 30,
  durationSec: 33,
  themeId: 'emerald',
  cardStyle: 'light',
  bgPattern: 'dots',
  curveStyle: 'smooth',
  showRewindHook: true,
  showRecapCollage: true,
  showAllMetrics: false,
  showSafeZone: false,
  cardTilt: true,
  enableAudio: false,
  audioPreset: 'silent',
  audioVolume: 0,
  outroCta: '',
  showWatermark: false,
};

describe('mergeRealPost', () => {
  it('never overwrites existing archive imageUrl with undefined', () => {
    const base: RealXPost = {
      id: '123',
      url: 'https://x.com/u/status/123',
      text: 'Hello',
      createdAt: '2026-01-01T00:00:00Z',
      timestamp: 1767225600000,
      dateLabel: 'Jan 1',
      monthIndex: 0,
      year: 2026,
      likes: 10,
      retweets: 2,
      replies: 1,
      bookmarks: 0,
      views: 0,
      imageUrl: '/api/image-proxy?url=https%3A%2F%2Fpbs.twimg.com%2Fmedia%2Fabc.jpg',
      mediaType: 'image',
    };
    const merged = mergeRealPost(base, { views: 55_000, imageUrl: undefined });
    expect(merged.views).toBe(55_000);
    expect(merged.imageUrl).toBe(base.imageUrl);
  });
});

describe('parseTweetsArchiveFiles', () => {
  it('parses YTD tweets.js, skips RTs, preserves self-threads, and decodes entities', () => {
    const ytd = `window.YTD.tweets.part0 = ${JSON.stringify([
      {
        tweet: {
          id_str: '100',
          full_text: 'RT @someone else repost',
          created_at: 'Mon Jan 05 12:00:00 +0000 2026',
          favorite_count: '500',
        },
      },
      {
        tweet: {
          id_str: '101',
          full_text: 'Original post &amp; thoughts',
          created_at: 'Mon Feb 02 12:00:00 +0000 2026',
          favorite_count: '200',
          retweet_count: '30',
        },
      },
      {
        tweet: {
          id_str: '102',
          full_text: 'Part 2 of my own thread',
          created_at: 'Mon Feb 02 12:05:00 +0000 2026',
          in_reply_to_status_id_str: '101',
          in_reply_to_screen_name: 'alice',
          favorite_count: '120',
          retweet_count: '15',
        },
      },
      {
        tweet: {
          id_str: '103',
          full_text: '@bob nice post',
          created_at: 'Mon Feb 03 12:00:00 +0000 2026',
          in_reply_to_status_id_str: '999',
          in_reply_to_screen_name: 'bob',
          favorite_count: '5',
        },
      },
    ])}`;

    const res = parseTweetsArchiveFiles([ytd], 2026, 'alice');
    expect(res).not.toBeNull();
    expect(res?.selectedYear).toBe(2026);
    expect(res?.totalTweetsInYear).toBe(3); // RT skipped
    expect(res?.selectedPosts.some((p) => p.id === '101')).toBe(true);
    expect(res?.selectedPosts.some((p) => p.id === '102')).toBe(true); // self-thread preserved
    expect(res?.selectedPosts[0].text).toContain('&');
  });
});

describe('parseAnalyticsCsv', () => {
  it('handles New follows minus Unfollows and unsorted date rows', () => {
    const csv = [
      'Date,New follows,Unfollows,Impressions',
      '"2026-01-03",50,10,"1,200"',
      '"2026-01-01",100,5,"2,000"',
      '"2026-01-02",40,20,"800"',
    ].join('\n');

    const res = parseAnalyticsCsv(csv);
    expect(res).not.toBeNull();
    expect(res?.rowCount).toBe(3);
    expect(res?.totalViews).toBe(4000);
    // Jan 1 net=95, Jan 2 net=115, Jan 3 net=155
    expect(res?.startFollowers).toBe(95);
    expect(res?.endFollowers).toBe(155);
  });
});

describe('buildTimelinePlan & evaluatePlaybackState', () => {
  it('builds strictly monotonic segments across durations and empty milestones', () => {
    const sample = createSampleProject();
    for (const dur of [18, 25, 33, 45] as const) {
      const plan = buildTimelinePlan(sample, { ...BASE_CONFIG, durationSec: dur });
      expect(plan.duration).toBe(dur);
      expect(plan.segments).toHaveLength(sample.milestones.length);
      for (let i = 0; i < plan.segments.length; i++) {
        const s = plan.segments[i];
        expect(s.startTime).toBeLessThanOrEqual(s.holdStart);
        expect(s.holdStart).toBeLessThan(s.holdEnd);
        if (i > 0) {
          expect(s.startTime).toBeGreaterThanOrEqual(plan.segments[i - 1].holdEnd - 1e-6);
        }
      }
      const endState = evaluatePlaybackState(plan, dur);
      expect(endState.drawProgress).toBe(1);
    }

    const empty = { ...sample, milestones: [] };
    const emptyPlan = buildTimelinePlan(empty, BASE_CONFIG);
    expect(emptyPlan.segments).toHaveLength(0);
    expect(evaluatePlaybackState(emptyPlan, emptyPlan.drawEnd).drawProgress).toBeCloseTo(1, 3);
  });
});
