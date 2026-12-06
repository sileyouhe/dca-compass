import { useMemo, useState } from 'react';
import type { PortfolioData } from '../../core/types';
import type { EAccountRow } from '../../core/eAccountParser';
import { IGNORED_CATEGORY_ID } from '../../core/importService';
import { suggestSubCategory } from '../../core/categoryMatcher';
import { fmtMoney } from '../../core/format';
import { usePrivacy } from '../../core/privacy';
import { Badge, Modal, btnGhost, btnPrimary, inputBaseCls } from '../ui';

/** 市值低于 1 元的视为零头残渣基金，可一键忽略 */
const TINY_FUND_THRESHOLD = 1;

type RowState = 'unselected' | 'smart' | 'manual' | 'ignored';

const ROW_STYLE: Record<
  RowState,
  { row: string; select: string }
> = {
  unselected: {
    row: 'border-amber-300 border-l-4 border-l-amber-400 bg-amber-50/40',
    select: '!border-amber-300',
  },
  smart: {
    row: 'border-sky-200 border-l-4 border-l-sky-400 bg-sky-50/40',
    select: '!border-sky-300',
  },
  manual: {
    row: 'border-emerald-200 border-l-4 border-l-emerald-500 bg-emerald-50/40',
    select: '!border-emerald-300',
  },
  ignored: {
    row: 'border-dashed border-slate-200 bg-slate-50/70 opacity-70',
    select: '',
  },
};

function StateBadge({ state }: { state: RowState }) {
  if (state === 'unselected') return <Badge tone="yellow">待选择</Badge>;
  if (state === 'smart') return <Badge tone="blue">智能匹配</Badge>;
  if (state === 'manual') return <Badge tone="green">✓ 已选</Badge>;
  return <Badge tone="gray">已忽略</Badge>;
}

/** 陌生基金归类弹窗：导入 E 账户后，为未记住的基金代码选择二级分类并永久记住 */
export default function ClassifyModal({
  data,
  unknownFunds,
  fileName,
  onConfirm,
  onClose,
}: {
  data: PortfolioData;
  unknownFunds: EAccountRow[];
  fileName: string;
  onConfirm: (assignments: Record<string, string>) => void;
  onClose: () => void;
}) {
  const { maskMoney } = usePrivacy();
  // 仅初始化一次：智能预填 + 排序（用户改选时行不跳动）
  const initial = useMemo(() => {
    const pre: Record<string, string> = {};
    const matched = new Set<string>();
    for (const f of unknownFunds) {
      const s = suggestSubCategory(f.name, data.subCategories);
      if (s) {
        pre[f.code] = s;
        matched.add(f.code);
      }
    }
    const rank = (f: EAccountRow) =>
      f.value < TINY_FUND_THRESHOLD ? 2 : matched.has(f.code) ? 1 : 0;
    const ordered = [...unknownFunds].sort((a, b) => rank(a) - rank(b));
    return { pre, matched, ordered };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [assign, setAssign] = useState<Record<string, string>>(initial.pre);
  const [autoMatched, setAutoMatched] = useState<Set<string>>(initial.matched);

  const assignedCount = unknownFunds.filter((f) => assign[f.code]).length;
  const allAssigned = assignedCount === unknownFunds.length;

  // 市值 < ¥1 的零头残渣基金（真实 E 账户表中清仓后常见）
  const tinyFunds = unknownFunds.filter((f) => f.value < TINY_FUND_THRESHOLD);
  const unhandledTiny = tinyFunds.filter(
    (f) => assign[f.code] !== IGNORED_CATEGORY_ID,
  );

  const changeAssign = (code: string, value: string) => {
    setAssign((p) => ({ ...p, [code]: value }));
    // 用户手动改选后脱离「智能预匹配」状态
    setAutoMatched((p) => {
      if (!p.has(code)) return p;
      const next = new Set(p);
      next.delete(code);
      return next;
    });
  };

  const ignoreTiny = () =>
    setAssign((p) => {
      const next = { ...p };
      for (const f of tinyFunds) next[f.code] = IGNORED_CATEGORY_ID;
      return next;
    });

  const stateOf = (f: EAccountRow): RowState => {
    const v = assign[f.code];
    if (v === IGNORED_CATEGORY_ID) return 'ignored';
    if (v && autoMatched.has(f.code)) return 'smart';
    if (v) return 'manual';
    return 'unselected';
  };

  const pendingCount = unknownFunds.length - assignedCount;

  return (
    <Modal
      title="为新基金选择分类"
      onClose={onClose}
      wide
      footer={
        <div className="flex items-center gap-3">
          <span className="text-xs tabular-nums text-slate-400">
            已处理 {assignedCount} / {unknownFunds.length}
          </span>
          <div className="ml-auto flex gap-2">
            <button className={btnGhost} onClick={onClose}>
              取消
            </button>
            <button
              className={btnPrimary}
              disabled={!allAssigned}
              onClick={() => onConfirm(assign)}
            >
              确认归类并导入
            </button>
          </div>
        </div>
      }
    >
      <p className="mb-4 text-sm text-slate-500">
        「{fileName}」中有 {unknownFunds.length} 只基金尚未归类：
        <b className="text-sky-600">智能预匹配 {autoMatched.size} 只</b>
        ，
        <b className={pendingCount > 0 ? 'text-amber-600' : 'text-emerald-600'}>
          待手动选择 {pendingCount} 只
        </b>
        。归类会永久记住，下次导入自动匹配。
      </p>

      {unhandledTiny.length > 0 && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-xl bg-amber-50 px-4 py-2.5 text-sm text-amber-700">
          <span>
            检测到 {tinyFunds.length} 只市值不足 ¥1 的零头基金（多为清仓残渣）
          </span>
          <button
            className="shrink-0 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-700"
            onClick={ignoreTiny}
          >
            一键忽略 &lt; ¥1 零头基金（{unhandledTiny.length} 只）
          </button>
        </div>
      )}

      <div className="space-y-3">
        {initial.ordered.map((f) => {
          const state = stateOf(f);
          const style = ROW_STYLE[state];
          return (
            <div
              key={f.code}
              className={`flex items-center gap-3 rounded-xl border px-4 py-3 ${style.row}`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <div
                    className="line-clamp-2 min-w-0 break-all text-sm font-medium"
                    title={f.name}
                  >
                    {f.name}
                  </div>
                  <StateBadge state={state} />
                </div>
                <div className="mt-0.5 text-xs tabular-nums text-slate-400">
                  {f.code} · 市值 {maskMoney(fmtMoney(f.value, 2))}
                </div>
              </div>
              <select
                className={`${inputBaseCls} w-48 shrink-0 ${style.select}`}
                value={assign[f.code] ?? ''}
                onChange={(e) => changeAssign(f.code, e.target.value)}
              >
                <option value="" disabled>
                  选择二级分类…
                </option>
                <option value={IGNORED_CATEGORY_ID}>忽略此基金（不导入）</option>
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
            </div>
          );
        })}
      </div>
    </Modal>
  );
}
