import { useState, type MouseEvent } from 'react';
import {
  ChevronDown,
  ChevronRight,
  PenLine,
  Plus,
  Trash2,
} from 'lucide-react';
import type { PortfolioData, SubCategory } from '../core/types';
import { newId } from '../core/defaults';
import {
  bucketValueMap,
  getHoldingValue,
  rebalanceStatus,
  rebalanceTotalValue,
  subCategoryValueMap,
  totalValue,
  type RebalanceStatus,
} from '../core/rebalance';
import { fmtMoney, fmtPct, fmtSignedPct } from '../core/format';
import { Badge, SourceTag, btnGhost, inputBaseCls } from './ui';

function StatusBadge({ status }: { status: RebalanceStatus }) {
  if (status === 'buy') return <Badge tone="yellow">⬇ 需买入</Badge>;
  if (status === 'sell') return <Badge tone="blue">⬆ 需卖出</Badge>;
  if (status === 'disabled') return <Badge tone="gray">未启用</Badge>;
  return <Badge tone="green">✓ 正常</Badge>;
}

function RatioBar({
  current,
  target,
  status,
}: {
  current: number;
  target: number;
  status: RebalanceStatus;
}) {
  const max = Math.max(current, target, 0.001);
  const fillCls =
    status === 'buy'
      ? 'bg-amber-400'
      : status === 'sell'
        ? 'bg-rose-400'
        : 'bg-sky-400';
  return (
    <div className="relative h-2 w-32 rounded-full bg-slate-100">
      <div
        className={`absolute left-0 top-0 h-2 rounded-full ${fillCls}`}
        style={{ width: `${Math.min(100, (current / max) * 100)}%` }}
      />
      {target > 0 && (
        <div
          className="absolute -top-0.5 h-3 w-0.5 bg-slate-500"
          style={{ left: `${Math.min(100, (target / max) * 100)}%` }}
          title={`目标 ${fmtPct(target)}`}
        />
      )}
    </div>
  );
}

const iconBtn =
  'rounded-md p-1 text-slate-300 transition hover:bg-white hover:text-slate-600 disabled:cursor-not-allowed disabled:hover:bg-transparent disabled:hover:text-slate-300';

const stop = (e: MouseEvent) => e.stopPropagation();

