import { useMemo, useState, type MouseEvent } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  HelpCircle,
  MoreHorizontal,
  PenLine,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Holding,
  HoldingSource,
  PortfolioData,
  SubCategory,
} from '../core/types';
import { newId } from '../core/defaults';
import {
  bucketValueMap,
  getHoldingValue,
  rebalanceStatus,
  rebalanceTotalValue,
  subCategoryValueMap,
  totalValue,
  type RebalanceStatus,
  type SubCategoryPlan,
} from '../core/rebalance';
import {
  inferHoldingGroup,
  summarizeSubCategoryGroups,
} from '../core/holdingBreakdown';
import {
  aggregateSubCategoryMetrics,
  type CategoryMarketMetrics,
} from '../core/marketMetrics';
import { fmtMoney, fmtPct, fmtSignedPct } from '../core/format';
import { usePrivacy } from '../core/privacy';
import { Badge, SourceTag, btnGhost, btnSubtle, inputBaseCls } from './ui';

type SourceFilter = 'all' | 'exchange' | 'fund' | 'cash';

function getSourceGroup(
  source: HoldingSource,
): Exclude<SourceFilter, 'all'> {
  if (source === 'exchange') return 'exchange';
  if (source === 'cash') return 'cash';
  return 'fund';
}

const ROW_GRID =
  'grid grid-cols-[minmax(148px,1.3fr)_104px_minmax(232px,1.3fr)_68px_86px_100px_48px] items-center gap-3';

function drawdownTone(dd: number | undefined): {
  dot: string;
  text: string;
} {
  if (dd === undefined) return { dot: 'bg-slate-300', text: 'text-slate-300' };
  if (dd <= -15) return { dot: 'bg-sky-500', text: 'font-medium text-sky-700' };
  if (dd <= -5) return { dot: 'bg-slate-400', text: 'text-slate-600' };
  return { dot: 'bg-amber-400', text: 'text-amber-600' };
}

function formatCatMetricsTooltip(m: CategoryMarketMetrics): string {
  const parts: string[] = [];
  if (m.ret1mPct !== undefined) {
    parts.push(`近 1 月 ${fmtSignedPct(m.ret1mPct, 1)}`);
  }
  if (m.ret3mPct !== undefined) {
    parts.push(`近 3 月 ${fmtSignedPct(m.ret3mPct, 1)}`);
  }
  if (m.drawdown1yPct !== undefined) {
    parts.push(
      `距近 1 年高点 ${m.drawdown1yPct.toFixed(1)}%${m.partialYear ? '（未满1年）' : ''}`,
    );
  }
  return parts.join(' · ');
}

const GROUP_COLORS = [
  'bg-slate-700',
  'bg-sky-500',
  'bg-indigo-500',
  'bg-teal-500',
  'bg-amber-500',
];

function StatusCell({
  status,
  plan,
}: {
  status: RebalanceStatus;
  plan?: SubCategoryPlan;
}) {
  const { maskMoney } = usePrivacy();
  if (plan && plan.suggestBuy > 0.005) {
    return (
      <div className="text-right leading-tight">
        <div className="text-xs font-semibold tabular-nums text-sky-700">
          +{maskMoney(fmtMoney(plan.suggestBuy))}
        </div>
        <div className="text-[11px] tabular-nums text-slate-400">
          → {fmtPct(plan.postRatio)}
        </div>
      </div>
    );
  }
  if (status === 'buy') {
    return (
      <span className="inline-flex items-center justify-end gap-1.5 text-xs font-medium text-amber-700">
        <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
        需买入
      </span>
    );
  }
  if (status === 'sell') {
    return (
      <span className="inline-flex items-center justify-end gap-1.5 text-xs font-medium text-rose-700">
        <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
        需卖出
      </span>
    );
  }
  if (status === 'disabled') {
    return <span className="text-right text-xs text-slate-300">—</span>;
  }
  return <span className="text-right text-xs text-slate-400">正常</span>;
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
      ? 'bg-amber-500'
      : status === 'sell'
        ? 'bg-rose-400'
        : 'bg-slate-700';
  return (
    <div className="relative h-1.5 w-24 shrink-0 rounded-full bg-slate-100">
      <div
        className={`absolute left-0 top-0 h-1.5 rounded-full ${fillCls}`}
        style={{ width: `${Math.min(100, (current / max) * 100)}%` }}
      />
      {target > 0 && (
        <div
          className="absolute -top-0.5 h-2.5 w-[2px] rounded-full bg-slate-400"
          style={{ left: `${Math.min(100, (target / max) * 100)}%` }}
          title={`目标 ${fmtPct(target)}`}
        />
      )}
    </div>
  );
}

const iconBtn =
  'rounded-md p-1 text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent';

const stop = (e: MouseEvent) => e.stopPropagation();

