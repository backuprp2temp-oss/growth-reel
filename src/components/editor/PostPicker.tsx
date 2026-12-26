import { useMemo, useState } from 'react';
import { Check, Search } from 'lucide-react';
import { formatCompact } from '../../lib/format';
import { RealXPost } from '../../types';

interface PostPickerProps {
  username: string;
  availablePosts: RealXPost[];
  existingMilestoneIds: Set<string>;
  onAddPost: (post: RealXPost) => void;
}

export function PostPicker({
  username,
  availablePosts,
  existingMilestoneIds,
  onAddPost,
}: PostPickerProps) {
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<'views' | 'likes' | 'date'>('views');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? availablePosts.filter(
          (p) =>
            p.text.toLowerCase().includes(q) || p.dateLabel.toLowerCase().includes(q)
        )
      : availablePosts;

    return [...list].sort((a, b) => {
      if (sortBy === 'likes') return b.likes - a.likes;
      if (sortBy === 'date') return b.timestamp - a.timestamp;
      return b.views - a.views;
    });
  }, [availablePosts, query, sortBy]);

  return (
    <div className="space-y-2 rounded-xl border border-white/12 bg-[#0b0c0e] p-2.5">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <span className="text-[11px] font-semibold text-zinc-300">
          Fetched posts from @{username}
        </span>
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as 'views' | 'likes' | 'date')}
          aria-label="Sort fetched posts"
          className="studio-focus rounded-md border border-white/10 bg-[#14171b] px-2 py-0.5 text-[11px] text-zinc-200"
        >
          <option value="views">Views</option>
          <option value="likes">Likes</option>
          <option value="date">Newest</option>
        </select>
      </div>

      <div className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#14171b] px-2.5 py-1.5">
        <Search className="h-3.5 w-3.5 text-zinc-400" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter posts by text or date…"
          className="studio-focus w-full bg-transparent text-xs text-white placeholder-zinc-500"
        />
      </div>

      <div className="studio-scroll max-h-56 space-y-1.5 overflow-y-auto pr-0.5">
        {filtered.length === 0 ? (
          <div className="py-4 text-center text-xs text-zinc-400">No matching posts.</div>
        ) : (
          filtered.map((p) => {
            const added = existingMilestoneIds.has(`x-${p.id}`);
            return (
              <button
                key={p.id}
                type="button"
                disabled={added}
                onClick={() => onAddPost(p)}
                className="studio-focus flex w-full items-start gap-2 rounded-lg border border-white/[0.07] bg-[#14171b] p-2 text-left transition hover:border-white/25 disabled:opacity-55"
              >
                {p.imageUrl && (
                  <img
                    src={p.imageUrl}
                    alt=""
                    className="h-10 w-10 shrink-0 rounded object-cover"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-medium text-zinc-100">
                    {p.text || 'Media post'}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5 font-mono-num text-[11px] text-zinc-400">
                    <span>{p.dateLabel}</span>
                    <span>·</span>
                    <span>{formatCompact(p.views)} views</span>
                    <span>·</span>
                    <span>{formatCompact(p.likes)} likes</span>
                  </div>
                </div>
                {added && (
                  <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-white/12 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-200">
                    <Check className="h-2.5 w-2.5" /> Added
                  </span>
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
