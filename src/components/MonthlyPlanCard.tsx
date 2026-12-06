import { useMemo, useState } from 'react';
import { Wallet } from 'lucide-react';
import type { PortfolioData } from '../core/types';
import { planRebalance } from '../core/rebalance';
import { fmtMoney, fmtPct } from '../core/format';
import { Badge } from './ui';

export default function MonthlyPlanCard({ data }: { data: PortfolioData }) {
  const [input, setInput] = useState('');
  const money = parseFloat(input.replace(/[,\s]/g, '')) || 0;
  const plan = useMemo(() => planRebalance(data, money), [data, money]);
  const buyPlans = plan.plans.filter((p) => p.suggestBuy > 0.005);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Wallet size={16} className="text-sky-600" />
          本月投入参考
          <Badge tone="gray">仅供参考</Badge>
        </div>
        <div className="flex items-center gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            inputMode="decimal"
            placeholder="输入计划投入金额（元）"
            className="w-56 rounded-xl border border-slate-200 px-4 py-2.5 text-lg font-semibold tabular-nums outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-100"
          />
          {money > 0 && (
            <span className="text-xs text-slate-400">
              按“补低配优先”给出的投入建议，仅供参考，不强制执行
            </span>
          )}
        </div>
      </div>
      {money > 0 && (
        <div className="mt-4 space-y-2">
          {buyPlans.length === 0 && (
            <div className="text-sm text-slate-400">
              当前没有低配分类，本月资金可暂存灵活取用。
            </div>
          )}
          {buyPlans.map((p) => (
            <div
              key={p.subCategory.id}
              className="flex items-center gap-4 rounded-xl bg-sky-50/60 px-4 py-2.5"
            >
              <span className="w-28 truncate text-sm font-medium">
                {p.subCategory.name}
              </span>
              <span className="text-lg font-bold tabular-nums text-sky-700">
                {fmtMoney(p.suggestBuy)}
              </span>
              <span className="ml-auto text-xs text-slate-500">
                买入后预计占比 {fmtPct(p.postRatio)}（目标{' '}
                {fmtPct(p.targetRatio)}）
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
