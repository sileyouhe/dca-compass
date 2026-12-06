import {
  BookOpen,
  Compass,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FolderCog,
  PenLine,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import { fmtDateTime } from '../core/format';
import { usePrivacy } from '../core/privacy';
import { btnGhost, btnPrimary, btnSubtle } from './ui';

export default function TopBar({
  lastQuoteSyncAt,
  onImport,
  importLoading,
  onQuotes,
  quoteLoading,
  quoteProgress,
  onRecord,
  onCategories,
  onData,
  onGuide,
}: {
  lastQuoteSyncAt?: string;
  onImport: () => void;
  importLoading: boolean;
  onQuotes: () => void;
  quoteLoading: boolean;
  quoteProgress?: { completed: number; total: number } | null;
  onRecord: () => void;
  onCategories: () => void;
  onData: () => void;
  onGuide: () => void;
}) {
  const { hidden, toggle } = usePrivacy();

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-[1120px] items-center gap-3 px-5 py-2.5">
        <div className="flex items-center gap-2">
          <Compass size={17} className="shrink-0 text-slate-900" />
          <span className="text-[15px] font-semibold tracking-tight text-slate-900">
            DCA Compass
          </span>
          <span className="hidden text-xs text-slate-400 sm:inline">
            {lastQuoteSyncAt ? `同步于 ${fmtDateTime(lastQuoteSyncAt)}` : '未同步行情'}
          </span>
        </div>

        <div className="ml-auto flex items-center gap-1.5">
          <button
            className={btnPrimary}
            onClick={onImport}
            disabled={importLoading}
          >
            <FileSpreadsheet size={14} />
            {importLoading ? '导入中…' : '导入 E 账户'}
          </button>
          <button className={btnGhost} onClick={onQuotes} disabled={quoteLoading}>
            <RefreshCw size={14} className={quoteLoading ? 'animate-spin' : ''} />
            {quoteLoading
              ? quoteProgress && quoteProgress.total > 0
                ? `更新中 ${quoteProgress.completed}/${quoteProgress.total}`
                : '更新中…'
              : '更新行情'}
          </button>

          <span className="mx-1 h-4 w-px bg-slate-200" />

          <button className={btnSubtle} onClick={onRecord}>
            <PenLine size={14} />
            记一笔
          </button>
          <button className={btnSubtle} onClick={onCategories}>
            <SlidersHorizontal size={14} />
            分类与目标
          </button>
          <button
            className={btnSubtle}
            onClick={onData}
            title="数据存储路径与 JSON 备份"
          >
            <FolderCog size={14} />
            数据与备份
          </button>
          <button
            className={btnSubtle}
            onClick={onGuide}
            title="快速上手与操作说明"
          >
            <BookOpen size={14} />
            使用指南
          </button>
          <button
            type="button"
            aria-pressed={hidden}
            onClick={toggle}
            className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium transition ${
              hidden
                ? 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200/80 hover:bg-amber-100/80'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
            title={
              hidden
                ? '隐私模式已开启，点击恢复显示真实金额'
                : '开启隐私模式（隐藏金额与份额，方便截图/录屏）'
            }
          >
            {hidden ? <EyeOff size={14} /> : <Eye size={14} />}
            隐私模式
          </button>
        </div>
      </div>
    </header>
  );
}
