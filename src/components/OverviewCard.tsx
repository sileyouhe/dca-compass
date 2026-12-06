import { Camera, History } from 'lucide-react';
import type { PortfolioData } from '../core/types';
import { calculatePortfolioPerformance } from '../core/portfolioPerformance';
import {
  bucketValueMap,
  latestSnapshot,
  rebalanceTotalValue,
  subCategoryInRebalance,
  subCategoryValueMap,
  totalValue,
} from '../core/rebalance';
import { fmtMoney, fmtPct, fmtSignedMoney, fmtSignedPct } from '../core/format';
import { usePrivacy } from '../core/privacy';
import { btnGhost, btnSubtle } from './ui';

const SEGMENT_COLORS = [
  'bg-slate-800',
  'bg-sky-500',
  'bg-indigo-500',
  'bg-teal-500',
  'bg-amber-500',
  'bg-rose-400',
  'bg-violet-400',
  'bg-emerald-500',
];

const BUCKET_COLORS = [
  'bg-slate-400',
  'bg-sky-500',
  'bg-slate-800',
  'bg-indigo-500',
  'bg-teal-500',
];

interface SegItem {
  id: string;
  name: string;
  value: number;
  ratio: number;
  color: string;
}

function SegmentBar({ segments }: { segments: SegItem[] }) {
  const { hidden } = usePrivacy();
  if (segments.length === 0) return null;
  return (
    <div className="mt-2.5">
      <div className="flex h-2 w-full gap-[2px] overflow-hidden rounded-full bg-slate-100">
        {segments.map((seg) => (
          <div
            key={seg.id}
            className={`h-full transition-all ${seg.color}`}
            style={{ width: `${Math.max(0.5, seg.ratio * 100)}%` }}
            title={
              hidden
                ? `${seg.name} ${fmtPct(seg.ratio)}`
                : `${seg.name} ${fmtPct(seg.ratio)} (${fmtMoney(seg.value)})`
            }
          />
        ))}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
        {segments.map((seg) => (
          <span
            key={seg.id}
            className="inline-flex items-center gap-1.5"
            title={hidden ? seg.name : `${seg.name} ${fmtMoney(seg.value, 2)}`}
          >
            <span className={`h-2 w-2 rounded-full ${seg.color}`} />
            <span>{seg.name}</span>
            <span className="tabular-nums text-slate-700">
              {fmtPct(seg.ratio)}
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}

export default function OverviewCard({
  data,
  onSaveSnapshot,
  onOpenSnapshots,
}: {
  data: PortfolioData;
  onSaveSnapshot: () => void;
  onOpenSnapshots: () => void;
}) {
  const { maskMoney, maskSignedMoney } = usePrivacy();
  const total = totalValue(data);
  const rebTotal = rebalanceTotalValue(data);
  const prev = latestSnapshot(data.snapshots);
  const change = prev ? total - prev.totalValue : undefined;
  const perf = calculatePortfolioPerformance(data.snapshots);
  const showPerfChip =
    perf.points.length >= 2 ||
    (perf.points.length === 1 &&
      perf.points[0].snapshot.initialPrincipal !== undefined);

  const scValues = subCategoryValueMap(data);
  const bValues = bucketValueMap(data);
  const bucketOrder = new Map(data.buckets.map((b) => [b.id, b.order]));

  const bucketSegments: SegItem[] =
    total > 0
      ? [...data.buckets]
          .sort((a, b) => a.order - b.order)
          .map((b, idx) => {
            const val = bValues.get(b.id) ?? 0;
            return {
              id: b.id,
              name: b.name,
              value: val,
              ratio: val / total,
              color: BUCKET_COLORS[idx % BUCKET_COLORS.length],
            };
          })
          .filter((seg) => seg.value > 0)
      : [];

  const rebalanceSegments: SegItem[] =
    rebTotal > 0
      ? [...data.subCategories]
          .filter((sc) => subCategoryInRebalance(data, sc))
          .sort(
            (a, b) =>
              (bucketOrder.get(a.bucketId) ?? 0) -
                (bucketOrder.get(b.bucketId) ?? 0) || a.order - b.order,
          )
          .map((sc, idx) => {
            const val = scValues.get(sc.id) ?? 0;
            return {
              id: sc.id,
              name: sc.name,
              value: val,
              ratio: val / rebTotal,
              color: SEGMENT_COLORS[idx % SEGMENT_COLORS.length],
            };
          })
          .filter((seg) => seg.value > 0)
      : [];

  return (
    <section className="divide-y divide-slate-100 rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      {/* 上段：总资产 + 一级分类占比 */}
      <div className="px-6 py-3.5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="text-xs font-medium text-slate-500">总资产</span>
            <span className="text-2xl font-semibold leading-tight tracking-tight tabular-nums text-slate-950">
              {maskMoney(fmtMoney(total, 2))}
            </span>
            {change !== undefined ? (
              <span
                className={`text-xs font-medium tabular-nums ${
                  change >= 0 ? 'text-rose-600' : 'text-emerald-600'
                }`}
              >
                {maskSignedMoney(change, fmtSignedMoney(change))}
                {prev && (
                  <span className="ml-1 font-normal text-slate-400">
                    较 {prev.date}
                  </span>
                )}
              </span>
            ) : (
              <span className="text-[11px] text-slate-300">暂无快照</span>
            )}
          </div>

          <div className="ml-auto flex items-center gap-1.5">
            <button
              className={`${btnGhost} !h-7 !px-2.5`}
              onClick={onSaveSnapshot}
            >
              <Camera size={13} />
              保存快照
            </button>
            <button
              className={`${btnSubtle} !h-7 !px-2`}
              onClick={onOpenSnapshots}
            >
              <History size={13} />
              收益与快照
            </button>
          </div>
        </div>

        <SegmentBar segments={bucketSegments} />
      </div>

      {/* 下段：参与再平衡资产 + 再平衡大类构成 */}
      <div className="px-6 py-3.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="text-xs font-medium text-slate-500">
              参与再平衡资产
            </span>
            <span className="text-lg font-semibold leading-tight tracking-tight tabular-nums text-slate-900">
              {maskMoney(fmtMoney(rebTotal, 2))}
            </span>
            <span className="text-xs tabular-nums text-slate-400">
              占总资产 {total > 0 ? fmtPct(rebTotal / total) : '—'}
            </span>
          </div>

          {showPerfChip && (
            <button
              type="button"
              onClick={onOpenSnapshots}
              title="点击查看本金 vs 市值曲线、个人净值与年化收益率"
              className="ml-auto inline-flex flex-wrap items-center gap-1.5 rounded-lg border border-slate-200/80 bg-slate-50/70 px-2.5 py-1 text-xs text-slate-600 transition hover:border-slate-300 hover:bg-slate-100/80"
            >
              <span className="text-slate-400">累计收益</span>
              <span
                className={`font-medium tabular-nums ${
                  perf.cumProfit >= 0 ? 'text-rose-600' : 'text-emerald-600'
                }`}
              >
                {maskSignedMoney(perf.cumProfit, fmtSignedMoney(perf.cumProfit))}
                {perf.cumReturnPct !== undefined && (
                  <span className="ml-0.5 font-normal">
                    ({fmtSignedPct(perf.cumReturnPct, 1)})
                  </span>
                )}
              </span>
              {perf.points.length >= 2 && (
                <span className="tabular-nums text-slate-500">
                  · 净值 {perf.nav.toFixed(3)}
                </span>
              )}
              {perf.xirrPct !== undefined && (
                <span className="tabular-nums text-slate-500">
                  · 年化 {fmtSignedPct(perf.xirrPct, 1)}
                </span>
              )}
            </button>
          )}
        </div>

        <SegmentBar segments={rebalanceSegments} />
      </div>
    </section>
  );
}
