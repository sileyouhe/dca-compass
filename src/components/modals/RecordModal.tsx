import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import type { Holding, HoldingSource, PortfolioData } from '../../core/types';
import { fmtMoney } from '../../core/format';
import { usePrivacy } from '../../core/privacy';
import { getHoldingValue } from '../../core/rebalance';
import { fetchExchange, fetchFunds } from '../../core/storageBridge';
import { suggestSubCategory } from '../../core/categoryMatcher';
import {
  Field,
  Modal,
  SourceTag,
  btnGhost,
  btnPrimary,
  inputCls,
} from '../ui';

export type RecordPayload =
  | {
      kind: 'delta';
      holdingId: string;
      direction: 'buy' | 'sell';
      amount: number;
      shares?: number;
      note?: string;
    }
  | {
      kind: 'calibrate';
      holdingId: string;
      shares?: number;
      amount?: number;
      costBasis?: number;
      price?: number;
      tag?: string;
      note?: string;
    }
  | {
      kind: 'newExchange';
      code: string;
      name: string;
      price: number;
      priceDate?: string;
      shares: number;
      subCategoryId: string;
    }
  | {
      kind: 'newManualFund';
      code: string;
      name: string;
      price: number;
      priceDate?: string;
      shares: number;
      subCategoryId: string;
    }
  | {
      kind: 'newCash';
      name: string;
      amount: number;
      subCategoryId: string;
    }
  | { kind: 'delete'; holdingId: string }
  | { kind: 'move'; holdingId: string; subCategoryId: string };

type Tab = 'delta' | 'calibrate' | 'new';

function num(s: string): number | undefined {
  const n = parseFloat(s.replace(/[,\s]/g, ''));
  return Number.isFinite(n) ? n : undefined;
}

type SourceGroup = 'exchange' | 'fund' | 'cash';

function getSourceGroup(source: HoldingSource): SourceGroup {
  if (source === 'exchange') return 'exchange';
  if (source === 'cash') return 'cash';
  return 'fund';
}

const GROUP_ORDER: { id: SourceGroup; label: string }[] = [
  { id: 'exchange', label: '场内 ETF / 股票' },
  { id: 'fund', label: '场外基金' },
  { id: 'cash', label: '现金' },
];

type PanelPos = {
  left: number;
  width: number;
  maxHeight: number;
  top?: number;
  bottom?: number;
};

