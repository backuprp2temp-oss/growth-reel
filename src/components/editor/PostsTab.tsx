import { FormEvent, useEffect, useMemo, useState } from 'react';
import { ArrowUpDown, Link2, Loader2, Plus } from 'lucide-react';
import { buildGrowthSeries, realPostToMilestone } from '../../lib/generator';
import { clamp } from '../../lib/format';
import { MilestonePost, RealXPost, VideoProjectData } from '../../types';
import { MilestoneCard } from './MilestoneCard';
import { PostPicker } from './PostPicker';

interface PostsTabProps {
  data: VideoProjectData;
  onChangeData: (next: VideoProjectData) => void;
  onJumpToMilestone: (milestoneId: string) => void;
  expandedId: string | null;
  onExpandChange: (id: string | null) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export function PostsTab({
  data,
  onChangeData,
  onJumpToMilestone,
  expandedId,
  onExpandChange,
  onNotify,
}: PostsTabProps) {
  const [showPicker, setShowPicker] = useState(false);
  const [quickUrl, setQuickUrl] = useState('');
  const [addingUrl, setAddingUrl] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragTargetIdx, setDragTargetIdx] = useState<number | null>(null);

  const existingIds = useMemo(
    () => new Set(data.milestones.map((m) => m.id)),
    [data.milestones]
  );

