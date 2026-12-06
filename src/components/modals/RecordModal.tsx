import { useMemo, useState } from 'react';
import type { Holding, PortfolioData } from '../../core/types';
import { fmtMoney } from '../../core/format';
import { fetchExchange, fetchFunds } from '../../core/storageBridge';
import { suggestSubCategory } from '../../core/categoryMatcher';
import { Field, Modal, btnGhost, btnPrimary, inputCls } from '../ui';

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

function HoldingPicker({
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
        选择标的…
      </option>
      {data.buckets.map((b) => (
        <optgroup key={b.id} label={b.name}>
          {data.subCategories
            .filter((s) => s.bucketId === b.id)
            .flatMap((s) =>
              data.holdings
                .filter((h) => h.subCategoryId === s.id)
                .map((h) => (
                  <option key={h.id} value={h.id}>
                    {s.name} · {h.name}
                  </option>
                )),
            )}
        </optgroup>
      ))}
    </select>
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
  const [tab, setTab] = useState<Tab>(initialTab ?? 'delta');

  /* Tab 1: 记一笔 */
  const [holdingId, setHoldingId] = useState(initialHoldingId ?? '');
  const [direction, setDirection] = useState<'buy' | 'sell'>('buy');
  const [amountStr, setAmountStr] = useState('');
  const [sharesStr, setSharesStr] = useState('');
  const [sharesTouched, setSharesTouched] = useState(false);
  const [note, setNote] = useState('');

  /* Tab 2: 校准 */
  const [calHoldingId, setCalHoldingId] = useState(initialHoldingId ?? '');
  const [calShares, setCalShares] = useState('');
  const [calAmount, setCalAmount] = useState('');
  const [calCost, setCalCost] = useState('');
  const [calPrice, setCalPrice] = useState('');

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

  // 场内 / 场外基金标的：按投入金额自动估算份额（用户可再微调）
  const amount = num(amountStr) ?? 0;
  const estimatedShares = useMemo(() => {
    if (
      (holding?.source === 'exchange' || holding?.source === 'manual_fund') &&
      holding.latestPrice > 0 &&
      amount > 0
    ) {
      return Math.floor(amount / holding.latestPrice);
    }
    return undefined;
  }, [holding, amount]);
  const effectiveShares = sharesTouched ? num(sharesStr) : estimatedShares;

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
      const shares = effectiveShares ?? 0;
      if (shares <= 0) return;
      onSubmit({
        kind: 'delta',
        holdingId: holding.id,
        direction,
        amount: amount > 0 ? amount : shares * holding.latestPrice,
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
    { id: 'new', label: '新增标的' },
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
          <Field label="选择标的">
            <HoldingPicker
              data={data}
              value={holdingId}
              onChange={setHoldingId}
            />
          </Field>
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
                holding.source === 'manual_fund') && (
                <>
                  <Field
                    label="投入金额（元）"
                    hint={`可按当前最新${
                      holding.source === 'exchange' ? '价' : '净值'
                    }自动估算${
                      holding.source === 'exchange' ? '股数' : '份额'
                    }，估算结果可在下方微调`}
                  >
                    <input
                      className={inputCls}
                      inputMode="decimal"
                      value={amountStr}
                      onChange={(e) => setAmountStr(e.target.value)}
                      placeholder="如 5000"
                    />
                  </Field>
                  <Field
                    label={holding.source === 'exchange' ? '股数' : '份额'}
                    hint={`最新价 ${holding.latestPrice.toFixed(3)}${
                      estimatedShares !== undefined && !sharesTouched
                        ? ` · 已自动估算 ${estimatedShares} ${
                            holding.source === 'exchange' ? '股' : '份'
                          }`
                        : ''
                    }`}
                  >
                    <input
                      className={inputCls}
                      inputMode="decimal"
                      value={sharesTouched ? sharesStr : (estimatedShares ?? '')}
                      onChange={(e) => {
                        setSharesTouched(true);
                        setSharesStr(e.target.value);
                      }}
                      placeholder="输入股数"
                    />
                  </Field>
                </>
              )}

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
              <button className={btnPrimary} onClick={submitDelta}>
                确认{direction === 'buy' ? '买入' : '卖出'}
              </button>
            </>
          )}
          {data.holdings.length === 0 && (
            <p className="text-sm text-slate-400">
              还没有标的 — 先在「新增标的」页添加，或导入 E 账户。
            </p>
          )}
        </div>
      )}

      {tab === 'calibrate' && (
        <div className="space-y-4">
          <Field label="选择标的">
            <HoldingPicker
              data={data}
              value={calHoldingId}
              onChange={(id) => {
                setCalHoldingId(id);
                const h = data.holdings.find((x) => x.id === id);
                setCalShares(h && h.source !== 'cash' ? String(h.shares) : '');
                setCalAmount(
                  h?.source === 'cash' ? String(h.amount ?? 0) : '',
                );
                setCalCost(h?.costBasis ? String(h.costBasis) : '');
                setCalPrice('');
              }}
            />
          </Field>
          {calHolding && (
            <>
              {calHolding.source === 'cash' ? (
                <Field label="当前余额（元）">
                  <input
                    className={inputCls}
                    inputMode="decimal"
                    value={calAmount}
                    onChange={(e) => setCalAmount(e.target.value)}
                  />
                </Field>
              ) : (
                <Field
                  label="最新总份额 / 股数"
                  hint={`当前 ${calHolding.shares.toLocaleString('zh-CN')}，盘点对账时直接填总数`}
                >
                  <input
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
                  className={inputCls}
                  inputMode="decimal"
                  value={calCost}
                  onChange={(e) => setCalCost(e.target.value)}
                  placeholder="仅作参考"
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
              市值约 {fmtMoney((num(newPrice) ?? 0) * (num(newShares) ?? 0), 2)}
            </p>
          ) : null}
          <button className={btnPrimary} onClick={submitNew}>
            新增标的
          </button>
        </div>
      )}
    </Modal>
  );
}
