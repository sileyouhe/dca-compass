import { useEffect, useState } from 'react';
import type { PortfolioData } from '../../core/types';
import { todayStr } from '../../core/defaults';
import { rebalanceTotalValue, totalValue } from '../../core/rebalance';
import { fmtMoney, fmtSignedMoney } from '../../core/format';
import { usePrivacy } from '../../core/privacy';
import { Field, Modal, btnGhost, btnPrimary, inputCls } from '../ui';

function parseOptionalNumber(raw: string): number | undefined {
  const cleaned = raw.replace(/[,\s]/g, '');
  if (!cleaned) return undefined;
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : undefined;
}

export default function SaveSnapshotModal({
  data,
  suggestedBudget,
  onConfirm,
  onClose,
}: {
  data: PortfolioData;
  suggestedBudget?: number;
  onConfirm: (payload: {
    date: string;
    netInflow?: number;
    initialPrincipal?: number;
    note?: string;
  }) => void;
  onClose: () => void;
}) {
  const { maskMoney, maskSignedMoney } = usePrivacy();
  const [date, setDate] = useState(todayStr);
  const existing = data.snapshots.find((s) => s.date === date);

  const otherSnaps = data.snapshots
    .filter((s) => s.date !== date)
    .sort((a, b) => a.date.localeCompare(b.date));
  const prevSnap = [...otherSnaps].reverse().find((s) => s.date < date);
  const isFirstSnapshot = !prevSnap;

  const [initMode, setInitMode] = useState<'profit' | 'principal'>('profit');
  const [inflowStr, setInflowStr] = useState(() =>
    existing?.netInflow !== undefined ? String(existing.netInflow) : '',
  );
  const [initStr, setInitStr] = useState(() =>
    existing?.initialPrincipal !== undefined
      ? String(
          Math.round(
            (existing.rebalanceTotalValue - existing.initialPrincipal) * 100,
          ) / 100,
        )
      : '',
  );
  const [note, setNote] = useState(() => existing?.note ?? '');

  useEffect(() => {
    const match = data.snapshots.find((s) => s.date === date);
    setInflowStr(
      match?.netInflow !== undefined ? String(match.netInflow) : '',
    );
    if (match?.initialPrincipal !== undefined) {
      const val =
        initMode === 'profit'
          ? Math.round(
              (match.rebalanceTotalValue - match.initialPrincipal) * 100,
            ) / 100
          : match.initialPrincipal;
      setInitStr(String(val));
    } else {
      setInitStr('');
    }
    setNote(match?.note ?? '');
  }, [date, data.snapshots, initMode]);

  const rebTotal = rebalanceTotalValue(data);
  const total = totalValue(data);

  const parsedInflow = parseOptionalNumber(inflowStr);
  const parsedInitInput = parseOptionalNumber(initStr);

  const toggleInitMode = () => {
    const nextMode = initMode === 'profit' ? 'principal' : 'profit';
    if (parsedInitInput !== undefined) {
      const converted =
        Math.round((rebTotal - parsedInitInput) * 100) / 100;
      setInitStr(String(converted));
    }
    setInitMode(nextMode);
  };

  const periodProfitPreview =
    !isFirstSnapshot && prevSnap && parsedInflow !== undefined
      ? rebTotal - prevSnap.rebalanceTotalValue - parsedInflow
      : undefined;

  const computedInitialPrincipal =
    isFirstSnapshot && parsedInitInput !== undefined
      ? initMode === 'profit'
        ? rebTotal - parsedInitInput
        : parsedInitInput
      : undefined;

  const handleSubmit = () => {
    if (!date) return;
    onConfirm({
      date,
      netInflow: !isFirstSnapshot ? parsedInflow : undefined,
      initialPrincipal: computedInitialPrincipal,
      note: note.trim() || undefined,
    });
  };

  return (
    <Modal
      title="保存本月快照"
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" className={btnGhost} onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className={btnPrimary}
            disabled={!date}
            onClick={handleSubmit}
          >
            保存快照
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3">
          <div>
            <div className="text-[11px] text-slate-400">
              参与再平衡资产（投资池）
            </div>
            <div className="mt-0.5 text-base font-semibold tabular-nums text-slate-900">
              {maskMoney(fmtMoney(rebTotal, 2))}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-400">总资产（含活钱）</div>
            <div className="mt-0.5 text-base font-semibold tabular-nums text-slate-700">
              {maskMoney(fmtMoney(total, 2))}
            </div>
          </div>
        </div>

        <Field
          label="快照日期"
          hint={
            existing
              ? '该日期已存在快照，保存将覆盖原有记录'
              : undefined
          }
        >
          <input
            type="date"
            className={inputCls}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>

        {isFirstSnapshot ? (
          <div>
            <Field
              label={
                initMode === 'profit'
                  ? '建档前累计盈亏（元，选填）'
                  : '历史累计本金（元，选填）'
              }
              hint={
                initMode === 'profit'
                  ? '可直接把支付宝的累计/持有收益与券商参考盈亏相加填入（亏损填负数）；留空则从今天收益 ¥0 起算'
                  : '留空默认以当前投资池市值起算；填写后可接上过往累计盈亏'
              }
            >
              <input
                className={inputCls}
                inputMode="decimal"
                value={initStr}
                onChange={(e) => setInitStr(e.target.value)}
                placeholder={
                  initMode === 'profit'
                    ? '如 12000 或 -3000，留空则从 0 起算'
                    : `留空则默认 ${Math.round(rebTotal)}`
                }
              />
            </Field>
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              {parsedInitInput !== undefined ? (
                initMode === 'profit' ? (
                  <span className="text-slate-500">
                    对应期初累计本金：
                    <span className="ml-1 font-medium tabular-nums text-slate-700">
                      {maskMoney(fmtMoney(rebTotal - parsedInitInput, 0))}
                    </span>
                  </span>
                ) : (
                  <span className="text-slate-500">
                    接上历史盈亏：
                    <span
                      className={`ml-1 font-medium tabular-nums ${
                        rebTotal - parsedInitInput >= 0
                          ? 'text-rose-600'
                          : 'text-emerald-600'
                      }`}
                    >
                      {maskSignedMoney(
                        rebTotal - parsedInitInput,
                        fmtSignedMoney(rebTotal - parsedInitInput),
                      )}
                    </span>
                  </span>
                )
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={toggleInitMode}
                className="text-[11px] text-sky-600 underline underline-offset-2 hover:text-sky-700"
              >
                {initMode === 'profit'
                  ? '改为直接填历史累计本金'
                  : '改为按累计盈亏填写'}
              </button>
            </div>
          </div>
        ) : (
          <div>
            <Field
              label={`距上次快照（${prevSnap.date}），投资池净投入（元）`}
              hint="仅统计外部新转入/转出「参与再平衡资产」的金额（取出填负数，不含活钱；内部调仓与红利再投填 0）"
            >
              <input
                className={inputCls}
                inputMode="decimal"
                value={inflowStr}
                onChange={(e) => setInflowStr(e.target.value)}
                placeholder="如 8000，无新投入填 0"
              />
            </Field>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setInflowStr('0')}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-600 transition hover:bg-slate-50"
              >
                0（无新投入）
              </button>
              {suggestedBudget !== undefined && suggestedBudget > 0 && (
                <button
                  type="button"
                  onClick={() => setInflowStr(String(suggestedBudget))}
                  className="rounded-md border border-sky-200 bg-sky-50/70 px-2.5 py-1 text-xs text-sky-700 transition hover:bg-sky-100/70"
                >
                  填入本月预算 {maskMoney(fmtMoney(suggestedBudget, 0))}
                </button>
              )}
            </div>
            {periodProfitPreview !== undefined && (
              <p className="mt-2 text-xs text-slate-500">
                本期投资盈亏 ≈{' '}
                <span
                  className={`font-medium tabular-nums ${
                    periodProfitPreview >= 0
                      ? 'text-rose-600'
                      : 'text-emerald-600'
                  }`}
                >
                  {maskSignedMoney(
                    periodProfitPreview,
                    fmtSignedMoney(periodProfitPreview),
                  )}
                </span>
                <span className="ml-1.5 text-slate-400">
                  （上期 {maskMoney(fmtMoney(prevSnap.rebalanceTotalValue))} → 本期{' '}
                  {maskMoney(fmtMoney(rebTotal))}）
                </span>
              </p>
            )}
          </div>
        )}

        <Field label="备注（可选）">
          <input
            className={inputCls}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="如 正常月定投 / 加仓"
          />
        </Field>
      </div>
    </Modal>
  );
}
