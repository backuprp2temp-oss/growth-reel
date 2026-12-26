import { ChangeEvent } from 'react';
import { ImagePlus, RefreshCw } from 'lucide-react';
import { cleanHandle } from '../../lib/handle';
import { buildGrowthSeries } from '../../lib/generator';
import { compressImageFile } from '../../lib/imageUtils';
import { VideoProjectData } from '../../types';

interface ProfileTabProps {
  data: VideoProjectData;
  onChangeData: (next: VideoProjectData) => void;
}

export function ProfileTab({ data, onChangeData }: ProfileTabProps) {
  const updateField = <K extends keyof VideoProjectData>(key: K, value: VideoProjectData[K]) => {
    onChangeData({ ...data, [key]: value });
  };

  const handleAvatarUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const url = await compressImageFile(file, 512, 0.9);
      updateField('avatarUrl', url);
    } catch {}
    e.target.value = '';
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-white/10 bg-[#0b0c0e] p-3 text-xs leading-relaxed text-zinc-300">
        {data.sourceNote}
      </div>

      <div className="flex items-center gap-3">
        <img
          src={data.avatarUrl}
          alt={data.username}
          className="h-12 w-12 rounded-full border border-white/15 object-cover"
        />
        <label className="studio-focus inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/12 bg-[#181b20] px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-white/10">
          <ImagePlus className="h-3.5 w-3.5" />
          Change Avatar
          <input type="file" accept="image/*" className="hidden" onChange={handleAvatarUpload} />
        </label>
      </div>

      <label className="block text-xs font-medium text-zinc-400">
        Display name
        <input
          type="text"
          value={data.displayName}
          onChange={(e) => updateField('displayName', e.target.value)}
          className="studio-focus mt-1 w-full rounded-lg border border-white/10 bg-[#0b0c0e] px-3 py-2 text-sm text-white"
        />
      </label>

      <div className="grid grid-cols-2 gap-3">
        <label className="block text-xs font-medium text-zinc-400">
          @Username
          <input
            type="text"
            value={data.username}
            onChange={(e) => updateField('username', cleanHandle(e.target.value) || data.username)}
            className="studio-focus mt-1 w-full rounded-lg border border-white/10 bg-[#0b0c0e] px-3 py-2 text-sm text-white"
          />
        </label>
        <label className="block text-xs font-medium text-zinc-400">
          HUD label
          <input
            type="text"
            value={data.subtitleLabel}
            onChange={(e) => updateField('subtitleLabel', e.target.value)}
            className="studio-focus mt-1 w-full rounded-lg border border-white/10 bg-[#0b0c0e] px-3 py-2 text-sm text-white"
          />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label className="block text-xs font-medium text-zinc-400">
          Starting followers
          <input
            type="number"
            value={data.startFollowers}
            onChange={(e) => updateField('startFollowers', Math.max(0, Number(e.target.value) || 0))}
            className="studio-focus mt-1 w-full rounded-lg border border-white/10 bg-[#0b0c0e] px-3 py-2 font-mono-num text-sm text-white"
          />
        </label>
        <label className="block text-xs font-medium text-zinc-400">
          Ending followers
          <input
            type="number"
            value={data.endFollowers}
            onChange={(e) => updateField('endFollowers', Math.max(1, Number(e.target.value) || 1))}
            className="studio-focus mt-1 w-full rounded-lg border border-white/10 bg-[#0b0c0e] px-3 py-2 font-mono-num text-sm text-white"
          />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label className="block text-xs font-medium text-zinc-400">
          Total views ({data.dateRangeLabel || data.yearLabel})
          <input
            type="number"
            value={data.totalViews}
            onChange={(e) => updateField('totalViews', Math.max(0, Number(e.target.value) || 0))}
            className="studio-focus mt-1 w-full rounded-lg border border-white/10 bg-[#0b0c0e] px-3 py-2 font-mono-num text-sm text-white"
          />
        </label>
        <label className="block text-xs font-medium text-zinc-400">
          Year tag
          <input
            type="text"
            value={data.yearLabel}
            onChange={(e) => updateField('yearLabel', e.target.value)}
            className="studio-focus mt-1 w-full rounded-lg border border-white/10 bg-[#0b0c0e] px-3 py-2 text-sm text-white"
          />
        </label>
      </div>

      <label className="block text-xs font-medium text-zinc-400">
        Finale stat caption
        <input
          type="text"
          value={data.totalViewsLabel}
          onChange={(e) => updateField('totalViewsLabel', e.target.value)}
          className="studio-focus mt-1 w-full rounded-lg border border-white/10 bg-[#0b0c0e] px-3 py-2 text-xs text-white"
        />
      </label>

      <label className="flex cursor-pointer items-center justify-between rounded-xl border border-white/[0.08] bg-[#14171b] px-3 py-2.5 text-xs font-medium text-zinc-200">
        Verified badge
        <input
          type="checkbox"
          checked={data.verified}
          onChange={(e) => updateField('verified', e.target.checked)}
          className="h-4 w-4 accent-white"
        />
      </label>

      <button
        type="button"
        onClick={() =>
          onChangeData({
            ...data,
            series: buildGrowthSeries(data.milestones, `${data.username}-${Date.now()}`),
          })
        }
        className="studio-focus flex w-full items-center justify-center gap-2 rounded-xl border border-white/12 bg-[#181b20] py-2.5 text-xs font-semibold text-zinc-200 transition hover:bg-white/10"
      >
        <RefreshCw className="h-3.5 w-3.5" />
        Shuffle Curve Trajectory
      </button>
    </div>
  );
}
