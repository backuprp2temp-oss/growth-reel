import { KeyboardEvent, useEffect, useMemo, useState } from 'react';
import { Database, Layers, Palette, User } from 'lucide-react';
import { buildTimelinePlan } from '../../lib/videoEngine';
import { VideoConfig, VideoProjectData } from '../../types';
import { DataTab } from './DataTab';
import { PostsTab } from './PostsTab';
import { ProfileTab } from './ProfileTab';
import { StyleTab } from './StyleTab';

export type InspectorTabId = 'milestones' | 'profile' | 'style' | 'data';

interface EditorDrawerProps {
  data: VideoProjectData;
  config: VideoConfig;
  onChangeData: (next: VideoProjectData) => void;
  onChangeConfig: (patch: Partial<VideoConfig>) => void;
  onFocusMilestone: (timeSec: number) => void;
  selectedMilestoneId?: string | null;
  onSelectMilestone?: (id: string | null) => void;
}

const TABS: Array<{ id: InspectorTabId; label: string; icon: typeof Layers }> = [
  { id: 'milestones', label: 'Posts', icon: Layers },
  { id: 'profile', label: 'Profile', icon: User },
  { id: 'style', label: 'Style', icon: Palette },
  { id: 'data', label: 'Data', icon: Database },
];

export function EditorDrawer({
  data,
  config,
  onChangeData,
  onChangeConfig,
  onFocusMilestone,
  selectedMilestoneId,
  onSelectMilestone,
}: EditorDrawerProps) {
  const [tab, setTab] = useState<InspectorTabId>('milestones');
  const [toast, setToast] = useState<{ text: string; tone: 'info' | 'success' | 'error' } | null>(null);

  const plan = useMemo(() => buildTimelinePlan(data, config), [data, config]);

  useEffect(() => {
    if (selectedMilestoneId) setTab('milestones');
  }, [selectedMilestoneId]);

  useEffect(() => {
    if (!toast || toast.tone === 'error') return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const notify = (text: string, tone: 'info' | 'success' | 'error' = 'info') => {
    setToast({ text, tone });
  };

  const jumpToMilestone = (milestoneId: string) => {
    const seg = plan.segments.find((s) => s.milestoneId === milestoneId);
    if (seg) {
      onFocusMilestone(seg.holdStart + (seg.holdEnd - seg.holdStart) * 0.45);
    }
  };

  const handleTabKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const idx = TABS.findIndex((t) => t.id === tab);
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      setTab(TABS[(idx + 1) % TABS.length].id);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setTab(TABS[(idx - 1 + TABS.length) % TABS.length].id);
    }
  };

  return (
    <aside
      aria-label="Video inspector"
      className="flex w-full shrink-0 flex-col border-t border-white/[0.09] bg-[#111316] lg:h-full lg:w-[372px] lg:border-l lg:border-t-0"
    >
      {/* ARIA Tablist */}
      <div
        role="tablist"
        aria-label="Inspector sections"
        onKeyDown={handleTabKeyDown}
        className="grid grid-cols-4 border-b border-white/[0.08] p-1.5"
      >
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setTab(t.id);
                setToast(null);
              }}
              className={`studio-focus flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                active
                  ? 'bg-white/12 text-white'
                  : 'text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {toast && (
        <div
          role={toast.tone === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          className={`mx-3 mt-3 rounded-lg border px-3 py-2 text-xs ${
            toast.tone === 'error'
              ? 'border-rose-500/30 bg-rose-950/50 text-rose-200'
              : toast.tone === 'success'
              ? 'border-emerald-400/25 bg-emerald-950/45 text-emerald-200'
              : 'border-white/12 bg-white/[0.06] text-zinc-200'
          }`}
        >
          {toast.text}
        </div>
      )}

      <div className="studio-scroll flex-1 overflow-y-auto p-4">
        {tab === 'milestones' && (
          <PostsTab
            data={data}
            onChangeData={onChangeData}
            onJumpToMilestone={jumpToMilestone}
            expandedId={selectedMilestoneId ?? null}
            onExpandChange={(id) => onSelectMilestone?.(id)}
            onNotify={notify}
          />
        )}
        {tab === 'profile' && <ProfileTab data={data} onChangeData={onChangeData} />}
        {tab === 'style' && <StyleTab config={config} onChangeConfig={onChangeConfig} />}
        {tab === 'data' && (
          <DataTab
            data={data}
            config={config}
            onChangeData={onChangeData}
            onChangeConfig={onChangeConfig}
            onNotify={notify}
          />
        )}
      </div>
    </aside>
  );
}
