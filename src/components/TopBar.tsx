import {
  FileSpreadsheet,
  FolderCog,
  PenLine,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import { btnGhost, btnPrimary } from './ui';

export default function TopBar({
  onImport,
  importLoading,
  onQuotes,
  quoteLoading,
  onRecord,
  onCategories,
  onData,
}: {
  onImport: () => void;
  importLoading: boolean;
  onQuotes: () => void;
  quoteLoading: boolean;
  onRecord: () => void;
  onCategories: () => void;
  onData: () => void;
}) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/85 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-5 py-3">
        <div className="flex items-center gap-2">
          <span className="text-lg font-bold tracking-tight text-slate-900">
            Lazy Investment
          </span>
          <span className="hidden text-xs text-slate-400 sm:inline">
            每月 3 分钟，管好你的钱
          </span>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <button
            className={btnPrimary}
            onClick={onImport}
            disabled={importLoading}
          >
            <FileSpreadsheet size={15} />
            {importLoading ? '导入中…' : '导入 E 账户'}
          </button>
          <button className={btnGhost} onClick={onQuotes} disabled={quoteLoading}>
            <RefreshCw size={15} className={quoteLoading ? 'animate-spin' : ''} />
            {quoteLoading ? '更新中…' : '更新行情'}
          </button>
          <button className={btnGhost} onClick={onRecord}>
            <PenLine size={15} />
            记一笔 / 改持仓
          </button>
          <button className={btnGhost} onClick={onCategories}>
            <SlidersHorizontal size={15} />
            分类与目标
          </button>
          <button
            className={`${btnGhost} !px-2.5`}
            onClick={onData}
            title="数据存储路径 / 备份"
          >
            <FolderCog size={15} />
          </button>
        </div>
      </div>
    </header>
  );
}