export default function AllocationTable({
  data,
  expanded,
  onToggle,
  onRecordHolding,
  onDeleteHolding,
  onMoveHolding,
  onAddHolding,
  onChangeData,
}: {
  data: PortfolioData;
  expanded: Set<string>;
  onToggle: (subCategoryId: string) => void;
  onRecordHolding: (holdingId: string) => void;
  onDeleteHolding: (holdingId: string) => void;
  onMoveHolding: (holdingId: string, subCategoryId: string) => void;
  onAddHolding: (subCategoryId: string) => void;
  onChangeData: (next: PortfolioData) => void;
}) {
  const cfg = data.rebalanceConfig;
  const scValues = subCategoryValueMap(data);
  const bucketValues = bucketValueMap(data);
  const total = totalValue(data);
  const rebTotal = rebalanceTotalValue(data);
  const buckets = [...data.buckets].sort((a, b) => a.order - b.order);
  const subOf = (bucketId: string): SubCategory[] =>
    data.subCategories
      .filter((sc) => sc.bucketId === bucketId)
      .sort((a, b) => a.order - b.order);

  /* 参与再平衡的二级分类目标比例合计（≈100% 视为健康） */
  const rebalanceBucketIds = new Set(
    data.buckets.filter((b) => b.includeInRebalance).map((b) => b.id),
  );
  const targetSum = data.subCategories
    .filter((sc) => rebalanceBucketIds.has(sc.bucketId))
    .reduce((s, sc) => s + sc.targetRatio, 0);

  /* ------------------------- 就地编辑状态 ------------------------- */
  const [showAddBucket, setShowAddBucket] = useState(false);
  const [newBucketName, setNewBucketName] = useState('');
  const [newBucketReb, setNewBucketReb] = useState(true);
  const [editBucket, setEditBucket] = useState<{ id: string; name: string } | null>(null);
  const [addSubFor, setAddSubFor] = useState<string | null>(null);
  const [newSubName, setNewSubName] = useState('');
  const [newSubRatio, setNewSubRatio] = useState('');
  const [editSc, setEditSc] = useState<{ id: string; name: string } | null>(null);
  const [editRatio, setEditRatio] = useState<{ id: string; value: string } | null>(null);

  const scHasHoldings = (scId: string) =>
    data.holdings.some((h) => h.subCategoryId === scId);
  const bucketHasHoldings = (bucketId: string) =>
    data.subCategories.some(
      (sc) => sc.bucketId === bucketId && scHasHoldings(sc.id),
    );

  /* ------------------------- 一级分类操作 ------------------------- */
  const commitAddBucket = () => {
    const name = newBucketName.trim();
    if (!name) return;
    const order = Math.max(-1, ...data.buckets.map((b) => b.order)) + 1;
    onChangeData({
      ...data,
      buckets: [
        ...data.buckets,
        { id: newId('b'), name, includeInRebalance: newBucketReb, order },
      ],
    });
    setShowAddBucket(false);
    setNewBucketName('');
    setNewBucketReb(true);
  };

  const commitRenameBucket = () => {
    if (!editBucket) return;
    const name = editBucket.name.trim();
    if (name) {
      onChangeData({
        ...data,
        buckets: data.buckets.map((b) =>
          b.id === editBucket.id ? { ...b, name } : b,
        ),
      });
    }
    setEditBucket(null);
  };

  const toggleBucketRebalance = (bucketId: string) => {
    onChangeData({
      ...data,
      buckets: data.buckets.map((b) =>
        b.id === bucketId
          ? { ...b, includeInRebalance: !b.includeInRebalance }
          : b,
      ),
    });
  };

  const confirmDeleteBucket = (bucketId: string, name: string) => {
    const emptySubs = data.subCategories.filter((sc) => sc.bucketId === bucketId);
    const msg =
      emptySubs.length > 0
        ? `删除一级分类「${name}」？旗下 ${emptySubs.length} 个空二级分类将一并删除。`
        : `删除一级分类「${name}」？`;
    if (!window.confirm(msg)) return;
    onChangeData({
      ...data,
      buckets: data.buckets.filter((b) => b.id !== bucketId),
      subCategories: data.subCategories.filter(
        (sc) => sc.bucketId !== bucketId,
      ),
    });
  };

  /* ------------------------- 二级分类操作 ------------------------- */
  const commitAddSub = (bucketId: string) => {
    const name = newSubName.trim();
    if (!name) return;
    const bucket = data.buckets.find((b) => b.id === bucketId);
    const pct = parseFloat(newSubRatio.replace(/[,%\s]/g, ''));
    const targetRatio =
      bucket?.includeInRebalance && Number.isFinite(pct)
        ? Math.min(100, Math.max(0, pct)) / 100
        : 0;
    const order =
      Math.max(
        -1,
        ...data.subCategories
          .filter((sc) => sc.bucketId === bucketId)
          .map((sc) => sc.order),
      ) + 1;
    onChangeData({
      ...data,
      subCategories: [
        ...data.subCategories,
        { id: newId('sc'), bucketId, name, targetRatio, order },
      ],
    });
    setAddSubFor(null);
    setNewSubName('');
    setNewSubRatio('');
  };

  const commitRenameSc = () => {
    if (!editSc) return;
    const name = editSc.name.trim();
    if (name) {
      onChangeData({
        ...data,
        subCategories: data.subCategories.map((sc) =>
          sc.id === editSc.id ? { ...sc, name } : sc,
        ),
      });
    }
    setEditSc(null);
  };

  const commitRatio = () => {
    if (!editRatio) return;
    const pct = parseFloat(editRatio.value.replace(/[,%\s]/g, ''));
    if (Number.isFinite(pct)) {
      const targetRatio = Math.min(100, Math.max(0, pct)) / 100;
      onChangeData({
        ...data,
        subCategories: data.subCategories.map((sc) =>
          sc.id === editRatio.id ? { ...sc, targetRatio } : sc,
        ),
      });
    }
    setEditRatio(null);
  };

  const confirmDeleteSub = (sc: SubCategory) => {
    if (!window.confirm(`删除二级分类「${sc.name}」？`)) return;
    onChangeData({
      ...data,
      subCategories: data.subCategories.filter((x) => x.id !== sc.id),
    });
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      {/* 卡片顶部工具栏 */}
      <div className="flex items-center gap-3 border-b border-slate-200 px-5 py-3">
        <span className="text-sm font-bold text-slate-700">资产配置</span>
        {Math.abs(targetSum - 1) < 0.005 ? (
          <Badge tone="green">目标合计 100%</Badge>
        ) : (
          <Badge tone="yellow">
            目标合计 {fmtPct(targetSum)}（建议调至 100%）
          </Badge>
        )}
        <button
          className="ml-auto inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:border-sky-300 hover:text-sky-700"
          onClick={() => setShowAddBucket((v) => !v)}
        >
          <Plus size={12} />
          新增一级分类
        </button>
      </div>
      {showAddBucket && (
        <div className="flex items-center gap-2 border-b border-slate-100 bg-sky-50/40 px-5 py-2.5">
          <input
            autoFocus
            className={`${inputBaseCls} w-48`}
            placeholder="一级分类名称，如 房产 / 保险"
            value={newBucketName}
            onChange={(e) => setNewBucketName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitAddBucket();
              if (e.key === 'Escape') setShowAddBucket(false);
            }}
          />
          <label className="flex shrink-0 items-center gap-1.5 text-xs text-slate-500">
            <input
              type="checkbox"
              checked={newBucketReb}
              onChange={(e) => setNewBucketReb(e.target.checked)}
            />
            参与再平衡
          </label>
          <button className={btnGhost} onClick={commitAddBucket}>
            确定
          </button>
          <button
            className={btnGhost}
            onClick={() => setShowAddBucket(false)}
          >
            取消
          </button>
        </div>
      )}

      {buckets.map((bucket) => {
        const subs = subOf(bucket.id);
        const bValue = bucketValues.get(bucket.id) ?? 0;
        const bRatioBase = bucket.includeInRebalance ? rebTotal : total;
        const bRatio = bRatioBase > 0 ? bValue / bRatioBase : 0;
        return (
          <div key={bucket.id}>
            {/* 一级分类组头 */}
            <div className="group flex items-center gap-3 border-b border-slate-100 bg-slate-50/70 px-5 py-3">
              {editBucket?.id === bucket.id ? (
                <input
                  autoFocus
                  className={`${inputBaseCls} w-40 py-1 text-sm font-bold`}
                  value={editBucket.name}
                  onChange={(e) =>
                    setEditBucket({ id: bucket.id, name: e.target.value })
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitRenameBucket();
                    if (e.key === 'Escape') setEditBucket(null);
                  }}
                  onBlur={commitRenameBucket}
                />
              ) : (
                <span className="flex items-center gap-1.5 text-sm font-bold text-slate-700">
                  {bucket.name}
                  <button
                    className={`${iconBtn} opacity-0 group-hover:opacity-100`}
                    title="重命名一级分类"
                    onClick={() =>
                      setEditBucket({ id: bucket.id, name: bucket.name })
                    }
                  >
                    <PenLine size={12} />
                  </button>
                </span>
              )}
              <button
                title="点击切换是否参与再平衡"
                onClick={() => toggleBucketRebalance(bucket.id)}
              >
                {bucket.includeInRebalance ? (
                  <Badge tone="blue">参与再平衡</Badge>
                ) : (
                  <Badge tone="gray">不参与再平衡</Badge>
                )}
              </button>
              <span className="ml-auto text-sm tabular-nums text-slate-500">
                小计 {fmtMoney(bValue)}
              </span>
              <span className="w-14 text-right text-sm tabular-nums text-slate-400">
                {fmtPct(bRatio)}
              </span>
              <button
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-600 hover:border-sky-300 hover:text-sky-700"
                onClick={() => {
                  setAddSubFor(addSubFor === bucket.id ? null : bucket.id);
                  setNewSubName('');
                  setNewSubRatio('');
                }}
              >
                <Plus size={12} />
                二级分类
              </button>
              {(() => {
                const canDelete =
                  data.buckets.length > 1 && !bucketHasHoldings(bucket.id);
                const tip =
                  data.buckets.length <= 1
                    ? '至少保留一个一级分类'
                    : !canDelete
                      ? '请先移除该分类下的持仓'
                      : '删除一级分类';
                return (
                  <button
                    className={iconBtn}
                    disabled={!canDelete}
                    title={tip}
                    onClick={() => confirmDeleteBucket(bucket.id, bucket.name)}
                  >
                    <Trash2 size={14} />
                  </button>
                );
              })()}
            </div>

            {/* 新增二级分类内联表单 */}
            {addSubFor === bucket.id && (
              <div className="flex items-center gap-2 border-b border-slate-100 bg-sky-50/40 px-5 py-2.5">
                <input
                  autoFocus
                  className={`${inputBaseCls} w-48`}
                  placeholder="二级分类名称"
                  value={newSubName}
                  onChange={(e) => setNewSubName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitAddSub(bucket.id);
                    if (e.key === 'Escape') setAddSubFor(null);
                  }}
                />
                {bucket.includeInRebalance && (
                  <span className="flex items-center gap-1">
                    <input
                      className={`${inputBaseCls} w-20 text-right`}
                      inputMode="decimal"
                      placeholder="目标"
                      value={newSubRatio}
                      onChange={(e) => setNewSubRatio(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitAddSub(bucket.id);
                        if (e.key === 'Escape') setAddSubFor(null);
                      }}
                    />
                    <span className="text-xs text-slate-400">%</span>
                  </span>
                )}
                <button
                  className={btnGhost}
                  onClick={() => commitAddSub(bucket.id)}
                >
                  确定
                </button>
                <button className={btnGhost} onClick={() => setAddSubFor(null)}>
                  取消
                </button>
              </div>
            )}

            {/* 二级分类行 */}
            {subs.length === 0 && addSubFor !== bucket.id && (
              <div className="px-5 py-3 text-sm text-slate-300">
                暂无二级分类，点上方「+ 二级分类」添加
              </div>
            )}
            {subs.map((sc) => {
              const value = scValues.get(sc.id) ?? 0;
              const holdings = data.holdings.filter(
                (h) => h.subCategoryId === sc.id,
              );
              const isOpen = expanded.has(sc.id);
              const inRebalance = bucket.includeInRebalance;
              const ratio =
                rebTotal > 0 && inRebalance ? value / rebTotal : 0;
              const displayRatio =
                inRebalance
                  ? ratio
                  : total > 0
                    ? value / total
                    : 0;
              const status = inRebalance
                ? rebalanceStatus(ratio, sc.targetRatio, cfg)
                : 'disabled';
              const deviation = ratio - sc.targetRatio;
              return (
                <div key={sc.id} className="border-b border-slate-50">
                  <div
                    role="button"
                    tabIndex={0}
                    className="flex w-full cursor-pointer items-center gap-4 px-5 py-3 text-left hover:bg-slate-50/60"
                    onClick={() => onToggle(sc.id)}
                    onKeyDown={(e) => e.key === 'Enter' && onToggle(sc.id)}
                  >
                    {isOpen ? (
                      <ChevronDown size={15} className="shrink-0 text-slate-400" />
                    ) : (
                      <ChevronRight size={15} className="shrink-0 text-slate-400" />
                    )}
                    {editSc?.id === sc.id ? (
                      <input
                        autoFocus
                        className={`${inputBaseCls} w-32 py-1 text-sm`}
                        value={editSc.name}
                        onClick={stop}
                        onChange={(e) =>
                          setEditSc({ id: sc.id, name: e.target.value })
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitRenameSc();
                          if (e.key === 'Escape') setEditSc(null);
                        }}
                        onBlur={commitRenameSc}
                      />
                    ) : (
                      <span className="group/sc flex w-32 items-center gap-1 text-sm font-medium">
                        <span className="truncate">{sc.name}</span>
                        <span className="text-xs text-slate-300">
                          {holdings.length}
                        </span>
                        <button
                          className={`${iconBtn} shrink-0 opacity-0 group-hover/sc:opacity-100`}
                          title="重命名二级分类"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditSc({ id: sc.id, name: sc.name });
                          }}
                        >
                          <PenLine size={11} />
                        </button>
                      </span>
                    )}
                    <span className="w-28 text-sm tabular-nums">
                      {fmtMoney(value)}
                    </span>
                    {inRebalance ? (
                      <>
                        <div className="flex items-center gap-2">
                          <RatioBar
                            current={ratio}
                            target={sc.targetRatio}
                            status={status}
                          />
                          {editRatio?.id === sc.id ? (
                            <span
                              className="flex w-24 items-center gap-0.5 text-xs"
                              onClick={stop}
                            >
                              <input
                                autoFocus
                                className={`${inputBaseCls} w-16 px-1.5 py-0.5 text-right text-xs`}
                                inputMode="decimal"
                                value={editRatio.value}
                                onChange={(e) =>
                                  setEditRatio({
                                    id: sc.id,
                                    value: e.target.value,
                                  })
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') commitRatio();
                                  if (e.key === 'Escape') setEditRatio(null);
                                }}
                                onBlur={commitRatio}
                              />
                              <span className="text-slate-400">%</span>
                            </span>
                          ) : (
                            <span className="w-24 text-xs tabular-nums text-slate-500">
                              {fmtPct(ratio)} /{' '}
                              <button
                                className="underline decoration-slate-300 decoration-dotted underline-offset-2 hover:text-sky-600"
                                title="点击修改目标比例"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setEditRatio({
                                    id: sc.id,
                                    value: (sc.targetRatio * 100).toFixed(1),
                                  });
                                }}
                              >
                                {fmtPct(sc.targetRatio)}
                              </button>
                            </span>
                          )}
                        </div>
                        <span
                          className={`w-16 text-xs tabular-nums ${
                            Math.abs(deviation) < 0.005
                              ? 'text-slate-400'
                              : deviation < 0
                                ? 'text-amber-600'
                                : 'text-rose-600'
                          }`}
                        >
                          {fmtSignedPct(deviation * 100, 1)}
                        </span>
                        <StatusBadge status={status} />
                      </>
                    ) : (
                      <span className="text-xs text-slate-400">
                        {fmtPct(displayRatio)}（占总资产）
                      </span>
                    )}
                    <button
                      className="ml-auto inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:border-sky-300 hover:text-sky-700"
                      onClick={(e) => {
                        e.stopPropagation();
                        onAddHolding(sc.id);
                      }}
                    >
                      <Plus size={12} />
                      新增标的
                    </button>
                    <button
                      className={`${iconBtn} shrink-0`}
                      disabled={holdings.length > 0}
                      title={
                        holdings.length > 0
                          ? '请先移除或移走该分类下的持仓'
                          : '删除二级分类'
                      }
                      onClick={(e) => {
                        e.stopPropagation();
                        confirmDeleteSub(sc);
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>

                  {/* 展开的标的明细 */}
                  {isOpen && (
                    <div className="border-t border-dashed border-slate-100 bg-slate-50/40 px-5 pb-3">
                      {holdings.length === 0 && (
                        <div className="py-3 text-xs text-slate-400">
                          暂无标的 — 通过「导入 E 账户」或「记一笔 / 改持仓」添加
                        </div>
                      )}
                      {holdings.map((h) => {
                        const value = getHoldingValue(h);
                        return (
                          <div
                            key={h.id}
                            className="flex items-center gap-3 border-b border-slate-100/80 py-2.5 text-sm last:border-0"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="break-words font-medium leading-snug">
                                {h.name}
                              </div>
                              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
                                <span className="tabular-nums">
                                  {h.code ?? '—'}
                                </span>
                                <SourceTag source={h.source} />
                                {h.pendingDeltaAmount ? (
                                  <span>
                                    待对账{' '}
                                    {h.pendingDeltaAmount > 0 ? '+' : ''}
                                    {fmtMoney(h.pendingDeltaAmount)}
                                  </span>
                                ) : null}
                                {h.costBasis ? (
                                  <span>成本 {h.costBasis}</span>
                                ) : null}
                              </div>
                            </div>
                            <div className="w-28 shrink-0 text-xs tabular-nums text-slate-500">
                              {h.source === 'cash'
                                ? '—'
                                : `${h.shares.toLocaleString('zh-CN', { maximumFractionDigits: 2 })} ${
                                    h.source === 'exchange' ? '股' : '份'
                                  }`}
                            </div>
                            <div className="w-36 shrink-0 text-xs">
                              {h.source === 'cash' ? (
                                <span className="text-slate-400">现金余额</span>
                              ) : (
                                <>
                                  <span
                                    className={`tabular-nums ${
                                      h.quoteStatus === 'fallback'
                                        ? 'rounded bg-amber-100 px-1 text-amber-700'
                                        : 'text-slate-600'
                                    }`}
                                    title={
                                      h.quoteStatus === 'fallback'
                                        ? '行情拉取失败，沿用旧净值'
                                        : undefined
                                    }
                                  >
                                    {h.latestPrice.toFixed(4)}
                                  </span>
                                  <span className="ml-1 text-slate-400">
                                    {h.priceDate ?? ''}
                                  </span>
                                  {h.dailyChangePct !== undefined && (
                                    <span
                                      className={`ml-1 tabular-nums ${
                                        h.dailyChangePct >= 0
                                          ? 'text-rose-500'
                                          : 'text-emerald-600'
                                      }`}
                                    >
                                      {fmtSignedPct(h.dailyChangePct)}
                                    </span>
                                  )}
                                </>
                              )}
                            </div>
                            <div className="w-28 shrink-0 text-sm font-medium tabular-nums">
                              {fmtMoney(value, 2)}
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-sky-200 bg-sky-50/70 px-2.5 py-1 text-xs font-medium text-sky-700 hover:bg-sky-100"
                                onClick={() => onRecordHolding(h.id)}
                              >
                                <PenLine size={12} />
                                <span>记一笔</span>
                              </button>
                              <select
                                className="max-w-[7rem] rounded-lg border-0 bg-transparent py-1 text-xs text-slate-400 hover:text-slate-600"
                                value={h.subCategoryId}
                                title="调整归类"
                                onChange={(e) =>
                                  onMoveHolding(h.id, e.target.value)
                                }
                              >
                                {data.subCategories.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.name}
                                  </option>
                                ))}
                              </select>
                              <button
                                className="rounded-lg p-1.5 text-slate-300 hover:bg-white hover:text-rose-600"
                                title="删除标的"
                                onClick={() => {
                                  if (window.confirm(`删除标的「${h.name}」？`))
                                    onDeleteHolding(h.id);
                                }}
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        );
      })}
    </section>
  );
}
