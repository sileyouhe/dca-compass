import { describe, expect, it } from 'vitest';
import type { MonthlySnapshot } from '../types';
import {
  calculatePortfolioPerformance,
  solveXirr,
} from '../portfolioPerformance';

function makeSnap(
  id: string,
  date: string,
  rebVal: number,
  opts?: { netInflow?: number; initialPrincipal?: number },
): MonthlySnapshot {
  return {
    id,
    date,
    totalValue: rebVal + 10000,
    rebalanceTotalValue: rebVal,
    netInflow: opts?.netInflow,
    initialPrincipal: opts?.initialPrincipal,
    bySubCategory: {},
  };
}

describe('calculatePortfolioPerformance', () => {
  it('空快照返回空状态', () => {
    const res = calculatePortfolioPerformance([]);
    expect(res.hasData).toBe(false);
    expect(res.points).toHaveLength(0);
    expect(res.nav).toBe(1);
    expect(res.twrCumPct).toBeUndefined();
    expect(res.xirrPct).toBeUndefined();
  });

  it('单期快照：未填初始本金时以当期市值作本金，填了则接上过往盈亏', () => {
    const noInit = calculatePortfolioPerformance([
      makeSnap('s1', '2026-01-01', 100_000),
    ]);
    expect(noInit.hasData).toBe(true);
    expect(noInit.totalPrincipal).toBe(100_000);
    expect(noInit.cumProfit).toBe(0);
    expect(noInit.nav).toBe(1);
    expect(noInit.twrCumPct).toBeUndefined();
    expect(noInit.xirrPct).toBeUndefined();

    const withInit = calculatePortfolioPerformance([
      makeSnap('s1', '2026-01-01', 100_000, { initialPrincipal: 85_000 }),
    ]);
    expect(withInit.totalPrincipal).toBe(85_000);
    expect(withInit.cumProfit).toBe(15_000);
    expect(withInit.cumReturnPct).toBeCloseTo((15_000 / 85_000) * 100, 4);
    expect(withInit.nav).toBe(1);
  });

  it('连续多期定投：Modified Dietz 净值、累计本金、累计净收益与账目闭合', () => {
    const snaps = [
      makeSnap('s2', '2026-02-01', 15_800, { netInflow: 5_000 }),
      makeSnap('s1', '2026-01-01', 10_000),
      makeSnap('s3', '2026-03-01', 13_800, { netInflow: -2_000 }),
    ];
    const res = calculatePortfolioPerformance(snaps);

    // 自动按日期升序
    expect(res.points.map((p) => p.snapshot.id)).toEqual(['s1', 's2', 's3']);

    // 第 2 期：期初 10000，投入 5000，期末 15800 -> 本期收益 800，分母 12500 -> +6.4%
    const p2 = res.points[1];
    expect(p2.principal).toBe(15_000);
    expect(p2.periodProfit).toBe(800);
    expect(p2.periodReturn).toBeCloseTo(800 / 12_500, 6);
    expect(p2.nav).toBeCloseTo(1.064, 6);

    // 第 3 期：期初 15800，净取出 2000，期末 13800 -> 本期收益 0，净值不变
    const p3 = res.points[2];
    expect(p3.principal).toBe(13_000);
    expect(p3.periodProfit).toBe(0);
    expect(p3.cumProfit).toBe(800);
    expect(p3.cumReturnPct).toBeCloseTo((800 / 13_000) * 100, 4);
    expect(p3.nav).toBeCloseTo(1.064, 6);
    expect(res.cumReturnPct).toBeCloseTo((800 / 13_000) * 100, 4);
    expect(res.twrCumPct).toBeCloseTo(6.4, 4);
  });

  it('零净投入满 1 年涨 10%，XIRR 精确接近 10.0%', () => {
    const res = calculatePortfolioPerformance([
      makeSnap('s1', '2025-01-01', 100_000),
      makeSnap('s2', '2026-01-01', 110_000, { netInflow: 0 }),
    ]);
    expect(res.spanDays).toBe(365);
    expect(res.xirrPct).toBeCloseTo(10.0, 2);
  });

  it('定投加仓后上涨，XIRR 符号与量级合理', () => {
    const res = calculatePortfolioPerformance([
      makeSnap('s1', '2025-01-01', 10_000),
      makeSnap('s2', '2025-07-02', 21_500, { netInflow: 10_000 }),
      makeSnap('s3', '2026-01-01', 23_000, { netInflow: 0 }),
    ]);
    expect(res.cumProfit).toBe(3_000);
    expect(res.xirrPct).toBeDefined();
    expect(res.xirrPct!).toBeGreaterThan(12);
    expect(res.xirrPct!).toBeLessThan(28);
  });

  it('首尾跨度不足 30 天时不计算 XIRR', () => {
    const res = calculatePortfolioPerformance([
      makeSnap('s1', '2026-01-01', 10_000),
      makeSnap('s2', '2026-01-20', 10_500, { netInflow: 0 }),
    ]);
    expect(res.spanDays).toBe(19);
    expect(res.xirrPct).toBeUndefined();
    expect(res.twrCumPct).toBeCloseTo(5.0, 4);
  });

  it('空仓起点后续加仓与旧快照缺净投入标记', () => {
    const res = calculatePortfolioPerformance([
      makeSnap('s1', '2026-01-01', 0),
      makeSnap('s2', '2026-02-01', 10_500, { netInflow: 10_000 }),
      makeSnap('s3', '2026-03-01', 11_000), // 缺 netInflow
    ]);
    expect(res.points[1].periodReturn).toBeCloseTo(0.05, 6);
    expect(res.points[1].netInflowMissing).toBe(false);
    expect(res.points[2].netInflowMissing).toBe(true);
    expect(res.missingInflowCount).toBe(1);
  });

  it('solveXirr 对无效现金流返回 undefined；本金 <= 0 时 cumReturnPct 为 undefined', () => {
    expect(solveXirr([])).toBeUndefined();
    expect(
      solveXirr([
        { dayOffset: 0, amount: -1000 },
        { dayOffset: 100, amount: -500 },
      ]),
    ).toBeUndefined();

    const zeroPrincipal = calculatePortfolioPerformance([
      makeSnap('s1', '2026-01-01', 10_000, { initialPrincipal: 0 }),
    ]);
    expect(zeroPrincipal.cumProfit).toBe(10_000);
    expect(zeroPrincipal.cumReturnPct).toBeUndefined();

    const negPrincipal = calculatePortfolioPerformance([
      makeSnap('s1', '2026-01-01', 10_000, { initialPrincipal: -2_000 }),
    ]);
    expect(negPrincipal.cumProfit).toBe(12_000);
    expect(negPrincipal.cumReturnPct).toBeUndefined();
  });
});