  // Scroll auto-selected milestone into view when clicked on the timeline
  useEffect(() => {
    if (!expandedId) return;
    const el = document.getElementById(`milestone-item-${expandedId}`);
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [expandedId]);

  const commitMilestones = (nextMilestones: MilestonePost[], rebuild = true, sort = true) => {
    const ordered = sort
      ? [...nextMilestones].sort((a, b) => a.progress - b.progress)
      : nextMilestones;
    onChangeData({
      ...data,
      milestones: ordered,
      series: rebuild
        ? buildGrowthSeries(ordered, `${data.username}-${ordered.length}-${Date.now()}`)
        : data.series,
    });
  };

  const addRealPost = (post: RealXPost) => {
    if (existingIds.has(`x-${post.id}`)) {
      onNotify('That post is already on your timeline.', 'info');
      return;
    }
    const maxViews = Math.max(post.views, ...data.milestones.map((m) => m.metricValue), 1);
    const nextProgress = clamp(0.08 + data.milestones.length * 0.1, 0.08, 0.92);
    const added = realPostToMilestone(post, nextProgress, data.milestones.length, maxViews);
    commitMilestones([...data.milestones, added], true, true);
    onExpandChange(added.id);
    setShowPicker(false);
    onNotify(`Added post from ${post.dateLabel}.`, 'success');
  };

  const addManualMilestone = () => {
    const id = `m-${Date.now()}`;
    const newM: MilestonePost = {
      id,
      progress: 0.5,
      dateLabel: 'Jun 15',
      text: `Key milestone post from @${data.username}.`,
      metricType: 'views',
      metricValue: 250_000,
      metricSuffix: 'views',
      likes: 2_400,
      retweets: 180,
      artType: 'quote',
      tiltDeg: data.milestones.length % 2 === 0 ? -1.8 : 1.8,
      collageSide: data.milestones.length % 2 === 0 ? 'above' : 'below',
      followerJumpWeight: 1.0,
    };
    commitMilestones([...data.milestones, newM], true, true);
    onExpandChange(id);
  };

  const fetchTweetData = async (url: string) => {
    const res = await fetch(`/api/tweet?url=${encodeURIComponent(url)}`);
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Could not import post.');
    return json;
  };

  const handleAddByUrl = async (e: FormEvent) => {
    e.preventDefault();
    const url = quickUrl.trim();
    if (!url) return;
    setAddingUrl(true);
    try {
      const json = await fetchTweetData(url);
      const id = `x-${json.id || Date.now()}`;
      const newM: MilestonePost = {
        id,
        url: json.url || url,
        progress: clamp(0.1 + data.milestones.length * 0.1, 0.08, 0.92),
        dateLabel: json.dateLabel || 'Post',
        text: json.text || '',
        metricType: json.views > 0 ? 'views' : 'views',
        metricValue: json.views > 0 ? json.views : json.likes || 0,
        metricSuffix: json.views > 0 ? 'views' : 'likes',
        likes: json.likes || 0,
        retweets: json.retweets || 0,
        replies: json.replies || 0,
        bookmarks: json.bookmarks || 0,
        mediaBadge: json.mediaBadge,
        imageUrl: json.imageUrl,
        artType: json.imageUrl ? 'custom' : 'quote',
        tiltDeg: data.milestones.length % 2 === 0 ? -1.8 : 1.8,
        collageSide: data.milestones.length % 2 === 0 ? 'above' : 'below',
        followerJumpWeight: 1.15,
      };
      commitMilestones([...data.milestones, newM], true, true);
      onExpandChange(id);
      setQuickUrl('');
      onNotify(`Imported post from ${newM.dateLabel}.`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Post lookup failed.', 'error');
    } finally {
      setAddingUrl(false);
    }
  };

  const handleEvenlySpace = () => {
    if (data.milestones.length < 2) return;
    const spaced = data.milestones.map((m, idx) => ({
      ...m,
      progress: clamp(0.08 + (idx / (data.milestones.length - 1)) * 0.84, 0.05, 0.93),
    }));
    commitMilestones(spaced, true, false);
    onNotify('Evenly spaced posts across the curve.', 'info');
  };

  const handleDropReorder = (targetIdx: number) => {
    if (dragIdx === null || dragIdx === targetIdx) {
      setDragIdx(null);
      setDragTargetIdx(null);
      return;
    }
    const list = [...data.milestones];
    const [moved] = list.splice(dragIdx, 1);
    list.splice(targetIdx, 0, moved);
    const reSpaced = list.map((m, idx) => ({
      ...m,
      progress:
        list.length <= 1 ? 0.5 : clamp(0.08 + (idx / (list.length - 1)) * 0.84, 0.05, 0.93),
      tiltDeg: idx % 2 === 0 ? -1.8 : 1.8,
      collageSide: (idx % 2 === 0 ? 'above' : 'below') as 'above' | 'below',
    }));
    commitMilestones(reSpaced, true, false);
    setDragIdx(null);
    setDragTargetIdx(null);
  };

  return (
    <div className="space-y-3">
      {/* Top-level Add from X URL */}
      <form onSubmit={handleAddByUrl} className="flex gap-1.5">
        <input
          type="text"
          value={quickUrl}
          onChange={(e) => setQuickUrl(e.target.value)}
          placeholder="Paste X post URL to add…"
          aria-label="Add milestone from X post URL"
          className="studio-focus min-w-0 flex-1 rounded-lg border border-white/10 bg-[#0b0c0e] px-2.5 py-2 text-xs text-white placeholder-zinc-500"
        />
        <button
          type="submit"
          disabled={addingUrl || !quickUrl.trim()}
          className="studio-focus inline-flex shrink-0 items-center gap-1 rounded-lg bg-white px-3 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:opacity-45"
        >
          {addingUrl ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Link2 className="h-3.5 w-3.5" />}
          Add
        </button>
      </form>

      {/* Toolbar */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-zinc-400">
          Milestones ({data.milestones.length})
        </span>
        <div className="flex items-center gap-1.5">
          {data.milestones.length >= 2 && (
            <button
              type="button"
              onClick={handleEvenlySpace}
              title="Evenly distribute posts along the curve"
              className="studio-focus inline-flex items-center gap-1 rounded-md border border-white/10 bg-[#181b20] px-2 py-1 text-[11px] font-medium text-zinc-300 hover:bg-white/10"
            >
              <ArrowUpDown className="h-3 w-3" /> Space
            </button>
          )}
          {data.availablePosts.length > 0 && (
            <button
              type="button"
              onClick={() => setShowPicker((v) => !v)}
              className="studio-focus rounded-md border border-white/12 bg-[#181b20] px-2.5 py-1 text-[11px] font-semibold text-zinc-200 hover:bg-white/10"
            >
              {showPicker ? 'Hide Picker' : 'Pick Real'}
            </button>
          )}
          <button
            type="button"
            onClick={addManualMilestone}
            className="studio-focus inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/16"
          >
            <Plus className="h-3 w-3" /> Manual
          </button>
        </div>
      </div>

      {showPicker && data.availablePosts.length > 0 && (
        <PostPicker
          username={data.username}
          availablePosts={data.availablePosts}
          existingMilestoneIds={existingIds}
          onAddPost={addRealPost}
        />
      )}

      {data.milestones.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/15 bg-[#0b0c0e] p-6 text-center text-xs text-zinc-400">
          No posts yet. Paste an X post URL above or click <strong>Manual</strong> to create your first card.
        </div>
      ) : (
        <div className="space-y-2">
          {data.milestones.map((m, idx) => (
            <MilestoneCard
              key={m.id}
              milestone={m}
              index={idx}
              isExpanded={expandedId === m.id}
              onToggleExpand={() => onExpandChange(expandedId === m.id ? null : m.id)}
              onJump={() => onJumpToMilestone(m.id)}
              onDelete={() => {
                const next = data.milestones.filter((item) => item.id !== m.id);
                commitMilestones(next, true, false);
                if (expandedId === m.id) onExpandChange(null);
              }}
              onUpdate={(patch, rebuild) => {
                const next = data.milestones.map((item) =>
                  item.id === m.id ? { ...item, ...patch } : item
                );
                commitMilestones(next, Boolean(rebuild), Boolean(rebuild));
              }}
              onFetchUrl={async (url) => {
                try {
                  const json = await fetchTweetData(url);
                  const next = data.milestones.map((item) =>
                    item.id === m.id
                      ? {
                          ...item,
                          url: json.url || url,
                          text: json.text || item.text,
                          dateLabel: json.dateLabel || item.dateLabel,
                          likes: json.likes > 0 ? json.likes : item.likes,
                          retweets: json.retweets > 0 ? json.retweets : item.retweets,
                          replies: json.replies ?? item.replies,
                          bookmarks: json.bookmarks ?? item.bookmarks,
                          metricValue: json.views > 0 ? json.views : item.metricValue,
                          metricType: json.views > 0 ? ('views' as const) : item.metricType,
                          metricSuffix: json.views > 0 ? 'views' : item.metricSuffix,
                          imageUrl: json.imageUrl || item.imageUrl,
                          artType: json.imageUrl ? ('custom' as const) : item.artType,
                          mediaBadge: json.mediaBadge || item.mediaBadge,
                        }
                      : item
                  );
                  commitMilestones(next, false, false);
                  onNotify('Updated card from X post URL.', 'success');
                } catch (err) {
                  onNotify(err instanceof Error ? err.message : 'Post lookup failed.', 'error');
                }
              }}
              draggableProps={{
                onDragStart: () => setDragIdx(idx),
                onDragOver: (e) => {
                  e.preventDefault();
                  setDragTargetIdx(idx);
                },
                onDrop: () => handleDropReorder(idx),
                onDragEnd: () => {
                  setDragIdx(null);
                  setDragTargetIdx(null);
                },
                isDragTarget: dragTargetIdx === idx && dragIdx !== idx,
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