export default function AllocationTable({
  data,
  expanded,
  onToggle,
  onSetExpanded,
  planBySubId,
  onRecordHolding,
  onDeleteHolding,
  onMoveHolding,
  onAddHolding,
  onChangeData,
}: {
  data: PortfolioData;
  expanded: Set<string>;
  onToggle: (subCategoryId: string) => void;
  onSetExpanded: (next: Set<string>) => void;
  planBySubId?: Map<string, SubCategoryPlan>;
  onRecordHolding: (holdingId: string) => void;
  onDeleteHolding: (holdingId: string) => void;
  onMoveHolding: (holdingId: string, subCategoryId: string) => void;
  onAddHolding: (subCategoryId: string) => void;
  onChangeData: (next: PortfolioData) => void;
}) {
  const { hidden, maskMoney, maskSignedMoney, maskValue } = usePrivacy();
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

  const rebalanceBucketIds = new Set(
    data.buckets.filter((b) => b.includeInRebalance).map((b) => b.id),
  );
  const targetSum = data.subCategories
    .filter((sc) => rebalanceBucketIds.has(sc.bucketId))
    .reduce((s, sc) => s + sc.targetRatio, 0);

  const allSubIds = data.subCategories.map((sc) => sc.id);
  const hasPlan = Boolean(planBySubId && planBySubId.size > 0);

  /* ------------------------- 快速筛选与搜索 ------------------------- */
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [collapsedWhileFiltering, setCollapsedWhileFiltering] = useState<
    Set<string>
  >(() => new Set());

  const resetFilter = () => {
    setSourceFilter('all');
    setSearchQuery('');
    setCollapsedWhileFiltering(new Set());
  };

  const sourceCounts = useMemo(() => {
    const counts = { all: data.holdings.length, exchange: 0, fund: 0, cash: 0 };
    for (const h of data.holdings) {
      counts[getSourceGroup(h.source)]++;
    }
    return counts;
  }, [data.holdings]);

  const trimmedQuery = searchQuery.trim().toLowerCase();
  const isFiltering = sourceFilter !== 'all' || trimmedQuery.length > 0;

  const { visibleBuckets, matchedHoldingCount, visibleSubIds } = useMemo(() => {
    const matchesHolding = (
      h: Holding,
      scName: string,
      bucketName: string,
    ): boolean => {
      if (sourceFilter !== 'all' && getSourceGroup(h.source) !== sourceFilter) {
        return false;
      }
      if (!trimmedQuery) return true;
      const groupLabel = inferHoldingGroup(h) ?? '';
      return (
        h.name.toLowerCase().includes(trimmedQuery) ||
        (h.code?.toLowerCase().includes(trimmedQuery) ?? false) ||
        (h.tag?.toLowerCase().includes(trimmedQuery) ?? false) ||
        groupLabel.toLowerCase().includes(trimmedQuery) ||
        scName.toLowerCase().includes(trimmedQuery) ||
        bucketName.toLowerCase().includes(trimmedQuery)
      );
    };

    const result: {
      bucket: (typeof buckets)[number];
      subs: {
        sc: SubCategory;
        holdings: Holding[];
        visibleHoldings: Holding[];
      }[];
    }[] = [];
    let matchedCount = 0;
    const subIds: string[] = [];

    for (const bucket of buckets) {
      const subs = subOf(bucket.id);
      const visibleSubs: {
        sc: SubCategory;
        holdings: Holding[];
        visibleHoldings: Holding[];
      }[] = [];

      for (const sc of subs) {
        const holdings = data.holdings.filter((h) => h.subCategoryId === sc.id);
        if (!isFiltering) {
          visibleSubs.push({ sc, holdings, visibleHoldings: holdings });
          subIds.push(sc.id);
          matchedCount += holdings.length;
          continue;
        }
        const visibleHoldings = holdings.filter((h) =>
          matchesHolding(h, sc.name, bucket.name),
        );
        const categoryMatched =
          sourceFilter === 'all' &&
          trimmedQuery.length > 0 &&
          (sc.name.toLowerCase().includes(trimmedQuery) ||
            bucket.name.toLowerCase().includes(trimmedQuery));
        if (visibleHoldings.length > 0 || categoryMatched) {
          visibleSubs.push({ sc, holdings, visibleHoldings });
          subIds.push(sc.id);
          matchedCount += visibleHoldings.length;
        }
      }

      if (!isFiltering || visibleSubs.length > 0) {
        result.push({ bucket, subs: visibleSubs });
      }
    }

    return {
      visibleBuckets: result,
      matchedHoldingCount: matchedCount,
      visibleSubIds: subIds,
    };
  }, [buckets, data.holdings, data.subCategories, isFiltering, sourceFilter, trimmedQuery]);

  const activeSubIds = isFiltering ? visibleSubIds : allSubIds;
  const allExpanded =
    activeSubIds.length > 0 &&
    (isFiltering
      ? activeSubIds.every((id) => !collapsedWhileFiltering.has(id))
      : activeSubIds.every((id) => expanded.has(id)));

  /* ------------------------- 编辑模式与就地状态 ------------------------- */
  const [editMode, setEditMode] = useState(false);
  const [showAddBucket, setShowAddBucket] = useState(false);
  const [newBucketName, setNewBucketName] = useState('');
  const [newBucketReb, setNewBucketReb] = useState(true);
  const [editBucket, setEditBucket] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [addSubFor, setAddSubFor] = useState<string | null>(null);
  const [newSubName, setNewSubName] = useState('');
  const [newSubRatio, setNewSubRatio] = useState('');
  const [editSc, setEditSc] = useState<{ id: string; name: string } | null>(
    null,
  );
  const [editRatio, setEditRatio] = useState<{
    id: string;
    value: string;
  } | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  const scHasHoldings = (scId: string) =>
    data.holdings.some((h) => h.subCategoryId === scId);
  const bucketHasHoldings = (bucketId: string) =>
    data.subCategories.some(
      (sc) => sc.bucketId === bucketId && scHasHoldings(sc.id),
    );

  const toggleEditMode = () => {
    setEditMode((v) => {
      if (!v) {
        resetFilter();
      } else {
        setShowAddBucket(false);
        setAddSubFor(null);
        setEditBucket(null);
        setEditSc(null);
        setEditRatio(null);
      }
      return !v;
    });
  };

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
    const emptySubs = data.subCategories.filter(
      (sc) => sc.bucketId === bucketId,
    );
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
    <section className="rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      {openMenuId && (
        <div
          className="fixed inset-0 z-20"
          onClick={() => setOpenMenuId(null)}
        />
      )}
      {/* 顶部工具栏 */}
      <div className="flex flex-wrap items-center gap-3 rounded-t-xl border-b border-slate-200/70 px-5 py-3">
        <span className="text-sm font-semibold text-slate-900">资产配置</span>
        {Math.abs(targetSum - 1) < 0.005 ? (
          <span className="text-xs text-slate-400">目标合计 100%</span>
        ) : (
          <Badge tone="yellow">
            目标合计 {fmtPct(targetSum)}（建议调至 100%）
          </Badge>
        )}

        <div className="ml-auto flex items-center gap-1.5">
          {activeSubIds.length > 0 && (
            <button
              className={btnSubtle}
              onClick={() => {
                if (isFiltering) {
                  setCollapsedWhileFiltering(
                    allExpanded ? new Set(activeSubIds) : new Set(),
                  );
                } else {
                  onSetExpanded(allExpanded ? new Set() : new Set(allSubIds));
                }
              }}
            >
              {allExpanded ? (
                <>
                  <ChevronsDownUp size={13} />
                  收起全部
                </>
              ) : (
                <>
                  <ChevronsUpDown size={13} />
                  展开全部
                </>
              )}
            </button>
          )}
          {editMode && (
            <button
              className={btnGhost}
              onClick={() => setShowAddBucket((v) => !v)}
            >
              <Plus size={13} />
              一级分类
            </button>
          )}
          <button
            className={
              editMode
                ? 'inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3 text-xs font-medium text-white transition hover:bg-slate-800'
                : btnSubtle
            }
            onClick={toggleEditMode}
          >
            <SlidersHorizontal size={13} />
            {editMode ? '完成编辑' : '编辑分类'}
          </button>
        </div>
      </div>

      {/* 快速筛选与搜索栏（非编辑模式） */}
      {!editMode && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/40 px-5 py-2">
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: 'all', label: '全部', count: sourceCounts.all },
                { id: 'exchange', label: '场内', count: sourceCounts.exchange },
                { id: 'fund', label: '场外', count: sourceCounts.fund },
                { id: 'cash', label: '现金', count: sourceCounts.cash },
              ] as const
            ).map((f) => {
              const active = sourceFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    setSourceFilter(f.id);
                    setCollapsedWhileFiltering(new Set());
                  }}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    active
                      ? 'bg-slate-800 text-white shadow-sm'
                      : 'text-slate-600 hover:bg-slate-200/60'
                  }`}
                >
                  <span>{f.label}</span>
                  <span
                    className={`tabular-nums text-[11px] ${
                      active ? 'text-slate-300' : 'text-slate-400'
                    }`}
                  >
                    {f.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            {isFiltering && (
              <div className="flex items-center gap-1.5 text-xs text-slate-400">
                <span className="tabular-nums">
                  命中 {matchedHoldingCount} 项
                </span>
                <button
                  type="button"
                  onClick={resetFilter}
                  className="text-sky-600 hover:text-sky-700 hover:underline"
                >
                  重置
                </button>
              </div>
            )}
            <div className="relative w-56 sm:w-64">
              <Search
                size={13}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCollapsedWhileFiltering(new Set());
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && searchQuery) setSearchQuery('');
                }}
                placeholder="搜索名称、代码或分类…"
                className="h-7 w-full rounded-lg border border-slate-200 bg-white pl-7 pr-7 text-xs text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-slate-400 focus:ring-2 focus:ring-slate-200/70"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setCollapsedWhileFiltering(new Set());
                  }}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                  title="清空搜索"
                >
                  <X size={12} />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 新增一级分类内联表单（仅编辑模式） */}
      {editMode && showAddBucket && (
        <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50 px-5 py-2.5">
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
          <label className="flex shrink-0 items-center gap-1.5 text-xs text-slate-600">
            <input
              type="checkbox"
              className="accent-slate-900"
              checked={newBucketReb}
              onChange={(e) => setNewBucketReb(e.target.checked)}
            />
            参与再平衡
          </label>
          <button className={btnGhost} onClick={commitAddBucket}>
            确定
          </button>
          <button
            className={btnSubtle}
            onClick={() => setShowAddBucket(false)}
          >
            取消
          </button>
        </div>
      )}

      {/* 显式表头 */}
      <div
        className={`${ROW_GRID} border-b border-slate-200/70 bg-slate-50/40 px-5 py-2 text-[11px] font-medium text-slate-400`}
      >
        <div>分类</div>
        <div className="text-right">当前市值</div>
        <div className="flex items-center gap-1">
          <span>当前 / 目标占比</span>
          <span
            title="当前占比 = 该分类市值 ÷ 参与再平衡总资产；竖线代表目标位置；目标比例可在「编辑分类」或「分类与目标」中调整"
            className="inline-flex cursor-help text-slate-300 transition hover:text-slate-500"
          >
            <HelpCircle size={12} />
          </span>
        </div>
        <div className="flex items-center justify-end gap-1">
          <span>偏离</span>
          <span
            title="偏离 = 当前占比 − 目标占比（并非盈亏收益率）。负值表示当前低配，适合优先定投补仓；超出阈值会触发需买入/需卖出提醒"
            className="inline-flex cursor-help text-slate-300 transition hover:text-slate-500"
          >
            <HelpCircle size={12} />
          </span>
        </div>
        <div className="flex items-center justify-end gap-1">
          <span>近1年回撤</span>
          <span
            title="按复权净值/前复权价计算的距近 1 年高点回撤（市值加权）。鼠标悬浮分类可查看近 1 月 / 近 3 月涨跌幅"
            className="inline-flex cursor-help text-slate-300 transition hover:text-slate-500"
          >
            <HelpCircle size={12} />
          </span>
        </div>
        <div className="text-right">{hasPlan ? '本月建议' : '状态'}</div>
        <div className="text-right" />
      </div>

      {/* 分组与分类行 */}
      {isFiltering && visibleBuckets.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-10 text-xs text-slate-400">
          <span>未找到符合条件的资产项</span>
          <button
            type="button"
            onClick={resetFilter}
            className="rounded-md border border-slate-200 px-3 py-1 text-slate-600 transition hover:bg-slate-50"
          >
            重置筛选
          </button>
        </div>
      ) : (
        visibleBuckets.map(({ bucket, subs: visibleSubs }) => {
          const bValue = bucketValues.get(bucket.id) ?? 0;
          const bRatioBase = bucket.includeInRebalance ? rebTotal : total;
          const bRatio = bRatioBase > 0 ? bValue / bRatioBase : 0;
          const canDeleteBucket =
            data.buckets.length > 1 && !bucketHasHoldings(bucket.id);
          const deleteBucketTip =
            data.buckets.length <= 1
              ? '至少保留一个一级分类'
              : !canDeleteBucket
                ? '请先移除该分类下的持仓'
                : '删除一级分类';

          return (
            <div key={bucket.id}>
            {/* 一级分类组头（与主表列对齐） */}
            <div
              className={`${ROW_GRID} border-b border-slate-200/60 bg-slate-50/80 px-5 py-2`}
            >
              <div className="flex min-w-0 items-center gap-2">
                {editMode && editBucket?.id === bucket.id ? (
                  <input
                    autoFocus
                    className={`${inputBaseCls} w-36 !py-0.5 text-xs font-semibold`}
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
                  <span className="flex min-w-0 items-center gap-1 text-xs font-semibold text-slate-700">
                    <span className="truncate">{bucket.name}</span>
                    {editMode && (
                      <button
                        className={iconBtn}
                        title="重命名一级分类"
                        onClick={() =>
                          setEditBucket({ id: bucket.id, name: bucket.name })
                        }
                      >
                        <PenLine size={11} />
                      </button>
                    )}
                  </span>
                )}

                {editMode ? (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={bucket.includeInRebalance}
                    title={
                      bucket.includeInRebalance
                        ? '当前计入再平衡计算与定投分配，点击切换为不参与'
                        : '当前不计入再平衡（仅作资产统计），点击开启参与'
                    }
                    onClick={() => toggleBucketRebalance(bucket.id)}
                    className="group/sw inline-flex shrink-0 items-center gap-1.5 rounded-md px-1.5 py-0.5 transition hover:bg-slate-200/60"
                  >
                    <span
                      className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                        bucket.includeInRebalance
                          ? 'bg-slate-800 group-hover/sw:bg-slate-900'
                          : 'bg-slate-300/90 group-hover/sw:bg-slate-400/90'
                      }`}
                    >
                      <span
                        className={`inline-block h-3 w-3 rounded-full bg-white shadow-sm transition-transform ${
                          bucket.includeInRebalance
                            ? 'translate-x-3.5'
                            : 'translate-x-0.5'
                        }`}
                      />
                    </span>
                    <span
                      className={`text-[11px] transition-colors ${
                        bucket.includeInRebalance
                          ? 'font-medium text-slate-600'
                          : 'text-slate-400'
                      }`}
                    >
                      {bucket.includeInRebalance ? '参与再平衡' : '不参与再平衡'}
                    </span>
                  </button>
                ) : (
                  !bucket.includeInRebalance && (
                    <span className="shrink-0 text-[11px] text-slate-400">
                      不参与再平衡
                    </span>
                  )
                )}
              </div>

              <div className="text-right text-xs font-medium tabular-nums text-slate-600">
                {maskMoney(fmtMoney(bValue))}
              </div>

              <div className="text-xs tabular-nums text-slate-400">
                {fmtPct(bRatio)}
                <span className="ml-1 text-[11px] text-slate-400">
                  {bucket.includeInRebalance ? '占再平衡' : '占总资产'}
                </span>
              </div>

              <div />
              <div />
              <div />

              <div className="flex items-center justify-end gap-0.5">
                {editMode && (
                  <>
                    <button
                      className={iconBtn}
                      title="新增二级分类"
                      onClick={() => {
                        setAddSubFor(addSubFor === bucket.id ? null : bucket.id);
                        setNewSubName('');
                        setNewSubRatio('');
                      }}
                    >
                      <Plus size={13} />
                    </button>
                    <button
                      className={iconBtn}
                      disabled={!canDeleteBucket}
                      title={deleteBucketTip}
                      onClick={() => confirmDeleteBucket(bucket.id, bucket.name)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* 新增二级分类内联表单 */}
            {editMode && addSubFor === bucket.id && (
              <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50/50 px-5 py-2">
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
                <button
                  className={btnSubtle}
                  onClick={() => setAddSubFor(null)}
                >
                  取消
                </button>
              </div>
            )}

            {/* 二级分类行 */}
            {visibleSubs.length === 0 && addSubFor !== bucket.id && (
              <div className="border-b border-slate-100 px-5 py-3 text-xs text-slate-400">
                暂无二级分类{editMode ? '，点右侧「+」添加' : ''}
              </div>
            )}

            {visibleSubs.map(({ sc, holdings, visibleHoldings }) => {
              const value = scValues.get(sc.id) ?? 0;
              const isOpen = isFiltering
                ? !collapsedWhileFiltering.has(sc.id)
                : expanded.has(sc.id);
              const toggleRow = () => {
                if (isFiltering) {
                  setCollapsedWhileFiltering((prev) => {
                    const next = new Set(prev);
                    if (next.has(sc.id)) next.delete(sc.id);
                    else next.add(sc.id);
                    return next;
                  });
                } else {
                  onToggle(sc.id);
                }
              };
              const inRebalance = bucket.includeInRebalance;
              const ratio =
                rebTotal > 0 && inRebalance ? value / rebTotal : 0;
              const displayRatio = inRebalance
                ? ratio
                : total > 0
                  ? value / total
                  : 0;
              const status = inRebalance
                ? rebalanceStatus(ratio, sc.targetRatio, cfg)
                : 'disabled';
              const deviation = ratio - sc.targetRatio;
              const planItem = planBySubId?.get(sc.id);
              const catMetrics = aggregateSubCategoryMetrics(holdings);
              const ddTone = drawdownTone(catMetrics?.drawdown1yPct);
              const isPartialMatch =
                isFiltering && visibleHoldings.length < holdings.length;

              return (
                <div key={sc.id} className="border-b border-slate-100 last:border-b-0">
                  <div
                    role="button"
                    tabIndex={0}
                    className={`group/row ${ROW_GRID} w-full cursor-pointer px-5 py-2.5 text-left transition-colors hover:bg-slate-50/70`}
                    onClick={toggleRow}
                    onKeyDown={(e) => e.key === 'Enter' && toggleRow()}
                  >
                    {/* 第 1 列：分类名 */}
                    <div className="flex min-w-0 items-center gap-2">
                      {isOpen ? (
                        <ChevronDown
                          size={14}
                          className="shrink-0 text-slate-400"
                        />
                      ) : (
                        <ChevronRight
                          size={14}
                          className="shrink-0 text-slate-400"
                        />
                      )}
                      {editMode && editSc?.id === sc.id ? (
                        <input
                          autoFocus
                          className={`${inputBaseCls} w-32 !py-0.5 text-sm`}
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
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate text-[13px] font-medium text-slate-800">
                            {sc.name}
                          </span>
                          <span
                            className={`shrink-0 text-[11px] tabular-nums ${
                              isPartialMatch
                                ? 'font-medium text-sky-600'
                                : 'text-slate-400'
                            }`}
                          >
                            {isPartialMatch
                              ? `${visibleHoldings.length}/${holdings.length}`
                              : holdings.length}
                          </span>
                          {editMode && (
                            <button
                              className={`${iconBtn} shrink-0`}
                              title="重命名二级分类"
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditSc({ id: sc.id, name: sc.name });
                              }}
                            >
                              <PenLine size={11} />
                            </button>
                          )}
                        </span>
                      )}
                    </div>

                    {/* 第 2 列：当前市值 */}
                    <div className="text-right text-[13px] font-medium tabular-nums text-slate-900">
                      {maskMoney(fmtMoney(value))}
                    </div>

                    {/* 第 3 列：当前 / 目标占比 */}
                    <div>
                      {inRebalance ? (
                        <div className="flex items-center gap-2.5">
                          <RatioBar
                            current={ratio}
                            target={sc.targetRatio}
                            status={status}
                          />
                          {editMode && editRatio?.id === sc.id ? (
                            <span
                              className="flex items-center gap-1 text-xs"
                              onClick={stop}
                            >
                              <span className="text-[11px] text-slate-400">
                                目标占比
                              </span>
                              <input
                                autoFocus
                                className={`${inputBaseCls} w-14 !px-1.5 !py-0.5 text-right text-xs tabular-nums`}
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
                            <span className="whitespace-nowrap text-xs tabular-nums">
                              <span className="font-medium text-slate-700">
                                {fmtPct(ratio)}
                              </span>{' '}
                              <span className="text-[11px] text-slate-400">
                                目标占比
                              </span>
                              {editMode ? (
                                <button
                                  className="ml-0.5 rounded px-1 py-0.5 text-slate-600 underline decoration-slate-400 decoration-dashed underline-offset-2 transition hover:bg-slate-200/70 hover:text-slate-900"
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
                              ) : (
                                <span className="ml-0.5 text-slate-400">
                                  {fmtPct(sc.targetRatio)}
                                </span>
                              )}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs tabular-nums text-slate-400">
                          {fmtPct(displayRatio)} 占总资产
                        </span>
                      )}
                    </div>

                    {/* 第 4 列：偏离 */}
                    <div
                      className={`text-right text-xs tabular-nums ${
                        !inRebalance
                          ? 'text-slate-300'
                          : status === 'buy'
                            ? 'font-medium text-amber-600'
                            : status === 'sell'
                              ? 'font-medium text-rose-600'
                              : 'text-slate-400'
                      }`}
                    >
                      {inRebalance ? fmtSignedPct(deviation * 100, 1) : '—'}
                    </div>

                    {/* 第 5 列：近 1 年回撤（市场温度计） */}
                    <div
                      className="flex items-center justify-end gap-1.5 text-xs tabular-nums"
                      title={
                        catMetrics ? formatCatMetricsTooltip(catMetrics) : undefined
                      }
                    >
                      {catMetrics?.drawdown1yPct !== undefined ? (
                        <>
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${ddTone.dot}`}
                          />
                          <span className={ddTone.text}>
                            {catMetrics.drawdown1yPct.toFixed(1)}%
                          </span>
                        </>
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </div>

                    {/* 第 6 列：状态 / 本月建议 */}
                    <div className="flex justify-end">
                      <StatusCell status={status} plan={planItem} />
                    </div>

                    {/* 第 6 列：轻量行尾操作 */}
                    <div
                      className="flex items-center justify-end gap-0.5"
                      onClick={stop}
                    >
                      <button
                        className={`${iconBtn} opacity-0 transition-opacity group-hover/row:opacity-100`}
                        title={`在「${sc.name}」下新增资产项`}
                        onClick={() => onAddHolding(sc.id)}
                      >
                        <Plus size={14} />
                      </button>
                      {editMode && (
                        <button
                          className={iconBtn}
                          disabled={holdings.length > 0}
                          title={
                            holdings.length > 0
                              ? '请先移除或移走该分类下的持仓'
                              : '删除二级分类'
                          }
                          onClick={() => confirmDeleteSub(sc)}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 展开的标的明细 */}
                  {isOpen && (() => {
                    const sortedHoldings = [...visibleHoldings].sort(
                      (a, b) => getHoldingValue(b) - getHoldingValue(a),
                    );
                    const groupSummary = summarizeSubCategoryGroups(
                      sortedHoldings,
                      value,
                    );
                    return (
                      <div className="border-t border-slate-100 bg-slate-50/45 px-5 py-1.5">
                        {!isPartialMatch && catMetrics && (
                          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b border-slate-200/60 py-2 text-[11px]">
                            <span className="font-medium text-slate-400">
                              市场温度
                            </span>
                            {catMetrics.ret1mPct !== undefined && (
                              <span className="inline-flex items-center gap-1 text-slate-500">
                                <span>近 1 月</span>
                                <span
                                  className={`font-medium tabular-nums ${
                                    catMetrics.ret1mPct >= 0
                                      ? 'text-rose-600'
                                      : 'text-emerald-600'
                                  }`}
                                >
                                  {fmtSignedPct(catMetrics.ret1mPct, 1)}
                                </span>
                              </span>
                            )}
                            {catMetrics.ret3mPct !== undefined && (
                              <span className="inline-flex items-center gap-1 text-slate-500">
                                <span>近 3 月</span>
                                <span
                                  className={`font-medium tabular-nums ${
                                    catMetrics.ret3mPct >= 0
                                      ? 'text-rose-600'
                                      : 'text-emerald-600'
                                  }`}
                                >
                                  {fmtSignedPct(catMetrics.ret3mPct, 1)}
                                </span>
                              </span>
                            )}
                            {catMetrics.drawdown1yPct !== undefined && (
                              <span className="inline-flex items-center gap-1 text-slate-500">
                                <span>距近 1 年高点</span>
                                <span className={`tabular-nums ${ddTone.text}`}>
                                  {catMetrics.drawdown1yPct.toFixed(1)}%
                                </span>
                                {catMetrics.partialYear && (
                                  <span className="text-slate-400">
                                    （未满 1 年）
                                  </span>
                                )}
                              </span>
                            )}
                          </div>
                        )}
                        {!isPartialMatch && groupSummary.meaningful && (
                          <div className="border-b border-slate-200/60 py-2">
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                              <span className="text-[11px] font-medium text-slate-400">
                                类内构成
                              </span>
                              <div className="flex h-1.5 w-36 shrink-0 gap-[1.5px] overflow-hidden rounded-full bg-slate-200/80">
                                {groupSummary.groups.map((g, gi) => (
                                  <div
                                    key={g.label}
                                    className={
                                      g.label === '其他'
                                        ? 'bg-slate-300'
                                        : GROUP_COLORS[gi % GROUP_COLORS.length]
                                    }
                                    style={{
                                      width: `${Math.max(1, g.ratio * 100)}%`,
                                    }}
                                    title={
                                      hidden
                                        ? `${g.label} ${fmtPct(g.ratio)}`
                                        : `${g.label} ${fmtPct(g.ratio)} (${fmtMoney(g.value)})`
                                    }
                                  />
                                ))}
                              </div>
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
                                {groupSummary.groups.map((g, gi) => (
                                  <span
                                    key={g.label}
                                    className="inline-flex items-center gap-1"
                                  >
                                    <span
                                      className={`h-1.5 w-1.5 rounded-full ${
                                        g.label === '其他'
                                          ? 'bg-slate-300'
                                          : GROUP_COLORS[
                                              gi % GROUP_COLORS.length
                                            ]
                                      }`}
                                    />
                                    <span>{g.label}</span>
                                    <span className="font-medium tabular-nums text-slate-800">
                                      {fmtPct(g.ratio)}
                                    </span>
                                    <span className="tabular-nums text-slate-400">
                                      {maskMoney(fmtMoney(g.value))}
                                    </span>
                                  </span>
                                ))}
                              </div>
                            </div>
                          </div>
                        )}

                        {sortedHoldings.length === 0 ? (
                          <div className="py-2 text-xs text-slate-400">
                            {isFiltering
                              ? '该分类名称匹配搜索词，当前无对应持仓'
                              : '暂无资产项，可点击下方新增或导入 E 账户'}
                          </div>
                        ) : (
                          sortedHoldings.map((h) => {
                            const hValue = getHoldingValue(h);
                            const hShare = value > 0 ? hValue / value : 0;
                            const totalShare = total > 0 ? hValue / total : 0;
                            const groupLabel = inferHoldingGroup(h);
                            const showGroupChip =
                              Boolean(h.tag?.trim()) ||
                              (groupSummary.meaningful && Boolean(groupLabel));
                            return (
                              <div
                                key={h.id}
                                className="group/item flex items-center gap-3 border-b border-slate-200/50 py-2 text-sm last:border-b-0"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="break-words text-[13px] font-medium leading-snug text-slate-800">
                                    {h.name}
                                  </div>
                                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                                    {h.code && (
                                      <span className="tabular-nums">
                                        {h.code}
                                      </span>
                                    )}
                                    <SourceTag source={h.source} />
                                    {showGroupChip && groupLabel && (
                                      <span className="inline-flex items-center rounded bg-slate-200/60 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                                        {groupLabel}
                                      </span>
                                    )}
                                    {h.pendingDeltaAmount ? (
                                      <span className="text-sky-600">
                                        待对账{' '}
                                        {maskSignedMoney(
                                          h.pendingDeltaAmount,
                                          `${h.pendingDeltaAmount > 0 ? '+' : ''}${fmtMoney(h.pendingDeltaAmount)}`,
                                        )}
                                      </span>
                                    ) : null}
                                    {h.costBasis ? (
                                      <span className="tabular-nums">
                                        成本 {maskValue(String(h.costBasis))}
                                      </span>
                                    ) : null}
                                  </div>
                                </div>

                                <div className="w-24 shrink-0 text-right text-xs tabular-nums text-slate-500">
                                  {h.source === 'cash'
                                    ? '—'
                                    : `${maskValue(
                                        h.shares.toLocaleString('zh-CN', {
                                          maximumFractionDigits: 2,
                                        }),
                                      )} ${h.source === 'exchange' ? '股' : '份'}`}
                                </div>

                                <div className="w-24 shrink-0 text-right text-xs">
                                  {h.source === 'cash' ? (
                                    <span className="text-slate-400">
                                      现金余额
                                    </span>
                                  ) : (
                                    <div className="leading-tight">
                                      <span
                                        className={`tabular-nums ${
                                          h.quoteStatus === 'fallback'
                                            ? 'rounded bg-amber-100 px-1 text-amber-700'
                                            : 'text-slate-700'
                                        }`}
                                        title={
                                          h.quoteStatus === 'fallback'
                                            ? h.quoteError
                                              ? `行情拉取失败（${h.quoteError}），沿用旧净值`
                                              : '行情拉取失败，沿用旧净值'
                                            : undefined
                                        }
                                      >
                                        {h.latestPrice.toFixed(4)}
                                      </span>
                                      {h.priceDate && (
                                        <div className="mt-0.5 text-[11px] tabular-nums text-slate-400">
                                          {h.priceDate}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>

                                <div className="w-36 shrink-0 text-right leading-tight">
                                  {h.source === 'cash' || !h.marketMetrics ? (
                                    <span className="text-xs text-slate-300">
                                      —
                                    </span>
                                  ) : (
                                    <>
                                      <div className="text-xs tabular-nums text-slate-600">
                                        {h.marketMetrics.drawdown1yPct !== undefined ? (
                                          <span
                                            className={
                                              drawdownTone(
                                                h.marketMetrics.drawdown1yPct,
                                              ).text
                                            }
                                          >
                                            回撤{' '}
                                            {h.marketMetrics.drawdown1yPct.toFixed(
                                              1,
                                            )}
                                            %
                                          </span>
                                        ) : (
                                          '—'
                                        )}
                                      </div>
                                      <div className="mt-0.5 text-[11px] tabular-nums text-slate-400">
                                        {h.marketMetrics.ret1mPct !== undefined && (
                                          <span>
                                            1M{' '}
                                            {fmtSignedPct(
                                              h.marketMetrics.ret1mPct,
                                              1,
                                            )}
                                          </span>
                                        )}
                                        {h.marketMetrics.ret1mPct !== undefined &&
                                          h.marketMetrics.ret3mPct !== undefined && (
                                            <span className="mx-1 text-slate-300">
                                              ·
                                            </span>
                                          )}
                                        {h.marketMetrics.ret3mPct !== undefined && (
                                          <span>
                                            3M{' '}
                                            {fmtSignedPct(
                                              h.marketMetrics.ret3mPct,
                                              1,
                                            )}
                                          </span>
                                        )}
                                      </div>
                                    </>
                                  )}
                                </div>

                                <div
                                  className="w-28 shrink-0 text-right leading-tight"
                                  title={`占「${sc.name}」${fmtPct(hShare)} · 占总资产 ${fmtPct(totalShare)}`}
                                >
                                  <div className="text-[13px] font-medium tabular-nums text-slate-900">
                                    {maskMoney(fmtMoney(hValue, 2))}
                                  </div>
                                  {value > 0 && (
                                    <div className="mt-0.5 flex items-center justify-end gap-1.5">
                                      <span className="h-1 w-10 overflow-hidden rounded-full bg-slate-200/80">
                                        <span
                                          className="block h-full rounded-full bg-slate-400"
                                          style={{
                                            width: `${Math.min(100, hShare * 100)}%`,
                                          }}
                                        />
                                      </span>
                                      <span className="text-[11px] tabular-nums text-slate-400">
                                        {fmtPct(hShare)}
                                      </span>
                                    </div>
                                  )}
                                </div>

                                <div className="relative flex w-24 shrink-0 items-center justify-end gap-1">
                                  <button
                                    className="shrink-0 whitespace-nowrap rounded px-2 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-200/70 hover:text-slate-900"
                                    onClick={() => onRecordHolding(h.id)}
                                  >
                                    记一笔
                                  </button>
                                  <button
                                    type="button"
                                    className={`rounded p-1 transition ${
                                      openMenuId === h.id
                                        ? 'bg-slate-200/80 text-slate-800'
                                        : 'text-slate-400 hover:bg-slate-200/70 hover:text-slate-700'
                                    }`}
                                    title="更多操作（调整归类 / 删除）"
                                    onClick={() =>
                                      setOpenMenuId((cur) =>
                                        cur === h.id ? null : h.id,
                                      )
                                    }
                                  >
                                    <MoreHorizontal size={14} />
                                  </button>
                                  {openMenuId === h.id && (
                                    <div className="absolute right-0 top-full z-30 mt-1 w-48 rounded-lg border border-slate-200/90 bg-white py-1 shadow-lg">
                                      <div className="px-3 py-1 text-[11px] font-medium text-slate-400">
                                        移动到分类
                                      </div>
                                      <div className="max-h-48 overflow-y-auto">
                                        {data.subCategories
                                          .filter(
                                            (s) => s.id !== h.subCategoryId,
                                          )
                                          .map((s) => (
                                            <button
                                              key={s.id}
                                              type="button"
                                              className="flex w-full items-center px-3 py-1.5 text-left text-xs text-slate-700 transition hover:bg-slate-100"
                                              onClick={() => {
                                                onMoveHolding(h.id, s.id);
                                                setOpenMenuId(null);
                                              }}
                                            >
                                              <span className="truncate">
                                                {s.name}
                                              </span>
                                            </button>
                                          ))}
                                      </div>
                                      <div className="my-1 border-t border-slate-100" />
                                      <button
                                        type="button"
                                        className="flex w-full items-center gap-1.5 px-3 py-1.5 text-left text-xs text-rose-600 transition hover:bg-rose-50"
                                        onClick={() => {
                                          setOpenMenuId(null);
                                          if (
                                            window.confirm(
                                              `删除资产项「${h.name}」？`,
                                            )
                                          )
                                            onDeleteHolding(h.id);
                                        }}
                                      >
                                        <Trash2 size={12} />
                                        删除资产项
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })
                        )}

                        <button
                          className="mt-1 inline-flex items-center gap-1 py-1 text-xs text-slate-400 transition hover:text-slate-700"
                          onClick={() => onAddHolding(sc.id)}
                        >
                          <Plus size={12} />
                          在「{sc.name}」下新增资产项
                        </button>
                      </div>
                    );
                  })()}
                </div>
              );
            })}
          </div>
          );
        })
      )}
    </section>
  );
}