function HoldingPicker({
  data,
  value,
  onChange,
}: {
  data: PortfolioData;
  value: string;
  onChange: (id: string) => void;
}) {
  const { maskMoney, maskValue } = usePrivacy();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<'all' | SourceGroup>('all');
  const [query, setQuery] = useState('');
  const [pos, setPos] = useState<PanelPos | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const updatePos = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > window.innerHeight) {
      setOpen(false);
      return;
    }
    const spaceBelow = window.innerHeight - rect.bottom - 16;
    const spaceAbove = rect.top - 16;
    if (spaceBelow >= 240 || spaceBelow >= spaceAbove) {
      setPos({
        left: rect.left,
        width: rect.width,
        top: rect.bottom + 6,
        maxHeight: Math.min(360, Math.max(180, spaceBelow)),
      });
    } else {
      setPos({
        left: rect.left,
        width: rect.width,
        bottom: window.innerHeight - rect.top + 6,
        maxHeight: Math.min(360, Math.max(180, spaceAbove)),
      });
    }
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    updatePos();
  }, [open, updatePos]);

  useEffect(() => {
    if (!open) return;
    searchInputRef.current?.focus();

    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        panelRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };

    const onScrollOrResize = (e: Event) => {
      if (
        e.type === 'scroll' &&
        e.target instanceof Node &&
        panelRef.current?.contains(e.target)
      ) {
        return;
      }
      updatePos();
    };

    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [open, updatePos]);

  const subNameById = useMemo(
    () => new Map(data.subCategories.map((s) => [s.id, s.name])),
    [data.subCategories],
  );

  const selected = useMemo(
    () => data.holdings.find((h) => h.id === value),
    [data.holdings, value],
  );

  const counts = useMemo(() => {
    const c = { all: data.holdings.length, exchange: 0, fund: 0, cash: 0 };
    for (const h of data.holdings) {
      c[getSourceGroup(h.source)]++;
    }
    return c;
  }, [data.holdings]);

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = data.holdings.filter((h) => {
      if (filter !== 'all' && getSourceGroup(h.source) !== filter) return false;
      if (!q) return true;
      const subName = subNameById.get(h.subCategoryId) ?? '';
      return (
        h.name.toLowerCase().includes(q) ||
        (h.code?.toLowerCase().includes(q) ?? false) ||
        subName.toLowerCase().includes(q)
      );
    });

    const buckets: Record<SourceGroup, { h: Holding; val: number }[]> = {
      exchange: [],
      fund: [],
      cash: [],
    };
    for (const h of list) {
      buckets[getSourceGroup(h.source)].push({ h, val: getHoldingValue(h) });
    }
    for (const g of Object.keys(buckets) as SourceGroup[]) {
      buckets[g].sort((a, b) => b.val - a.val);
    }

    return GROUP_ORDER.map((g) => ({
      ...g,
      items: buckets[g.id],
    })).filter((g) => g.items.length > 0);
  }, [data.holdings, filter, query, subNameById]);

  const showGroupHeaders = filter === 'all' && grouped.length > 1;

  const filterTabs: { id: 'all' | SourceGroup; label: string; count: number }[] = [
    { id: 'all', label: '全部', count: counts.all },
    { id: 'exchange', label: '场内', count: counts.exchange },
    { id: 'fund', label: '场外', count: counts.fund },
    { id: 'cash', label: '现金', count: counts.cash },
  ];

  return (
    <div>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`flex w-full items-center justify-between gap-2 rounded-lg border bg-white px-2.5 py-2 text-left text-sm transition ${
          open
            ? 'border-slate-400 ring-2 ring-slate-200/70'
            : 'border-slate-200 hover:border-slate-300'
        }`}
      >
        {selected ? (
          <>
            <span className="flex min-w-0 items-center gap-2">
              <SourceTag source={selected.source} />
              <span className="truncate font-medium text-slate-800">
                {selected.name}
              </span>
              {selected.code && (
                <span className="shrink-0 font-mono text-xs text-slate-400">
                  {selected.code}
                </span>
              )}
            </span>
            <span className="flex shrink-0 items-center gap-2 text-xs text-slate-400">
              <span className="hidden sm:inline">
                {subNameById.get(selected.subCategoryId) ?? ''}
              </span>
              <span className="font-mono tabular-nums text-slate-600">
                {maskMoney(fmtMoney(getHoldingValue(selected), 0))}
              </span>
              <ChevronDown
                size={15}
                className={`text-slate-400 transition-transform ${
                  open ? 'rotate-180' : ''
                }`}
              />
            </span>
          </>
        ) : (
          <>
            <span className="text-slate-400">点击选择资产项…</span>
            <ChevronDown
              size={15}
              className={`shrink-0 text-slate-400 transition-transform ${
                open ? 'rotate-180' : ''
              }`}
            />
          </>
        )}
      </button>

      {open &&
        pos &&
        createPortal(
          <div
            ref={panelRef}
            style={{
              left: pos.left,
              width: pos.width,
              maxHeight: pos.maxHeight,
              ...(pos.top !== undefined
                ? { top: pos.top }
                : { bottom: pos.bottom }),
            }}
            className="fixed z-[60] flex flex-col overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-xl ring-1 ring-slate-900/5"
          >
            <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-slate-100 bg-slate-50/70 px-2.5 py-2">
              {filterTabs.map((t) => {
                const active = filter === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setFilter(t.id)}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium transition ${
                      active
                        ? 'bg-slate-800 text-white shadow-sm'
                        : 'text-slate-600 hover:bg-slate-200/60'
                    }`}
                  >
                    <span>{t.label}</span>
                    <span
                      className={`tabular-nums text-[11px] ${
                        active ? 'text-slate-300' : 'text-slate-400'
                      }`}
                    >
                      {t.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="relative shrink-0 border-b border-slate-100 px-2.5 py-1.5">
              <Search
                size={14}
                className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索名称、代码或分类…"
                className="w-full rounded-md bg-transparent py-1 pl-6 pr-6 text-xs text-slate-700 outline-none placeholder:text-slate-400"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            <div className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto">
              {grouped.length === 0 ? (
                <div className="flex flex-col items-center gap-2 py-6 text-xs text-slate-400">
                  <span>未找到匹配的资产项</span>
                  {(filter !== 'all' || query) && (
                    <button
                      type="button"
                      onClick={() => {
                        setFilter('all');
                        setQuery('');
                      }}
                      className="rounded-md border border-slate-200 px-2.5 py-1 text-slate-600 hover:bg-slate-50"
                    >
                      重置筛选
                    </button>
                  )}
                </div>
              ) : (
                grouped.map((g) => (
                  <div key={g.id}>
                    {showGroupHeaders && (
                      <div className="sticky top-0 z-10 bg-slate-50/95 px-3 py-1 text-[11px] font-medium text-slate-500 backdrop-blur-sm">
                        {g.label} · {g.items.length}
                      </div>
                    )}
                    <div className="divide-y divide-slate-50">
                      {g.items.map(({ h, val }) => {
                        const isSelected = h.id === value;
                        const subName = subNameById.get(h.subCategoryId) ?? '';
                        const unit = h.source === 'exchange' ? '股' : '份';
                        return (
                          <button
                            key={h.id}
                            type="button"
                            onClick={() => {
                              onChange(h.id);
                              setOpen(false);
                              setQuery('');
                            }}
                            className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition ${
                              isSelected ? 'bg-sky-50/70' : 'hover:bg-slate-50'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <SourceTag source={h.source} />
                                <span className="truncate text-xs font-medium text-slate-800">
                                  {h.name}
                                </span>
                                {h.code && (
                                  <span className="shrink-0 font-mono text-[11px] text-slate-400">
                                    {h.code}
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-400">
                                <span>{subName}</span>
                                {h.source !== 'cash' && (
                                  <span className="tabular-nums">
                                    ·{' '}
                                    {maskValue(
                                      h.shares.toLocaleString('zh-CN'),
                                    )}{' '}
                                    {unit}
                                  </span>
                                )}
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <span className="font-mono text-xs tabular-nums text-slate-600">
                                {maskMoney(fmtMoney(val, 0))}
                              </span>
                              {isSelected && (
                                <Check size={14} className="text-sky-600" />
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

function SubCategoryPicker({
  data,
  value,
  onChange,
}: {
  data: PortfolioData;
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <select
      className={inputCls}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="" disabled>
        选择二级分类…
      </option>
      {data.buckets.map((b) => (
        <optgroup key={b.id} label={b.name}>
          {data.subCategories
            .filter((s) => s.bucketId === b.id)
            .map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
        </optgroup>
      ))}
    </select>
  );
}

export default function RecordModal({
  data,
  initialHoldingId,
  initialTab,
  initialSubCategoryId,
  onSubmit,
  onClose,
}: {
  data: PortfolioData;
  initialHoldingId?: string;
  /** 直接停在指定 Tab（如从二级分类行「+ 新增标的」进入时为 'new'） */
  initialTab?: Tab;
  /** 新增标的 Tab 下预选的二级分类 */
  initialSubCategoryId?: string;
  onSubmit: (p: RecordPayload) => void;
  onClose: () => void;
}) {
  const { hidden, maskMoney, maskValue } = usePrivacy();
  const [tab, setTab] = useState<Tab>(initialTab ?? 'delta');

  /* Tab 1: 记一笔 */
  const [holdingId, setHoldingId] = useState(initialHoldingId ?? '');
  const [direction, setDirection] = useState<'buy' | 'sell'>('buy');
  const [amountStr, setAmountStr] = useState('');
  const [sharesStr, setSharesStr] = useState('');
  const [note, setNote] = useState('');

  /* Tab 2: 校准 */
  const initCalHolding = initialHoldingId
    ? data.holdings.find((x) => x.id === initialHoldingId)
    : undefined;
  const [calHoldingId, setCalHoldingId] = useState(initialHoldingId ?? '');
  const [calShares, setCalShares] = useState(
    initCalHolding && initCalHolding.source !== 'cash'
      ? String(initCalHolding.shares)
      : '',
  );
  const [calAmount, setCalAmount] = useState(
    initCalHolding?.source === 'cash' ? String(initCalHolding.amount ?? 0) : '',
  );
  const [calCost, setCalCost] = useState(
    initCalHolding?.costBasis ? String(initCalHolding.costBasis) : '',
  );
  const [calPrice, setCalPrice] = useState('');
  const [calTag, setCalTag] = useState(initCalHolding?.tag ?? '');

  const selectCalHolding = (id: string) => {
    setCalHoldingId(id);
    const h = data.holdings.find((x) => x.id === id);
    setCalShares(h && h.source !== 'cash' ? String(h.shares) : '');
    setCalAmount(h?.source === 'cash' ? String(h.amount ?? 0) : '');
    setCalCost(h?.costBasis ? String(h.costBasis) : '');
    setCalPrice('');
    setCalTag(h?.tag ?? '');
  };

  /* Tab 3: 新增标的 */
  // 按二级分类所属一级分类是否参与再平衡智能默认类型：不参与（如灵活取用）→ 现金，参与 → 场内
  const [newKind, setNewKind] = useState<
    'exchange' | 'manual_fund' | 'cash'
  >(() => {
    if (initialTab === 'new' && initialSubCategoryId) {
      const sc = data.subCategories.find((s) => s.id === initialSubCategoryId);
      const bucket = sc
        ? data.buckets.find((b) => b.id === sc.bucketId)
        : undefined;
      return bucket && bucket.includeInRebalance === false
        ? 'cash'
        : 'exchange';
    }
    return 'exchange';
  });
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newPriceDate, setNewPriceDate] = useState('');
  const [newShares, setNewShares] = useState('');
  const [newAmount, setNewAmount] = useState('');
  const [newSub, setNewSub] = useState(
    initialTab === 'new' ? (initialSubCategoryId ?? '') : '',
  );
  const [quoteBusy, setQuoteBusy] = useState(false);
  const [quoteMsg, setQuoteMsg] = useState('');

  const holding: Holding | undefined = data.holdings.find(
    (h) => h.id === holdingId,
  );
  const calHolding: Holding | undefined = data.holdings.find(
    (h) => h.id === calHoldingId,
  );

  const amount = num(amountStr) ?? 0;
  const sharesInput = num(sharesStr) ?? 0;
  const canSubmitDelta = Boolean(
    holding &&
      (holding.source === 'cash' || holding.source === 'e_account'
        ? amount > 0
        : sharesInput > 0),
  );

  const submitDelta = () => {
    if (!holding) return;
    if (holding.source === 'cash' || holding.source === 'e_account') {
      if (amount <= 0) return;
      onSubmit({
        kind: 'delta',
        holdingId: holding.id,
        direction,
        amount,
        note: note || undefined,
      });
    } else {
      const shares = sharesInput;
      if (shares <= 0) return;
      onSubmit({
        kind: 'delta',
        holdingId: holding.id,
        direction,
        amount: shares * holding.latestPrice,
        shares,
        note: note || undefined,
      });
    }
  };

  const submitCalibrate = () => {
    if (!calHolding) return;
    const payload: RecordPayload = {
      kind: 'calibrate',
      holdingId: calHolding.id,
      shares: calShares ? num(calShares) : undefined,
      amount: calAmount ? num(calAmount) : undefined,
      costBasis: calCost ? num(calCost) : undefined,
      price: calPrice ? num(calPrice) : undefined,
      tag: calTag,
    };
    onSubmit(payload);
  };

  // 查行情拿到名称后，仅在尚未选择二级分类时自动预匹配（尊重用户预选，不覆盖）
  const autoMatchSubCategory = (name: string | undefined): string => {
    if (!name || newSub) return '';
    const hit = suggestSubCategory(name, data.subCategories);
    if (!hit) return '';
    setNewSub(hit);
    const scName = data.subCategories.find((s) => s.id === hit)?.name;
    return `（已自动匹配分类：${scName ?? hit}）`;
  };

  const lookupQuote = async () => {
    const code = newCode.trim();
    if (!code) return;
    setQuoteBusy(true);
    setQuoteMsg('');
    try {
      if (newKind === 'manual_fund') {
        const [r] = await fetchFunds([code]);
        if (r?.ok && r.nav !== undefined) {
          if (r.name) setNewName(r.name);
          setNewPrice(String(r.nav));
          if (r.navDate) setNewPriceDate(r.navDate);
          setQuoteMsg(
            `已获取：${r.name ?? ''} 净值 ${r.nav}${
              r.navDate ? `（${r.navDate}）` : ''
            }${autoMatchSubCategory(r.name)}`,
          );
        } else {
          setQuoteMsg(
            `未获取到净值${r?.error ? `：${r.error}` : ''}，请手动填写`,
          );
        }
      } else {
        const [r] = await fetchExchange([code]);
        if (r?.ok && r.price) {
          if (r.name) setNewName(r.name);
          setNewPrice(String(r.price));
          if (r.date) setNewPriceDate(r.date);
          setQuoteMsg(
            `已获取：${r.name ?? ''} 最新价 ${r.price}${autoMatchSubCategory(
              r.name,
            )}`,
          );
        } else {
          setQuoteMsg(
            `未获取到行情${r?.error ? `：${r.error}` : ''}，请手动填写`,
          );
        }
      }
    } catch (e) {
      setQuoteMsg(`查询失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setQuoteBusy(false);
    }
  };

  const submitNew = () => {
    if (newKind === 'exchange' || newKind === 'manual_fund') {
      const price = num(newPrice) ?? 0;
      const shares = num(newShares) ?? 0;
      if (!newCode.trim() || !newName.trim() || price <= 0 || shares <= 0 || !newSub)
        return;
      onSubmit({
        kind: newKind === 'manual_fund' ? 'newManualFund' : 'newExchange',
        code: newCode.trim(),
        name: newName.trim(),
        price,
        priceDate: newPriceDate || undefined,
        shares,
        subCategoryId: newSub,
      });
    } else {
      const amt = num(newAmount) ?? 0;
      if (!newName.trim() || amt <= 0 || !newSub) return;
      onSubmit({
        kind: 'newCash',
        name: newName.trim(),
        amount: amt,
        subCategoryId: newSub,
      });
    }
  };

  const tabs: { id: Tab; label: string }[] = [
    { id: 'delta', label: '记一笔（+/- 增量）' },
    { id: 'calibrate', label: '直接校准' },
    { id: 'new', label: '新增资产项' },
  ];

  return (
    <Modal title="记一笔 / 改持仓" onClose={onClose}>
      <div className="mb-4 flex gap-1 rounded-xl bg-slate-100 p-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            className={`flex-1 rounded-lg px-2 py-1.5 text-xs font-medium transition ${
              tab === t.id
                ? 'bg-white text-slate-800 shadow-sm'
                : 'text-slate-500 hover:text-slate-700'
            }`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'delta' && (
        <div className="space-y-4">
          <div className="block">
            <span className="mb-1 block text-xs font-medium text-slate-500">
              选择资产项
            </span>
            <HoldingPicker
              data={data}
              value={holdingId}
              onChange={(id) => {
                setHoldingId(id);
                setSharesStr('');
                setAmountStr('');
              }}
            />
          </div>
          {holding && (
            <>
              <div className="flex gap-2">
                {(['buy', 'sell'] as const).map((d) => (
                  <button
                    key={d}
                    className={`flex-1 rounded-xl border px-3 py-2 text-sm font-medium ${
                      direction === d
                        ? d === 'buy'
                          ? 'border-rose-300 bg-rose-50 text-rose-700'
                          : 'border-emerald-300 bg-emerald-50 text-emerald-700'
                        : 'border-slate-200 text-slate-500'
                    }`}
                    onClick={() => setDirection(d)}
                  >
                    {d === 'buy' ? '买入 / 转入' : '卖出 / 转出'}
                  </button>
                ))}
              </div>

              {(holding.source === 'exchange' ||
                holding.source === 'manual_fund') && (() => {
                const unit = holding.source === 'exchange' ? '股' : '份';
                const afterShares =
                  direction === 'buy'
                    ? holding.shares + sharesInput
                    : Math.max(0, holding.shares - sharesInput);
                const hint =
                  sharesInput > 0
                    ? `当前 ${maskValue(holding.shares.toLocaleString('zh-CN'))} ${unit} → 变动后 ${maskValue(afterShares.toLocaleString('zh-CN'))} ${unit}（按最新价 ${holding.latestPrice.toFixed(3)} 约合 ${maskMoney(fmtMoney(sharesInput * holding.latestPrice, 0))}）`
                    : `当前持有 ${maskValue(holding.shares.toLocaleString('zh-CN'))} ${unit} · 最新价 ${holding.latestPrice.toFixed(3)}`;
                return (
                  <div>
                    <Field
                      label={
                        holding.source === 'exchange'
                          ? '成交股数（股 / 份）'
                          : '变动份额'
                      }
                      hint={hint}
                    >
                      <input
                        className={inputCls}
                        inputMode="decimal"
                        value={sharesStr}
                        onChange={(e) => setSharesStr(e.target.value)}
                        placeholder={
                          holding.source === 'exchange'
                            ? '输入成交数量，如 1000'
                            : '输入变动份额，如 500'
                        }
                      />
                    </Field>
                    <p className="mt-1.5 text-xs text-slate-400">
                      不知道变动{unit}？可直接切到「
                      <button
                        type="button"
                        onClick={() => {
                          selectCalHolding(holding.id);
                          setTab('calibrate');
                        }}
                        className="text-sky-600 underline underline-offset-2 hover:text-sky-700"
                      >
                        直接校准
                      </button>
                      」填最新总{unit}
                    </p>
                  </div>
                );
              })()}

              {holding.source === 'cash' && (
                <Field label="增减金额（元）">
                  <input
                    className={inputCls}
                    inputMode="decimal"
                    value={amountStr}
                    onChange={(e) => setAmountStr(e.target.value)}
                    placeholder="如 3000"
                  />
                </Field>
              )}

              {holding.source === 'e_account' && (
                <Field
                  label="当月新增 / 减少金额（元）"
                  hint="计入当月待对账增量，下次导入 E 账户表格时自动以官方份额覆盖"
                >
                  <input
                    className={inputCls}
                    inputMode="decimal"
                    value={amountStr}
                    onChange={(e) => setAmountStr(e.target.value)}
                    placeholder="如 1000"
                  />
                </Field>
              )}

              <Field label="备注（可选）">
                <input
                  className={inputCls}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="如 月定投"
                />
              </Field>
              <button
                className={btnPrimary}
                onClick={submitDelta}
                disabled={!canSubmitDelta}
              >
                确认{direction === 'buy' ? '买入' : '卖出'}
              </button>
            </>
          )}
          {data.holdings.length === 0 && (
            <p className="text-sm text-slate-400">
              还没有资产项 — 先在「新增资产项」页添加，或导入 E 账户。
            </p>
          )}
        </div>
      )}

      {tab === 'calibrate' && (
        <div className="space-y-4">
          <div className="block">
            <span className="mb-1 block text-xs font-medium text-slate-500">
              选择资产项
            </span>
            <HoldingPicker
              data={data}
              value={calHoldingId}
              onChange={selectCalHolding}
            />
          </div>
          {calHolding && (
            <>
              {calHolding.source === 'cash' ? (
                <Field label="当前余额（元）">
                  <input
                    type={hidden ? 'password' : 'text'}
                    className={inputCls}
                    inputMode="decimal"
                    value={calAmount}
                    onChange={(e) => setCalAmount(e.target.value)}
                  />
                </Field>
              ) : (
                <Field
                  label="最新总份额 / 股数"
                  hint={`当前 ${maskValue(calHolding.shares.toLocaleString('zh-CN'))}，盘点对账时直接填总数`}
                >
                  <input
                    type={hidden ? 'password' : 'text'}
                    className={inputCls}
                    inputMode="decimal"
                    value={calShares}
                    onChange={(e) => setCalShares(e.target.value)}
                  />
                </Field>
              )}
              <Field label="手动修正最新价（可选）">
                <input
                  className={inputCls}
                  inputMode="decimal"
                  value={calPrice}
                  onChange={(e) => setCalPrice(e.target.value)}
                  placeholder={String(calHolding.latestPrice)}
                />
              </Field>
              <Field label="成本价（可选）">
                <input
                  type={hidden ? 'password' : 'text'}
                  className={inputCls}
                  inputMode="decimal"
                  value={calCost}
                  onChange={(e) => setCalCost(e.target.value)}
                  placeholder="仅作参考"
                />
              </Field>
              <Field
                label="子标签（可选，用于类内细分统计）"
                hint="用于同一个二级分类内按主题汇总占比，留空按名称自动识别"
              >
                <input
                  className={inputCls}
                  value={calTag}
                  onChange={(e) => setCalTag(e.target.value)}
                  placeholder="留空按名称自动识别，如 标普500 / 纳斯达克"
                />
              </Field>
              <button className={btnPrimary} onClick={submitCalibrate}>
                确认校准
              </button>
            </>
          )}
        </div>
      )}

      {tab === 'new' && (
        <div className="space-y-4">
          <div className="flex gap-2">
            {(
              [
                { id: 'exchange', label: '场内 ETF / 股票' },
                { id: 'manual_fund', label: '场外基金' },
                { id: 'cash', label: '现金项' },
              ] as const
            ).map((k) => (
              <button
                key={k.id}
                className={`flex-1 rounded-xl border px-3 py-2 text-sm font-medium ${
                  newKind === k.id
                    ? 'border-sky-300 bg-sky-50 text-sky-700'
                    : 'border-slate-200 text-slate-500'
                }`}
                onClick={() => setNewKind(k.id)}
              >
                {k.label}
              </button>
            ))}
          </div>

          {newKind !== 'cash' ? (
            <>
              <Field
                label={newKind === 'manual_fund' ? '基金代码' : '代码'}
                hint={
                  newKind === 'manual_fund'
                    ? '6 位场外基金代码，查行情自动带出名称与最新净值'
                    : '支持 6 位代码（自动判断沪深北），也可带 sh/sz/bj 前缀'
                }
              >
                <div className="flex gap-2">
                  <input
                    className={inputCls}
                    value={newCode}
                    onChange={(e) => setNewCode(e.target.value)}
                    placeholder={
                      newKind === 'manual_fund' ? '如 000001' : '如 510300'
                    }
                  />
                  <button
                    className={btnGhost}
                    onClick={lookupQuote}
                    disabled={quoteBusy || !newCode.trim()}
                  >
                    {quoteBusy ? '查询中…' : '查行情'}
                  </button>
                </div>
              </Field>
              {quoteMsg && (
                <p className="text-xs text-slate-500">{quoteMsg}</p>
              )}
              <Field label="名称">
                <input
                  className={inputCls}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="查行情可自动带出"
                />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field
                  label={newKind === 'manual_fund' ? '最新净值' : '最新价'}
                >
                  <input
                    className={inputCls}
                    inputMode="decimal"
                    value={newPrice}
                    onChange={(e) => setNewPrice(e.target.value)}
                  />
                </Field>
                <Field
                  label={newKind === 'manual_fund' ? '持有份额' : '持有股数'}
                  hint={
                    newKind === 'manual_fund'
                      ? '如仅知金额：份额 ≈ 金额 ÷ 最新净值'
                      : undefined
                  }
                >
                  <input
                    className={inputCls}
                    inputMode="decimal"
                    value={newShares}
                    onChange={(e) => setNewShares(e.target.value)}
                  />
                </Field>
              </div>
            </>
          ) : (
            <>
              <Field label="名称" hint="如 余额宝 / 活期存款">
                <input
                  className={inputCls}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                />
              </Field>
              <Field label="当前余额（元）">
                <input
                  className={inputCls}
                  inputMode="decimal"
                  value={newAmount}
                  onChange={(e) => setNewAmount(e.target.value)}
                  placeholder="如 20000"
                />
              </Field>
            </>
          )}

          <Field label="归入二级分类">
            <SubCategoryPicker data={data} value={newSub} onChange={setNewSub} />
          </Field>
          {newKind !== 'cash' && num(newPrice) && num(newShares) ? (
            <p className="text-xs text-slate-400">
              市值约{' '}
              {maskMoney(fmtMoney((num(newPrice) ?? 0) * (num(newShares) ?? 0), 2))}
            </p>
          ) : null}
          <button className={btnPrimary} onClick={submitNew}>
            新增资产项
          </button>
        </div>
      )}
    </Modal>
  );
}
