import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { BucketId, PortfolioData } from '../../core/types';
import { newId } from '../../core/defaults';
import { Field, Modal, btnGhost, inputBaseCls, inputCls } from '../ui';

/** 分类与目标弹窗：管理一级分类（三笔钱可自定义增删改）与二级分类 / 目标比例 / 偏离阈值 */
export default function CategoriesModal({
  data,
  onChange,
  onClose,
}: {
  data: PortfolioData;
  onChange: (d: PortfolioData) => void;
  onClose: () => void;
}) {
  const [newNames, setNewNames] = useState<Partial<Record<BucketId, string>>>({});
  const [newBucketName, setNewBucketName] = useState('');
  const [newBucketRebalance, setNewBucketRebalance] = useState(true);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const includedBucketIds = new Set(
    data.buckets.filter((b) => b.includeInRebalance).map((b) => b.id),
  );
  const targetSum = data.subCategories
    .filter((s) => includedBucketIds.has(s.bucketId))
    .reduce((s, sc) => s + sc.targetRatio, 0);
  const sumOk = Math.abs(targetSum - 1) < 0.005;

  const update = (patch: Partial<PortfolioData>) =>
    onChange({ ...data, ...patch });

  /* ------------------------------ 二级分类 ------------------------------ */

  const setRatio = (id: string, pct: number) =>
    update({
      subCategories: data.subCategories.map((s) =>
        s.id === id ? { ...s, targetRatio: Math.max(0, pct) / 100 } : s,
      ),
    });

  const rename = (id: string, name: string) =>
    update({
      subCategories: data.subCategories.map((s) =>
        s.id === id ? { ...s, name } : s,
      ),
    });

  const removeSub = (id: string) => {
    const hasHoldings = data.holdings.some((h) => h.subCategoryId === id);
    if (
      hasHoldings &&
      !window.confirm('该分类下仍有资产项，删除后资产项一并移除，确认？')
    )
      return;
    update({
      subCategories: data.subCategories.filter((s) => s.id !== id),
      holdings: data.holdings.filter((h) => h.subCategoryId !== id),
    });
  };

  const addSub = (bucketId: BucketId) => {
    const name = (newNames[bucketId] ?? '').trim();
    if (!name) return;
    const order = Math.max(0, ...data.subCategories.map((s) => s.order)) + 1;
    update({
      subCategories: [
        ...data.subCategories,
        { id: newId('sc'), bucketId, name, targetRatio: 0, order },
      ],
    });
    setNewNames((p) => ({ ...p, [bucketId]: '' }));
  };

  /* ------------------------------ 一级分类 ------------------------------ */

  const renameBucket = (id: BucketId, name: string) =>
    update({
      buckets: data.buckets.map((b) => (b.id === id ? { ...b, name } : b)),
    });

  const toggleBucket = (bucketId: BucketId) =>
    update({
      buckets: data.buckets.map((b) =>
        b.id === bucketId
          ? { ...b, includeInRebalance: !b.includeInRebalance }
          : b,
      ),
    });

  /** 可删除条件：至少保留 1 个一级分类，且旗下所有二级分类都无持仓 */
  const bucketHasHoldings = (bucketId: BucketId) => {
    const subIds = new Set(
      data.subCategories.filter((s) => s.bucketId === bucketId).map((s) => s.id),
    );
    return data.holdings.some((h) => subIds.has(h.subCategoryId));
  };

  const removeBucket = (bucketId: BucketId, name: string) => {
    if (data.buckets.length <= 1 || bucketHasHoldings(bucketId)) return;
    const emptySubs = data.subCategories.filter(
      (s) => s.bucketId === bucketId,
    ).length;
    if (
      emptySubs > 0 &&
      !window.confirm(
        `「${name}」下有 ${emptySubs} 个二级分类（均无持仓），删除一级分类将一并删除它们，确认？`,
      )
    )
      return;
    update({
      buckets: data.buckets.filter((b) => b.id !== bucketId),
      subCategories: data.subCategories.filter((s) => s.bucketId !== bucketId),
    });
  };

  const addBucket = () => {
    const name = newBucketName.trim();
    if (!name) return;
    const order = Math.max(0, ...data.buckets.map((b) => b.order)) + 1;
    update({
      buckets: [
        ...data.buckets,
        {
          id: newId('b'),
          name,
          includeInRebalance: newBucketRebalance,
          order,
        },
      ],
    });
    setNewBucketName('');
    setNewBucketRebalance(true);
  };

  const buckets = [...data.buckets].sort((a, b) => a.order - b.order);

  return (
    <Modal title="分类与目标" onClose={onClose} wide>
      <div
        className={`mb-4 rounded-xl px-4 py-2.5 text-sm ${
          sumOk
            ? 'bg-emerald-50 text-emerald-700'
            : 'bg-amber-50 text-amber-700'
        }`}
      >
        参与再平衡的目标比例合计：
        <b>{(targetSum * 100).toFixed(1)}%</b>
        {sumOk ? ' ✓ 已为 100%' : ' — 请调整至 100%'}
      </div>

      <div className="space-y-5">
        {buckets.map((b) => {
          const hasHoldings = bucketHasHoldings(b.id);
          const canDelete = data.buckets.length > 1 && !hasHoldings;
          const deleteTip = hasHoldings
            ? '请先移除该分类下的持仓'
            : data.buckets.length <= 1
              ? '至少保留一个一级分类'
              : '删除该一级分类';
          return (
            <div key={b.id}>
              <div className="mb-2 flex items-center gap-3">
                <input
                  className={`${inputBaseCls} w-40 !py-1 text-sm font-bold`}
                  value={b.name}
                  onChange={(e) => renameBucket(b.id, e.target.value)}
                />
                <button
                  type="button"
                  role="switch"
                  aria-checked={b.includeInRebalance}
                  onClick={() => toggleBucket(b.id)}
                  className="group/sw inline-flex items-center gap-2 rounded-md px-1.5 py-0.5 transition hover:bg-slate-100"
                >
                  <span
                    className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                      b.includeInRebalance
                        ? 'bg-slate-800 group-hover/sw:bg-slate-900'
                        : 'bg-slate-300/90 group-hover/sw:bg-slate-400/90'
                    }`}
                  >
                    <span
                      className={`inline-block h-3 w-3 rounded-full bg-white shadow-sm transition-transform ${
                        b.includeInRebalance
                          ? 'translate-x-3.5'
                          : 'translate-x-0.5'
                      }`}
                    />
                  </span>
                  <span
                    className={`text-xs transition-colors ${
                      b.includeInRebalance
                        ? 'font-medium text-slate-700'
                        : 'text-slate-400'
                    }`}
                  >
                    参与再平衡
                  </span>
                </button>
                <button
                  className="ml-auto rounded-lg p-1.5 text-slate-300 enabled:hover:bg-rose-50 enabled:hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-40"
                  disabled={!canDelete}
                  title={deleteTip}
                  onClick={() => removeBucket(b.id, b.name)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
              <div className="space-y-1.5">
                {data.subCategories
                  .filter((s) => s.bucketId === b.id)
                  .sort((a, c) => a.order - c.order)
                  .map((s) => (
                    <div key={s.id} className="flex items-center gap-2">
                      <input
                        className={`${inputBaseCls} flex-1 !py-1.5`}
                        value={s.name}
                        onChange={(e) => rename(s.id, e.target.value)}
                      />
                      <div className="flex w-36 items-center gap-1">
                        <input
                          className={`${inputCls} !py-1.5 text-right tabular-nums`}
                          inputMode="decimal"
                          disabled={!b.includeInRebalance}
                          value={(s.targetRatio * 100).toString()}
                          onChange={(e) => {
                            const n = parseFloat(e.target.value);
                            if (Number.isFinite(n)) setRatio(s.id, n);
                            else if (e.target.value === '') setRatio(s.id, 0);
                          }}
                        />
                        <span className="text-xs text-slate-400">%</span>
                      </div>
                      <button
                        className="rounded-lg p-1.5 text-slate-300 hover:bg-rose-50 hover:text-rose-600"
                        onClick={() => removeSub(s.id)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                <div className="flex items-center gap-2">
                  <input
                    className={`${inputBaseCls} flex-1 !py-1.5`}
                    placeholder="新增二级分类名称…"
                    value={newNames[b.id] ?? ''}
                    onChange={(e) =>
                      setNewNames((p) => ({ ...p, [b.id]: e.target.value }))
                    }
                    onKeyDown={(e) => e.key === 'Enter' && addSub(b.id)}
                  />
                  <button className={btnGhost} onClick={() => addSub(b.id)}>
                    <Plus size={14} />
                    添加
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* 新增一级分类 */}
      <div className="mt-5 flex items-center gap-3 rounded-xl border border-dashed border-slate-300 px-4 py-3">
        <input
          className={`${inputBaseCls} w-52 !py-1.5`}
          placeholder="新一级分类名称，如 买房储蓄"
          value={newBucketName}
          onChange={(e) => setNewBucketName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && addBucket()}
        />
        <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-500">
          <input
            type="checkbox"
            className="accent-sky-600"
            checked={newBucketRebalance}
            onChange={(e) => setNewBucketRebalance(e.target.checked)}
          />
          参与再平衡
        </label>
        <button
          className={btnGhost}
          onClick={addBucket}
          disabled={!newBucketName.trim()}
        >
          <Plus size={14} />
          新增一级分类
        </button>
      </div>

      <button
        className="mt-5 text-xs text-slate-400 underline underline-offset-2 hover:text-slate-600"
        onClick={() => setShowAdvanced((v) => !v)}
      >
        {showAdvanced ? '收起偏离阈值设置' : '偏离阈值设置（默认 ±10% / ±50%）'}
      </button>
      {showAdvanced && (
        <div className="mt-3 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-4">
          <Field
            label="绝对偏离阈值（百分点）"
            hint="如 10 表示目标 ±10 个百分点"
          >
            <input
              className={inputCls}
              inputMode="decimal"
              value={(data.rebalanceConfig.absThreshold * 100).toString()}
              onChange={(e) => {
                const n = parseFloat(e.target.value);
                if (Number.isFinite(n))
                  update({
                    rebalanceConfig: {
                      ...data.rebalanceConfig,
                      absThreshold: Math.max(0, n) / 100,
                    },
                  });
              }}
            />
          </Field>
          <Field
            label="相对偏离阈值（%）"
            hint="如 50 表示目标值的 ±50%，与绝对阈值取更窄者"
          >
            <input
              className={inputCls}
              inputMode="decimal"
              value={(data.rebalanceConfig.relThreshold * 100).toString()}
              onChange={(e) => {
                const n = parseFloat(e.target.value);
                if (Number.isFinite(n))
                  update({
                    rebalanceConfig: {
                      ...data.rebalanceConfig,
                      relThreshold: Math.max(0, n) / 100,
                    },
                  });
              }}
            />
          </Field>
        </div>
      )}
    </Modal>
  );
}
