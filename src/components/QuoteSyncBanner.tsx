import { AlertTriangle, RefreshCw, X } from 'lucide-react';
import type { HoldingSource } from '../core/types';
import { SourceTag, btnGhost } from './ui';

export interface QuoteFailureItem {
  holdingId: string;
  code: string;
  name: string;
  source: HoldingSource;
  error: string;
}

export interface QuoteSyncProgress {
  completed: number;
  total: number;
  currentName?: string;
  phase?: 'quote' | 'history';
}

function friendlyError(raw: string): string {
  if (/timeout|aborted/i.test(raw)) return '请求超时';
  if (/failed to fetch|fetch failed|enotfound|econnrefused|network/i.test(raw)) {
    return '网络连接失败';
  }
  return raw;
}

export default function QuoteSyncBanner({
  loading,
  progress,
  failures,
  retryingIds,
  onRetryOne,
  onRetryAll,
  onDismissFailures,
}: {
  loading: boolean;
  progress: QuoteSyncProgress | null;
  failures: QuoteFailureItem[];
  retryingIds: Set<string>;
  onRetryOne: (holdingId: string) => void;
  onRetryAll: () => void;
  onDismissFailures: () => void;
}) {
  if (!loading && failures.length === 0) return null;

  if (loading) {
    const total = progress?.total ?? 0;
    const completed = progress?.completed ?? 0;
    const pct = total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0;

    return (
      <section className="rounded-xl border border-slate-200/80 bg-white px-5 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
        <div className="flex items-center gap-3 text-xs">
          <RefreshCw size={14} className="shrink-0 animate-spin text-slate-600" />
          <span className="font-medium text-slate-800">
            {progress?.phase === 'history'
              ? '正在更新市场温度…'
              : '正在同步最新净值…'}
          </span>
          {total > 0 && (
            <span className="tabular-nums text-slate-500">
              {completed} / {total}
            </span>
          )}
          {progress?.currentName && (
            <span className="min-w-0 truncate text-slate-400">
              已完成：{progress.currentName}
            </span>
          )}
          {total > 0 && (
            <div className="ml-auto flex items-center gap-2">
              <div className="h-1.5 w-32 overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-slate-800 transition-all duration-200"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <span className="w-8 text-right tabular-nums text-slate-400">
                {pct}%
              </span>
            </div>
          )}
        </div>
      </section>
    );
  }

  const anyRetrying = retryingIds.size > 0;

  return (
    <section className="rounded-xl border border-amber-200/90 bg-amber-50/50 px-5 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      <div className="flex flex-wrap items-center gap-2">
        <AlertTriangle size={14} className="shrink-0 text-amber-600" />
        <span className="text-xs font-semibold text-amber-900">
          有 {failures.length} 项行情更新失败（已沿用旧净值）
        </span>
        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            className={`${btnGhost} !h-7 !px-2.5`}
            disabled={anyRetrying}
            onClick={onRetryAll}
          >
            <RefreshCw
              size={12}
              className={anyRetrying ? 'animate-spin' : ''}
            />
            {anyRetrying ? '重试中…' : '全部重试'}
          </button>
          <button
            type="button"
            className="rounded-md p-1 text-amber-700/60 transition hover:bg-amber-100/80 hover:text-amber-900"
            title="收起提示"
            onClick={onDismissFailures}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="mt-2.5 divide-y divide-amber-200/50 rounded-lg border border-amber-200/60 bg-white/85">
        {failures.map((item) => {
          const isRetrying = retryingIds.has(item.holdingId);
          return (
            <div
              key={item.holdingId}
              className="flex items-center gap-3 px-3 py-2 text-xs"
            >
              <span className="min-w-0 flex-1 truncate font-medium text-slate-800">
                {item.name}
              </span>
              <span className="shrink-0 tabular-nums text-slate-400">
                {item.code}
              </span>
              <SourceTag source={item.source} />
              <span
                className="max-w-[14rem] shrink-0 truncate text-amber-700"
                title={item.error}
              >
                {friendlyError(item.error)}
              </span>
              <button
                type="button"
                disabled={isRetrying || anyRetrying}
                onClick={() => onRetryOne(item.holdingId)}
                className="inline-flex h-6 shrink-0 items-center gap-1 rounded border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50"
              >
                <RefreshCw
                  size={11}
                  className={isRetrying ? 'animate-spin' : ''}
                />
                {isRetrying ? '重试中' : '重试'}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
