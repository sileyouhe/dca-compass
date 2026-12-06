import { describe, expect, it } from 'vitest';
import type { Holding } from '../types';
import {
  aggregateSubCategoryMetrics,
  computeMetricsFromSeries,
  parseEastmoneyNetWorthTrend,
  parseTencentQfqKline,
} from '../marketMetrics';

function holdingWithMetrics(p: Partial<Holding>): Holding {
  return {
    id: p.id ?? 'h1',
    source: p.source ?? 'e_account',
    name: p.name ?? '测试基金',
    subCategoryId: p.subCategoryId ?? 'sc1',
    shares: p.shares ?? 100,
    latestPrice: p.latestPrice ?? 1,
    updatedAt: '2026-12-06',
    ...p,
  };
}

describe('computeMetricsFromSeries', () => {
  it('正确计算近 1 月、近 3 月涨跌幅与距近 1 年高点回撤', () => {
    const series = [
      { date: '2025-12-10', value: 100 },
      { date: '2026-03-01', value: 160 }, // 1年高点
      { date: '2026-09-04', value: 100 }, // 近3月基点（91天前）
      { date: '2026-11-04', value: 150 }, // 近1月基点（30天前）
      { date: '2026-12-04', value: 120 }, // 最新值
    ];
    const m = computeMetricsFromSeries(series)!;
    expect(m.asOfDate).toBe('2026-12-04');
    expect(m.ret1mPct).toBeCloseTo(-20); // 120 / 150 - 1
    expect(m.ret3mPct).toBeCloseTo(20); // 120 / 100 - 1
    expect(m.drawdown1yPct).toBeCloseTo(-25); // 120 / 160 - 1
    expect(m.isFullYear).toBe(true);
  });

  it('历史不足 1 月/3 月时仅返回可用指标，isFullYear 为 false', () => {
    const series = [
      { date: '2026-11-20', value: 100 },
      { date: '2026-12-04', value: 90 },
    ];
    const m = computeMetricsFromSeries(series)!;
    expect(m.ret1mPct).toBeUndefined();
    expect(m.ret3mPct).toBeUndefined();
    expect(m.drawdown1yPct).toBeCloseTo(-10);
    expect(m.isFullYear).toBe(false);
  });

  it('创新高时回撤为 0', () => {
    const series = [
      { date: '2026-01-01', value: 100 },
      { date: '2026-12-04', value: 130 },
    ];
    const m = computeMetricsFromSeries(series)!;
    expect(m.drawdown1yPct).toBe(0);
  });
});

describe('parseEastmoneyNetWorthTrend', () => {
  it('按 equityReturn 复权累乘，不受分红除权失真影响', () => {
    // 2026-12-02 北京时间 00:00（UTC 2026-12-01 16:00）
    const d1 = Date.UTC(2026, 11, 1, 16, 0, 0);
    const d2 = Date.UTC(2026, 11, 2, 16, 0, 0);
    const d3 = Date.UTC(2026, 11, 3, 16, 0, 0);
    const js = `
      var Data_netWorthTrend = [
        {"x":${d1},"y":1.50,"equityReturn":0.0},
        {"x":${d2},"y":1.20,"equityReturn":10.0},
        {"x":${d3},"y":1.20,"equityReturn":0.0}
      ];
    `;
    const pts = parseEastmoneyNetWorthTrend(js)!;
    expect(pts).toHaveLength(3);
    expect(pts[0].date).toBe('2026-12-02');
    // 尽管第二天单位净值分红后降到 1.20，但复权回报 +10%
    expect(pts[1].value / pts[0].value).toBeCloseTo(1.1);
  });

  it('货币基金（含 Data_millionCopiesIncome）返回 null', () => {
    const js = `var Data_millionCopiesIncome = [[1796227200000, 0.5]];`;
    expect(parseEastmoneyNetWorthTrend(js)).toBeNull();
  });
});

describe('parseTencentQfqKline', () => {
  it('解析 qfqday 与回退 day', () => {
    const json = {
      data: {
        sh518850: {
          qfqday: [
            ['2026-11-01', '7.0', '7.1', '7.2', '6.9', '1000'],
            ['2026-12-04', '7.4', '7.5', '7.6', '7.3', '2000'],
          ],
        },
      },
    };
    const pts = parseTencentQfqKline(json, 'sh518850')!;
    expect(pts).toEqual([
      { date: '2026-11-01', value: 7.1 },
      { date: '2026-12-04', value: 7.5 },
    ]);
  });
});

describe('aggregateSubCategoryMetrics', () => {
  it('按市值加权，且有满 1 年资产项时剔除未满 1 年新基以免拉偏回撤', () => {
    const hOld = holdingWithMetrics({
      id: 'old',
      shares: 300,
      latestPrice: 1,
      marketMetrics: {
        asOfDate: '2026-12-04',
        ret1mPct: 4,
        ret3mPct: 12,
        drawdown1yPct: -20,
        isFullYear: true,
      },
    });
    const hNew = holdingWithMetrics({
      id: 'new',
      shares: 100,
      latestPrice: 1,
      marketMetrics: {
        asOfDate: '2026-12-04',
        ret1mPct: 0,
        ret3mPct: 0,
        drawdown1yPct: 0,
        isFullYear: false,
      },
    });
    const agg = aggregateSubCategoryMetrics([hOld, hNew])!;
    expect(agg.ret1mPct).toBeCloseTo(3); // (300*4 + 100*0) / 400
    expect(agg.ret3mPct).toBeCloseTo(9);
    expect(agg.drawdown1yPct).toBeCloseTo(-20); // 仅用满1年持仓 hOld
    expect(agg.partialYear).toBe(false);
    expect(agg.coveredCount).toBe(2);
  });

  it('全为未满 1 年资产项时回退加权并标记 partialYear', () => {
    const hNew = holdingWithMetrics({
      shares: 100,
      latestPrice: 1,
      marketMetrics: {
        asOfDate: '2026-12-04',
        ret1mPct: 2,
        drawdown1yPct: -5,
        isFullYear: false,
      },
    });
    const agg = aggregateSubCategoryMetrics([hNew])!;
    expect(agg.drawdown1yPct).toBeCloseTo(-5);
    expect(agg.partialYear).toBe(true);
  });
});
