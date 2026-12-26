import { ChangeEvent, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  GripVertical,
  ImagePlus,
  Link2,
  Loader2,
  Play,
  Trash2,
} from 'lucide-react';
import { formatCompact } from '../../lib/format';
import { compressImageFile } from '../../lib/imageUtils';
import { MilestoneArtType, MilestonePost } from '../../types';

const ART_OPTIONS: Array<{ value: MilestoneArtType; label: string }> = [
  { value: 'quote', label: 'Quote Poster' },
  { value: 'article', label: 'Article Sheet' },
  { value: 'podcast', label: 'Podcast Wave' },
  { value: 'video', label: 'Video Poster' },
  { value: 'grid', label: 'Moments Grid' },
  { value: 'spotlight', label: 'Stat Spotlight' },
  { value: 'custom', label: 'Uploaded Image' },
];

interface MilestoneCardProps {
  milestone: MilestonePost;
  index: number;
  isExpanded: boolean;
  onToggleExpand: () => void;
  onJump: () => void;
  onUpdate: (patch: Partial<MilestonePost>, rebuildCurve?: boolean) => void;
  onDelete: () => void;
  onFetchUrl: (url: string) => Promise<void>;
  draggableProps?: {
    onDragStart: () => void;
    onDragOver: (e: React.DragEvent) => void;
    onDrop: () => void;
    onDragEnd: () => void;
    isDragTarget: boolean;
  };
}

