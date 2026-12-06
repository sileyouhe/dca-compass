import { useMemo, useState } from 'react';
import { Camera, Check, PenLine, Trash2, X } from 'lucide-react';
import type { PortfolioData } from '../../core/types';
import {
  calculatePortfolioPerformance,
  type SnapshotPerfPoint,
} from '../../core/portfolioPerformance';
import { fmtMoney, fmtSignedMoney, fmtSignedPct } from '../../core/format';
import { usePrivacy } from '../../core/privacy';
import { Modal, btnGhost, btnPrimary, inputBaseCls } from '../ui';

type ChartMode = 'value' | 'nav';

function formatCompactMoney(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 10_000) return `${(v / 10_000).toFixed(abs >= 100_000 ? 1 : 2)}万`;
  return String(Math.round(v));
}

function PerformanceChart({
  points,
  mode,
}: {
  points: SnapshotPerfPoint[];
  mode: ChartMode;
}) {
  const { hidden, maskMoney, maskSignedMoney } = usePrivacy();
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const W = 640;
  const H = 196;
  const PAD_L = 56;
  const PAD_R = 16;
  const PAD_T = 16;
  const PAD_B = 26;
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;

  const activeIdx =
    hoverIdx !== null && hoverIdx >= 0 && hoverIdx < points.length
      ? hoverIdx
      : points.length - 1;
  const activePt = points[activeIdx];

  const { minY, maxY, coords, baselineY } = useMemo(() => {
    const rawVals =
      mode === 'value'
        ? points.flatMap((p) => [p.value, p.principal])
        : [1, ...points.map((p) => p.nav)];
    let min = Math.min(...rawVals);
    let max = Math.max(...rawVals);
    if (Math.abs(max - min) < 1e-6) {
      const pad = mode === 'value' ? Math.max(1000, max * 0.08) : 0.05;
      min -= pad;
      max += pad;
    } else {
      const pad = (max - min) * 0.08;
      min = mode === 'value' ? Math.max(0, min - pad) : min - pad;
      max += pad;
    }
    const span = max - min || 1;
    const toX = (i: number) =>
      points.length === 1
        ? PAD_L + plotW / 2
        : PAD_L + (i / (points.length - 1)) * plotW;
    const toY = (v: number) => PAD_T + plotH - ((v - min) / span) * plotH;

    return {
      minY: min,
      maxY: max,
      coords: points.map((p, i) => ({
        x: toX(i),
        yVal: toY(mode === 'value' ? p.value : p.nav),
        yPrincipal: toY(p.principal),
      })),
      baselineY: toY(1),
    };
  }, [points, mode, plotW, plotH]);

  const valLine = coords
    .map((c) => `${c.x.toFixed(1)},${c.yVal.toFixed(1)}`)
    .join(' ');
  const principalLine = coords
    .map((c) => `${c.x.toFixed(1)},${c.yPrincipal.toFixed(1)}`)
    .join(' ');
  const areaPath =
    coords.length > 0
      ? `M ${coords[0].x.toFixed(1)},${(PAD_T + plotH).toFixed(1)} ` +
        coords.map((c) => `L ${c.x.toFixed(1)},${c.yVal.toFixed(1)}`).join(' ') +
        ` L ${coords[coords.length - 1].x.toFixed(1)},${(PAD_T + plotH).toFixed(1)} Z`
      : '';

  const midY = (minY + maxY) / 2;
  const activeCoord = coords[activeIdx];
  const labelIndices =
    points.length <= 2
      ? points.map((_, i) => i)
      : [0, Math.floor((points.length - 1) / 2), points.length - 1];

  return (
    <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5">
      {/* 选中/最新节点详情栏 */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="font-medium tabular-nums text-slate-700">
            {activePt.snapshot.date}
          </span>
          {mode === 'value' ? (
            <>
              <span className="text-slate-500">
                投资池{' '}
                <strong className="font-semibold tabular-nums text-sky-700">
                  {maskMoney(fmtMoney(activePt.value, 0))}
                </strong>
              </span>
              <span className="text-slate-500">
                累计本金{' '}
                <strong className="font-medium tabular-nums text-slate-700">
                  {maskMoney(fmtMoney(activePt.principal, 0))}
                </strong>
              </span>
              <span className="text-slate-500">
                累计净收益{' '}
                <strong
                  className={`font-semibold tabular-nums ${
                    activePt.cumProfit >= 0 ? 'text-rose-600' : 'text-emerald-600'
                  }`}
                >
                  {maskSignedMoney(
                    activePt.cumProfit,
                    fmtSignedMoney(activePt.cumProfit),
                  )}
                  {activePt.cumReturnPct !== undefined && (
                    <span className="ml-1 font-medium">
                      ({fmtSignedPct(activePt.cumReturnPct, 1)})
                    </span>
                  )}
                </strong>
              </span>
            </>
          ) : (
            <>
              <span className="text-slate-500">
                个人净值{' '}
                <strong className="font-semibold tabular-nums text-slate-900">
                  {activePt.nav.toFixed(4)}
                </strong>
              </span>
              <span className="text-slate-500">
                净值累计{' '}
                <strong
                  className={`font-semibold tabular-nums ${
                    activePt.nav >= 1 ? 'text-rose-600' : 'text-emerald-600'
                  }`}
                >
                  {fmtSignedPct((activePt.nav - 1) * 100, 1)}
                </strong>
              </span>
              {activePt.periodReturn !== undefined && (
                <span className="text-slate-500">
                  当期{' '}
                  <strong
                    className={`font-medium tabular-nums ${
                      activePt.periodReturn >= 0
                        ? 'text-rose-600'
                        : 'text-emerald-600'
                    }`}
                  >
                    {fmtSignedPct(activePt.periodReturn * 100, 1)}
                  </strong>
                </span>
              )}
            </>
          )}
        </div>

        <div className="flex items-center gap-3 text-[11px] text-slate-400">
          {mode === 'value' ? (
            <>
              <span className="inline-flex items-center gap-1">
                <span className="h-0.5 w-3 bg-sky-500" />
                投资池市值
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-0.5 w-3 border-t-2 border-dashed border-slate-400" />
                累计投入本金
              </span>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1">
                <span className="h-0.5 w-3 bg-sky-600" />
                个人单位净值
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-0.5 w-3 border-t border-dashed border-slate-400" />
                1.0000 基准
              </span>
            </>
          )}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full select-none overflow-visible"
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id="dcaValGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0ea5e9" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* 水平参考线与 Y 轴刻度 */}
        {[
          { y: PAD_T, v: maxY },
          { y: PAD_T + plotH / 2, v: midY },
          { y: PAD_T + plotH, v: minY },
        ].map((tick, idx) => (
          <g key={idx}>
            <line
              x1={PAD_L}
              y1={tick.y}
              x2={W - PAD_R}
              y2={tick.y}
              stroke="#e2e8f0"
              strokeWidth="1"
            />
            <text
              x={PAD_L - 8}
              y={tick.y + 3.5}
              textAnchor="end"
              className="fill-slate-400 text-[10px] tabular-nums"
            >
              {mode === 'value'
                ? hidden
                  ? '****'
                  : formatCompactMoney(tick.v)
                : tick.v.toFixed(3)}
            </text>
          </g>
        ))}

        {/* 净值 1.0000 基准线 */}
        {mode === 'nav' && (
          <line
            x1={PAD_L}
            y1={baselineY}
            x2={W - PAD_R}
            y2={baselineY}
            stroke="#94a3b8"
            strokeWidth="1"
            strokeDasharray="4 4"
          />
        )}

        {/* 市值填充面积 */}
        {mode === 'value' && areaPath && (
          <path d={areaPath} fill="url(#dcaValGrad)" />
        )}

        {/* 本金虚线 */}
        {mode === 'value' && (
          <polyline
            points={principalLine}
            fill="none"
            stroke="#94a3b8"
            strokeWidth="1.8"
            strokeDasharray="4 4"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}

        {/* 主折线 */}
        <polyline
          points={valLine}
          fill="none"
          stroke={mode === 'value' ? '#0ea5e9' : '#0284c7'}
          strokeWidth="2.2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />

        {/* 悬停垂线 */}
        {hoverIdx !== null && activeCoord && (
          <line
            x1={activeCoord.x}
            y1={PAD_T}
            x2={activeCoord.x}
            y2={PAD_T + plotH}
            stroke="#cbd5e1"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
        )}

        {/* 节点圆点 */}
        {coords.map((c, i) => {
          const isActive = i === activeIdx;
          return (
            <g key={i}>
              {mode === 'value' && isActive && (
                <circle
                  cx={c.x}
                  cy={c.yPrincipal}
                  r="3.2"
                  fill="#ffffff"
                  stroke="#64748b"
                  strokeWidth="1.8"
                />
              )}
              <circle
                cx={c.x}
                cy={c.yVal}
                r={isActive ? 4.2 : 2.8}
                fill={isActive ? '#ffffff' : '#0ea5e9'}
                stroke="#0284c7"
                strokeWidth={isActive ? 2.2 : 0}
              />
            </g>
          );
        })}

        {/* X 轴日期标签 */}
        {labelIndices.map((idx, k) => {
          const anchor =
            k === 0 ? 'start' : k === labelIndices.length - 1 ? 'end' : 'middle';
          return (
            <text
              key={idx}
              x={coords[idx].x}
              y={H - 6}
              textAnchor={anchor}
              className="fill-slate-400 text-[10px] tabular-nums"
            >
              {points[idx].snapshot.date}
            </text>
          );
        })}

        {/* 隐形悬停命中区 */}
        {coords.map((c, i) => {
          const prevX = i === 0 ? PAD_L : (coords[i - 1].x + c.x) / 2;
          const nextX =
            i === coords.length - 1 ? W - PAD_R : (c.x + coords[i + 1].x) / 2;
          return (
            <rect
              key={i}
              x={prevX}
              y={PAD_T}
              width={Math.max(8, nextX - prevX)}
              height={plotH}
              fill="transparent"
              onMouseEnter={() => setHoverIdx(i)}
            />
          );
        })}
      </svg>
    </div>
  );
}

/** 收益与快照弹窗：长期收益 KPI + 双视图 SVG 曲线 + 可补录历史明细表 */
export default function SnapshotsModal({
  data,
  onUpdateSnapshot,
  onDeleteSnapshot,
  onOpenSave,
  onClose,
}: {
  data: PortfolioData;
  onUpdateSnapshot: (
    id: string,
    patch: { netInflow?: number; initialPrincipal?: number; note?: string },
  ) => void;
  onDeleteSnapshot: (id: string) => void;
  onOpenSave: () => void;
  onClose: () => void;
}) {
  const { maskMoney, maskSignedMoney } = usePrivacy();
  const [chartMode, setChartMode] = useState<ChartMode>('value');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValStr, setEditValStr] = useState('');
  const [editNoteStr, setEditNoteStr] = useState('');

  const perf = useMemo(
    () => calculatePortfolioPerformance(data.snapshots),
    [data.snapshots],
  );

  const startEdit = (pt: SnapshotPerfPoint, isFirst: boolean) => {
    setEditingId(pt.snapshot.id);
    if (isFirst) {
      setEditValStr(
        pt.snapshot.initialPrincipal !== undefined
          ? String(
              Math.round(
                (pt.value - pt.snapshot.initialPrincipal) * 100,
              ) / 100,
            )
          : '',
      );
    } else {
      setEditValStr(
        pt.snapshot.netInflow !== undefined
          ? String(pt.snapshot.netInflow)
          : '',
      );
    }
    setEditNoteStr(pt.snapshot.note ?? '');
  };

  const commitEdit = (pt: SnapshotPerfPoint, isFirst: boolean) => {
    const cleaned = editValStr.replace(/[,\s]/g, '');
    const parsed = cleaned === '' ? undefined : parseFloat(cleaned);
    if (cleaned !== '' && !Number.isFinite(parsed)) return;

    onUpdateSnapshot(pt.snapshot.id, {
      ...(isFirst
        ? {
            initialPrincipal:
              parsed === undefined ? undefined : pt.value - parsed,
          }
        : { netInflow: parsed }),
      note: editNoteStr.trim() || undefined,
    });
    setEditingId(null);
  };

  return (
    <Modal title="收益与快照" onClose={onClose} wide closeOnBackdrop>
      {!perf.hasData ? (
        <div className="flex flex-col items-center gap-3 py-10 text-center">
          <p className="text-sm text-slate-500">
            还没有快照记录 — 每月更新完持仓后点「保存快照」，长期自动生成本金对比曲线、个人净值与年化收益率。
          </p>
          <button
            type="button"
            className={btnPrimary}
            onClick={() => {
              onClose();
              onOpenSave();
            }}
          >
            <Camera size={14} />
            保存首期快照
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {/* 4 格顶部 KPI 汇总条 */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5">
              <div className="text-[11px] text-slate-400">投资池市值</div>
              <div className="mt-0.5 text-base font-semibold tabular-nums text-slate-900">
                {maskMoney(fmtMoney(perf.currentValue, 0))}
              </div>
              <div className="mt-0.5 text-[11px] tabular-nums text-slate-400">
                累计本金 {maskMoney(fmtMoney(perf.totalPrincipal, 0))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5">
              <div className="text-[11px] text-slate-400">累计净收益</div>
              <div
                className={`mt-0.5 text-base font-semibold tabular-nums ${
                  perf.cumProfit >= 0 ? 'text-rose-600' : 'text-emerald-600'
                }`}
              >
                {maskSignedMoney(
                  perf.cumProfit,
                  fmtSignedMoney(perf.cumProfit),
                )}
              </div>
              {perf.cumReturnPct !== undefined ? (
                <div className="mt-0.5 text-[11px] tabular-nums">
                  <span
                    className={`font-medium ${
                      perf.cumReturnPct >= 0
                        ? 'text-rose-600'
                        : 'text-emerald-600'
                    }`}
                  >
                    {fmtSignedPct(perf.cumReturnPct, 1)}
                  </span>
                  <span className="ml-1 text-slate-400">相对累计本金</span>
                </div>
              ) : (
                <div className="mt-0.5 text-[11px] text-slate-400">
                  参与再平衡口径
                </div>
              )}
            </div>

            <div
              className="rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5"
              title="个人组合单位净值（Modified Dietz 修正迪茨法，已剔除资金进出影响）"
            >
              <div className="text-[11px] text-slate-400">个人组合净值</div>
              <div className="mt-0.5 text-base font-semibold tabular-nums text-slate-900">
                {perf.nav.toFixed(4)}
              </div>
              <div
                className={`mt-0.5 text-[11px] tabular-nums ${
                  perf.twrCumPct === undefined
                    ? 'text-slate-400'
                    : perf.twrCumPct >= 0
                      ? 'text-rose-600'
                      : 'text-emerald-600'
                }`}
              >
                {perf.twrCumPct !== undefined
                  ? `净值累计 ${fmtSignedPct(perf.twrCumPct, 1)}`
                  : '首期基准 1.0000'}
              </div>
            </div>

            <div
              className="rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5"
              title="按快照期间现金流折算的真实年化内部收益率（XIRR）"
            >
              <div className="text-[11px] text-slate-400">真实年化 XIRR</div>
              <div
                className={`mt-0.5 text-base font-semibold tabular-nums ${
                  perf.xirrPct === undefined
                    ? 'text-slate-400'
                    : perf.xirrPct >= 0
                      ? 'text-rose-600'
                      : 'text-emerald-600'
                }`}
              >
                {perf.xirrPct !== undefined
                  ? fmtSignedPct(perf.xirrPct, 1)
                  : '—'}
              </div>
              <div className="mt-0.5 text-[11px] tabular-nums text-slate-400">
                {perf.points.length < 2 || perf.spanDays < 30
                  ? '满 30 天计算'
                  : `已记录 ${perf.spanDays} 天`}
              </div>
            </div>
          </div>

          {/* 图表区 */}
          {perf.points.length >= 2 ? (
            <div>
              <div className="mb-2 flex items-center justify-between">
                <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-xs">
                  {(
                    [
                      { id: 'value', label: '市值 vs 本金' },
                      { id: 'nav', label: '个人净值' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setChartMode(t.id)}
                      className={`rounded-md px-2.5 py-1 font-medium transition ${
                        chartMode === t.id
                          ? 'bg-white text-slate-800 shadow-sm'
                          : 'text-slate-500 hover:text-slate-700'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className={`${btnGhost} !h-7 !px-2.5`}
                  onClick={() => {
                    onClose();
                    onOpenSave();
                  }}
                >
                  <Camera size={12} />
                  保存新快照
                </button>
              </div>
              <PerformanceChart points={perf.points} mode={chartMode} />
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-50/50 px-4 py-3 text-xs text-slate-500">
              <span>已记录首期快照，下个月再保存第 2 期即可生成对比曲线与净值走势。</span>
              <button
                type="button"
                className={`${btnGhost} !h-7 !px-2.5`}
                onClick={() => {
                  onClose();
                  onOpenSave();
                }}
              >
                <Camera size={12} />
                保存新快照
              </button>
            </div>
          )}

          {/* 缺净投入提醒 */}
          {perf.missingInflowCount > 0 && (
            <div className="rounded-lg border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-xs text-amber-800">
              有 {perf.missingInflowCount}{' '}
              条历史快照尚未填写当期净投入（暂按 0 计），可在下方点铅笔图标补录以提高净值与年化准确度。
            </div>
          )}

          {/* 历史快照明细表 */}
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200/80 text-left text-[11px] text-slate-400">
                  <th className="py-2 font-medium">日期</th>
                  <th className="py-2 text-right font-medium">投资池市值</th>
                  <th className="py-2 text-right font-medium">当期净投入</th>
                  <th className="py-2 text-right font-medium">本期盈亏</th>
                  <th className="py-2 text-right font-medium">个人净值</th>
                  <th className="py-2 text-right font-medium">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {perf.points
                  .map((pt, idx) => ({ pt, isFirst: idx === 0 }))
                  .reverse()
                  .map(({ pt, isFirst }) => {
                    const snap = pt.snapshot;
                    const isEditing = editingId === snap.id;
                    return (
                      <tr key={snap.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 pr-2 align-top">
                          <div className="font-medium tabular-nums text-slate-800">
                            {snap.date}
                          </div>
                          {snap.note && !isEditing && (
                            <div className="mt-0.5 text-[11px] text-slate-400">
                              {snap.note}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 text-right align-top font-medium tabular-nums text-slate-800">
                          {maskMoney(fmtMoney(pt.value, 0))}
                        </td>
                        <td className="py-2.5 text-right align-top tabular-nums">
                          {isEditing ? (
                            <div className="flex flex-col items-end gap-1">
                              <input
                                autoFocus
                                className={`${inputBaseCls} w-28 !px-2 !py-0.5 text-right text-xs tabular-nums`}
                                inputMode="decimal"
                                value={editValStr}
                                onChange={(e) => setEditValStr(e.target.value)}
                                placeholder={
                                  isFirst ? '期初盈亏(留空为0)' : '净投入'
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter')
                                    commitEdit(pt, isFirst);
                                  if (e.key === 'Escape') setEditingId(null);
                                }}
                              />
                              <input
                                className={`${inputBaseCls} w-28 !px-2 !py-0.5 text-right text-[11px]`}
                                value={editNoteStr}
                                onChange={(e) => setEditNoteStr(e.target.value)}
                                placeholder="备注（选填）"
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter')
                                    commitEdit(pt, isFirst);
                                  if (e.key === 'Escape') setEditingId(null);
                                }}
                              />
                            </div>
                          ) : isFirst ? (
                            <div className="text-right">
                              {snap.initialPrincipal !== undefined ? (
                                <div
                                  className={`font-medium ${
                                    pt.cumProfit >= 0
                                      ? 'text-rose-600'
                                      : 'text-emerald-600'
                                  }`}
                                >
                                  期初盈亏{' '}
                                  {maskSignedMoney(
                                    pt.cumProfit,
                                    fmtSignedMoney(pt.cumProfit),
                                  )}
                                </div>
                              ) : (
                                <div className="text-slate-500">首期起跑线</div>
                              )}
                              <div className="mt-0.5 text-[10px] text-slate-400">
                                本金 {maskMoney(fmtMoney(pt.principal, 0))}
                              </div>
                            </div>
                          ) : pt.netInflowMissing ? (
                            <span className="font-medium text-amber-600">
                              未填
                            </span>
                          ) : (
                            <span className="text-slate-700">
                              {maskSignedMoney(
                                pt.netInflow,
                                fmtSignedMoney(pt.netInflow),
                              )}
                            </span>
                          )}
                        </td>
                        <td
                          className={`py-2.5 text-right align-top tabular-nums ${
                            pt.periodProfit === undefined
                              ? 'text-slate-300'
                              : pt.periodProfit >= 0
                                ? 'text-rose-600'
                                : 'text-emerald-600'
                          }`}
                        >
                          {pt.periodProfit === undefined
                            ? '—'
                            : maskSignedMoney(
                                pt.periodProfit,
                                fmtSignedMoney(pt.periodProfit),
                              )}
                        </td>
                        <td className="py-2.5 text-right align-top tabular-nums">
                          <div className="font-medium text-slate-800">
                            {pt.nav.toFixed(4)}
                          </div>
                          {pt.periodReturn !== undefined && (
                            <div
                              className={`text-[11px] ${
                                pt.periodReturn >= 0
                                  ? 'text-rose-600'
                                  : 'text-emerald-600'
                              }`}
                            >
                              {fmtSignedPct(pt.periodReturn * 100, 1)}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 pl-2 text-right align-top">
                          {isEditing ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                title="保存修改"
                                onClick={() => commitEdit(pt, isFirst)}
                                className="rounded p-1 text-emerald-600 hover:bg-emerald-50"
                              >
                                <Check size={13} />
                              </button>
                              <button
                                type="button"
                                title="取消"
                                onClick={() => setEditingId(null)}
                                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                              >
                                <X size={13} />
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                title={
                                  isFirst
                                    ? '编辑期初盈亏与备注'
                                    : '编辑当期净投入与备注'
                                }
                                onClick={() => startEdit(pt, isFirst)}
                                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                              >
                                <PenLine size={13} />
                              </button>
                              <button
                                type="button"
                                title="删除该期快照"
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      `删除 ${snap.date} 的快照记录？`,
                                    )
                                  ) {
                                    onDeleteSnapshot(snap.id);
                                  }
                                }}
                                className="rounded p-1 text-slate-300 hover:bg-rose-50 hover:text-rose-600"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Modal>
  );
}
