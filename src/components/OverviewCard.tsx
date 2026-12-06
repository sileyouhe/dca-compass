import { Camera, History, TrendingDown, TrendingUp } from 'lucide-react';
import type { PortfolioData } from '../core/types';
import {
  latestSnapshot,
  rebalanceTotalValue,
  totalValue,
} from '../core/rebalance';
import { fmtDateTime, fmtMoney, fmtPct, fmtSignedMoney } from '../core/format';
import { btnGhost } from './ui';

export default function OverviewCard({
  data,
  onSaveSnapshot,
  onOpenSnapshots,
}: {
  data: PortfolioData;
  onSaveSnapshot: () => void;
  onOpenSnapshots: () => void;
}) {
  const total = totalValue(data);
  const rebTotal = rebalanceTotalValue(data);
  const prev = latestSnapshot(data.snapshots);
  const change = prev ? total - prev.totalValue : undefined;

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-end gap-x-10 gap-y-4">
        <div>
          <div className="text-xs text-slate-400">总资产（人民币）</div>
          <div className="mt-1 text-3xl font-bold tabular-nums tracking-tight">
            {fmtMoney(total, 2)}
          </div>
        </div>
        <div className="flex gap-8">
          <div>
            <div className="text-xs text-slate-400">参与再平衡资产</div>
            <div className="mt-1 text-lg font-semibold tabular-nums">
              {fmtMoney(rebTotal, 2)}
            </div>
            <div className="mt-0.5 text-xs text-slate-400">
              占总资产 {total > 0 ? fmtPct(rebTotal / total) : '—'}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-400">较上次快照变动</div>
            {change !== undefined ? (
              <div
                className={`mt-1 flex items-center gap-1 text-lg font-semibold tabular-nums ${
                  change >= 0 ? 'text-rose-600' : 'text-emerald-600'
                }`}
              >
                {change >= 0 ? (
                  <TrendingUp size={18} />
                ) : (
                  <TrendingDown size={18} />
                )}
                {fmtSignedMoney(change)}
              </div>
            ) : (
              <div className="mt-1 text-lg text-slate-300">—</div>
            )}
            <div className="mt-0.5 text-xs text-slate-400">
              {prev ? `上次快照 ${prev.date}` : '保存一次快照后开始统计'}
            </div>
          </div>
        </div>
        <div className="ml-auto flex flex-col items-end gap-2">
          <div className="text-xs text-slate-400">
            行情同步：{fmtDateTime(data.lastQuoteSyncAt)}
          </div>
          <div className="flex gap-2">
            <button className={btnGhost} onClick={onSaveSnapshot}>
              <Camera size={15} />
              保存本月快照
            </button>
            <button className={btnGhost} onClick={onOpenSnapshots}>
              <History size={15} />
              历史快照
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