export function MilestoneCard({
  milestone: m,
  index,
  isExpanded,
  onToggleExpand,
  onJump,
  onUpdate,
  onDelete,
  onFetchUrl,
  draggableProps,
}: MilestoneCardProps) {
  const [urlInput, setUrlInput] = useState(m.url || '');
  const [fetching, setFetching] = useState(false);

  const handleUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 1600, 0.86);
      onUpdate({ imageUrl: compressed, artType: 'custom' });
    } catch {
      // ignore invalid file
    }
    e.target.value = '';
  };

  const handleLookup = async () => {
    const trimmed = urlInput.trim();
    if (!trimmed) return;
    setFetching(true);
    try {
      await onFetchUrl(trimmed);
    } finally {
      setFetching(false);
    }
  };

  return (
    <div
      id={`milestone-item-${m.id}`}
      draggable={Boolean(draggableProps)}
      onDragStart={draggableProps?.onDragStart}
      onDragOver={draggableProps?.onDragOver}
      onDrop={draggableProps?.onDrop}
      onDragEnd={draggableProps?.onDragEnd}
      className={`rounded-xl border transition ${
        draggableProps?.isDragTarget
          ? 'border-white/50 bg-white/[0.08]'
          : isExpanded
          ? 'border-white/20 bg-[#181b20]'
          : 'border-white/[0.08] bg-[#14171b] hover:border-white/16'
      }`}
    >
      {/* Compact Header Row */}
      <div className="flex items-center gap-2 p-2.5">
        <span
          className="cursor-grab text-zinc-500 hover:text-zinc-300 active:cursor-grabbing"
          title="Drag to reorder"
        >
          <GripVertical className="h-3.5 w-3.5" />
        </span>

        <button
          type="button"
          onClick={onToggleExpand}
          aria-expanded={isExpanded}
          className="studio-focus flex min-w-0 flex-1 items-center gap-2.5 rounded-md text-left"
        >
          {m.imageUrl ? (
            <img
              src={m.imageUrl}
              alt=""
              className="h-9 w-9 shrink-0 rounded-md border border-white/10 object-cover"
            />
          ) : (
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-white/10 bg-[#0b0c0e] font-mono-num text-[11px] font-bold text-zinc-300">
              #{index + 1}
            </div>
          )}

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
              <span>{m.dateLabel}</span>
              <span className="text-zinc-500">·</span>
              <span className="font-mono-num text-zinc-300">
                {m.metricType === 'followers' ? '+' : ''}
                {formatCompact(m.metricValue)} {m.metricType === 'followers' ? 'fol' : 'views'}
              </span>
            </div>
            <div className="truncate text-[11px] text-zinc-400">{m.text || 'Untitled post'}</div>
          </div>

          {isExpanded ? (
            <ChevronDown className="h-4 w-4 shrink-0 text-zinc-400" />
          ) : (
            <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" />
          )}
        </button>

        <button
          type="button"
          onClick={onJump}
          aria-label={`Jump preview to post ${index + 1}`}
          title="Jump preview here"
          className="studio-focus rounded-md p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
        >
          <Play className="h-3.5 w-3.5 fill-current" />
        </button>

        <button
          type="button"
          onClick={onDelete}
          aria-label={`Delete post ${index + 1}`}
          title="Delete post"
          className="studio-focus rounded-md p-1.5 text-zinc-400 hover:bg-rose-500/15 hover:text-rose-400"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Expanded Edit Fields */}
      {isExpanded && (
        <div className="space-y-3 border-t border-white/[0.08] p-3">
          {/* Optional URL autofill */}
          <div className="flex gap-1.5">
            <input
              type="text"
              placeholder="Paste X post URL to replace…"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              className="studio-focus min-w-0 flex-1 rounded-lg border border-white/10 bg-[#0b0c0e] px-2.5 py-1.5 text-xs text-white placeholder-zinc-500"
            />
            <button
              type="button"
              disabled={fetching || !urlInput.trim()}
              onClick={handleLookup}
              aria-label="Fetch post from URL"
              className="studio-focus inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/[0.06] px-2.5 text-xs font-medium text-zinc-200 hover:bg-white/12 disabled:opacity-40"
            >
              {fetching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Link2 className="h-3.5 w-3.5" />}
            </button>
          </div>

          <textarea
            rows={3}
            value={m.text}
            onChange={(e) => onUpdate({ text: e.target.value })}
            aria-label="Post text"
            className="studio-focus w-full rounded-lg border border-white/10 bg-[#0b0c0e] px-2.5 py-2 text-xs leading-relaxed text-white"
          />

          <div className="grid grid-cols-2 gap-2.5">
            <label className="text-[11px] font-medium text-zinc-400">
              Date label
              <input
                type="text"
                value={m.dateLabel}
                onChange={(e) => onUpdate({ dateLabel: e.target.value })}
                className="studio-focus mt-1 w-full rounded-lg border border-white/10 bg-[#0b0c0e] px-2.5 py-1.5 text-xs text-white"
              />
            </label>
            <label className="text-[11px] font-medium text-zinc-400">
              Curve position ({Math.round(m.progress * 100)}%)
              <input
                type="range"
                min={0.04}
                max={0.94}
                step={0.01}
                value={m.progress}
                onChange={(e) => onUpdate({ progress: Number(e.target.value) }, true)}
                className="studio-range mt-2.5 w-full"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="text-[11px] font-medium text-zinc-400">
              Metric type
              <select
                value={m.metricType}
                onChange={(e) => {
                  const type = e.target.value as 'views' | 'followers';
                  onUpdate({
                    metricType: type,
                    metricSuffix: type === 'followers' ? 'followers\nin 2 days' : 'views',
                  });
                }}
                className="studio-focus mt-1 w-full rounded-lg border border-white/10 bg-[#0b0c0e] px-2 py-1.5 text-xs text-white"
              >
                <option value="views">Views</option>
                <option value="followers">Follower Gain</option>
              </select>
            </label>
            <label className="text-[11px] font-medium text-zinc-400">
              Metric value
              <input
                type="number"
                value={m.metricValue}
                onChange={(e) => onUpdate({ metricValue: Math.max(0, Number(e.target.value) || 0) })}
                className="studio-focus mt-1 w-full rounded-lg border border-white/10 bg-[#0b0c0e] px-2.5 py-1.5 font-mono-num text-xs text-white"
              />
            </label>
          </div>

          <div className="grid grid-cols-4 gap-2">
            <label className="text-[11px] font-medium text-zinc-400">
              Likes
              <input
                type="number"
                value={m.likes}
                onChange={(e) => onUpdate({ likes: Math.max(0, Number(e.target.value) || 0) })}
                className="studio-focus mt-1 w-full rounded-lg border border-white/10 bg-[#0b0c0e] px-2 py-1 font-mono-num text-xs text-white"
              />
            </label>
            <label className="text-[11px] font-medium text-zinc-400">
              Reposts
              <input
                type="number"
                value={m.retweets}
                onChange={(e) => onUpdate({ retweets: Math.max(0, Number(e.target.value) || 0) })}
                className="studio-focus mt-1 w-full rounded-lg border border-white/10 bg-[#0b0c0e] px-2 py-1 font-mono-num text-xs text-white"
              />
            </label>
            <label className="text-[11px] font-medium text-zinc-400">
              Replies
              <input
                type="number"
                value={m.replies || 0}
                onChange={(e) => onUpdate({ replies: Math.max(0, Number(e.target.value) || 0) })}
                className="studio-focus mt-1 w-full rounded-lg border border-white/10 bg-[#0b0c0e] px-2 py-1 font-mono-num text-xs text-white"
              />
            </label>
            <label className="text-[11px] font-medium text-zinc-400">
              Badge
              <input
                type="text"
                placeholder="1:08"
                value={m.mediaBadge || ''}
                onChange={(e) => onUpdate({ mediaBadge: e.target.value || undefined })}
                className="studio-focus mt-1 w-full rounded-lg border border-white/10 bg-[#0b0c0e] px-2 py-1 text-xs text-white"
              />
            </label>
          </div>

          <div className="flex items-center gap-2 pt-0.5">
            <select
              value={m.artType}
              onChange={(e) => onUpdate({ artType: e.target.value as MilestoneArtType })}
              aria-label="Fallback card visual"
              className="studio-focus flex-1 rounded-lg border border-white/10 bg-[#0b0c0e] px-2.5 py-1.5 text-xs text-white"
            >
              {ART_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <label className="studio-focus inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.06] px-2.5 py-1.5 text-xs font-medium text-zinc-100 hover:bg-white/12">
              <ImagePlus className="h-3.5 w-3.5" />
              Image
              <input type="file" accept="image/*" className="hidden" onChange={handleUpload} />
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
