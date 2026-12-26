import { ChangeEvent, useRef, useState } from 'react';
import {
  Download,
  FileArchive,
  FileJson,
  FileSpreadsheet,
  Loader2,
  Trash2,
} from 'lucide-react';
import { buildProjectFromImport, ImportedRawBundle, readImportFiles } from '../../lib/importer';
import {
  clearDraftFromDb,
  exportProjectJsonFile,
  parseProjectJsonFile,
} from '../../lib/persistence';
import { VideoConfig, VideoProjectData } from '../../types';

interface DataTabProps {
  data: VideoProjectData;
  config: VideoConfig;
  onChangeData: (next: VideoProjectData) => void;
  onChangeConfig: (patch: Partial<VideoConfig>) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export function DataTab({
  data,
  config,
  onChangeData,
  onChangeConfig,
  onNotify,
}: DataTabProps) {
  const [busy, setBusy] = useState(false);
  const lastBundleRef = useRef<ImportedRawBundle | null>(null);
  const [availableYears, setAvailableYears] = useState<number[]>(data.archiveYears || []);
  const [selectedYear, setSelectedYear] = useState<number>(Number(data.yearLabel) || 0);

  const processBundle = async (bundle: ImportedRawBundle, year?: number) => {
    setBusy(true);
    try {
      const result = await buildProjectFromImport({
        bundle,
        fallbackUsername: data.username,
        existingProject: data,
        targetYear: year,
        onProgress: (p) => onNotify(p.message, 'info'),
      });
      if ('error' in result) {
        onNotify(result.error, 'error');
        return;
      }
      if (result.project.archiveYears?.length) {
        setAvailableYears(result.project.archiveYears);
        setSelectedYear(Number(result.project.yearLabel) || 0);
      }
      onChangeData(result.project);
      onNotify(result.summary, 'success');
    } catch {
      onNotify('Could not read the selected file.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const bundle = await readImportFiles(files);
    if (bundle.tweetTexts.length > 0) lastBundleRef.current = bundle;
    await processBundle(bundle);
    e.target.value = '';
  };

  const handleYearSwitch = async (nextYear: number) => {
    setSelectedYear(nextYear);
    if (!lastBundleRef.current) return;
    await processBundle(lastBundleRef.current, nextYear);
  };

  const handleProjectImport = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const draft = await parseProjectJsonFile(file);
    if (!draft) {
      onNotify('Invalid .growthreel.json project file.', 'error');
    } else {
      onChangeData(draft.project);
      onChangeConfig(draft.config);
      onNotify(`Loaded project for @${draft.project.username}.`, 'success');
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-4">
      <p className="text-xs leading-relaxed text-zinc-400">
        Import your <strong className="text-zinc-200">X Data Archive</strong> (
        <code className="text-zinc-200">tweets.js</code>) for full-year coverage across every post.
        Files stay local in your browser — only the top 8 winning post IDs are enriched with live views.
      </p>

      <label className="studio-focus flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-white/25 bg-[#14171b] p-5 text-center transition hover:border-white/45 hover:bg-white/[0.06]">
        {busy ? (
          <Loader2 className="mb-2 h-6 w-6 animate-spin text-zinc-200" />
        ) : (
          <FileArchive className="mb-2 h-6 w-6 text-zinc-200" />
        )}
        <span className="text-sm font-semibold text-white">
          {busy ? 'Processing files…' : 'Import X Archive (tweets.js)'}
        </span>
        <span className="mt-1 text-[11px] text-zinc-400">
          Select tweets.js, tweets-part*.js, account.js, or follower.js
        </span>
        <input
          type="file"
          multiple
          accept=".js,.json"
          className="hidden"
          disabled={busy}
          onChange={handleFiles}
        />
      </label>

      {availableYears.length > 1 && lastBundleRef.current && (
        <label className="block text-xs font-medium text-zinc-400">
          Archive year
          <select
            value={selectedYear}
            disabled={busy}
            onChange={(e) => handleYearSwitch(Number(e.target.value))}
            className="studio-focus mt-1 w-full rounded-lg border border-white/10 bg-[#0b0c0e] px-3 py-2 text-xs font-semibold text-white"
          >
            {availableYears.map((yr) => (
              <option key={yr} value={yr}>
                {yr}
              </option>
            ))}
            <option value={0}>All-time top posts</option>
          </select>
        </label>
      )}

      <label className="studio-focus flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-white/15 bg-[#0b0c0e] p-5 text-center transition hover:border-white/30 hover:bg-white/[0.04]">
        <FileSpreadsheet className="mb-2 h-6 w-6 text-zinc-300" />
        <span className="text-sm font-semibold text-white">Upload X Analytics CSV</span>
        <span className="mt-1 text-[11px] text-zinc-400">
          Exact daily follower curve &amp; total impressions
        </span>
        <input type="file" accept=".csv,text/csv" className="hidden" disabled={busy} onChange={handleFiles} />
      </label>

      {/* Project save / load */}
      <div className="space-y-2 border-t border-white/[0.08] pt-4">
        <div className="text-xs font-semibold text-zinc-400">Project backup</div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              exportProjectJsonFile(data, config);
              onNotify('Saved project JSON.', 'success');
            }}
            className="studio-focus inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/12 bg-[#181b20] py-2 text-xs font-medium text-zinc-200 hover:bg-white/10"
          >
            <Download className="h-3.5 w-3.5" />
            Save JSON
          </button>
          <label className="studio-focus inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-white/12 bg-[#181b20] py-2 text-xs font-medium text-zinc-200 hover:bg-white/10">
            <FileJson className="h-3.5 w-3.5" />
            Load JSON
            <input type="file" accept=".json,application/json" className="hidden" onChange={handleProjectImport} />
          </label>
        </div>
        <button
          type="button"
          onClick={async () => {
            await clearDraftFromDb();
            onNotify('Cleared local autosaved draft.', 'info');
          }}
          className="studio-focus inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] py-2 text-xs text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Clear autosaved draft
        </button>
      </div>

      <div className="rounded-xl border border-white/[0.08] bg-[#0b0c0e] p-3 text-[11px] leading-relaxed text-zinc-400">
        <div className="mb-1 font-semibold text-zinc-200">How to download your X Archive:</div>
        <ol className="list-decimal space-y-0.5 pl-4">
          <li>Open X: <strong>Settings → Your account → Download an archive of your data</strong></li>
          <li>Unzip it and open the <code className="text-zinc-200">data/</code> folder</li>
          <li>Upload <code className="text-zinc-200">tweets.js</code> (plus optional <code className="text-zinc-200">account.js</code> / <code className="text-zinc-200">follower.js</code>)</li>
        </ol>
      </div>
    </div>
  );
}
