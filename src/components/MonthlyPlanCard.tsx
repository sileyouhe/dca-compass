import { Wallet, X } from 'lucide-react';
import type { RebalancePlan } from '../core/rebalance';
import { fmtMoney } from '../core/format';
import { usePrivacy } from '../core/privacy';

export default function MonthlyPlanCard({
  budgetInput,
  onBudgetChange,
  money,
  plan,
}: {
  budgetInput: string;
  onBudgetChange: (v: string) => void;
  money: number;
  plan: RebalancePlan;
}) {
  const { hidden, maskMoney } = usePrivacy();
  const buyPlans = plan.plans.filter((p) => p.suggestBuy > 0.005);

  return (
    <section className="rounded-xl border border-slate-200/80 bg-white px-5 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
          <Wallet size={14} className="text-slate-500" />
          本月投入试算
        </div>

        <div className="relative flex items-center">
          <span className="pointer-events-none absolute left-2.5 text-xs font-medium text-slate-400">
            ¥
          </span>
          <input
            type={hidden ? 'password' : 'text'}
            value={budgetInput}
            onChange={(e) => onBudgetChange(e.target.value)}
            inputMode="decimal"
            placeholder="输入计划金额"
            className="h-8 w-44 rounded-lg border border-slate-200 bg-white pl-6 pr-7 text-sm font-semibold tabular-nums text-slate-900 outline-none transition focus:border-slate-400 focus:ring-2 focus:ring-slate-200/70"
          />
          {budgetInput && (
            <button
              type="button"
              onClick={() => onBudgetChange('')}
              title="清空试算"
              className="absolute right-1.5 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <X size={13} />
            </button>
          )}
        </div>

        {money <= 0 ? (
          <span className="text-xs text-slate-400">
            按低配缺口实时计算各分类分配建议（仅供参考）
          </span>
        ) : buyPlans.length === 0 ? (
          <span className="text-xs text-slate-500">
            当前暂无低配分类，本月资金可暂存灵活取用
          </span>
        ) : (
          <div className="flex flex-1 flex-wrap items-center gap-1.5">
            {buyPlans.map((p) => (
              <span
                key={p.subCategory.id}
                className="inline-flex items-center gap-1.5 rounded-md bg-sky-50/90 px-2.5 py-1 text-xs ring-1 ring-inset ring-sky-200/70"
              >
                <span className="text-slate-700">{p.subCategory.name}</span>
                <span className="font-semibold tabular-nums text-sky-700">
                  {maskMoney(fmtMoney(p.suggestBuy))}
                </span>
              </span>
            ))}
            <span className="ml-auto hidden text-xs text-slate-400 md:inline">
              详见下方「本月建议」列
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
