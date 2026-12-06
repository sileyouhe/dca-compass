import { describe, expect, it } from 'vitest';
import type { Holding, PortfolioData } from '../types';
import {
  getHoldingValue,
  planRebalance,
  ratioBand,
  rebalanceStatus,
  rebalanceTotalValue,
  totalValue,
} from '../rebalance';
import { defaultRebalanceConfig } from '../defaults';

function holding(p: Partial<Holding>): Holding {
  return {
    id: p.id ?? 'h1',
    source: 'exchange',
    name: 'x',
    subCategoryId: 'a',
    shares: 0,
    latestPrice: 0,
    updatedAt: '2024-01-01',
    ...p,
  };
}

function baseData(): PortfolioData {
  return {
    version: 1,
    buckets: [
      { id: 'flexible', name: '灵活取用', includeInRebalance: false, order: 0 },
      { id: 'stable', name: '稳健投资', includeInRebalance: true, order: 1 },
      { id: 'long_term', name: '长期投资', includeInRebalance: true, order: 2 },
    ],
    subCategories: [
      { id: 'cash', bucketId: 'flexible', name: '应急现金', targetRatio: 0, order: 0 },
      { id: 'bond', bucketId: 'stable', name: '债券基金', targetRatio: 0.4, order: 1 },
      { id: 'eq', bucketId: 'long_term', name: '红利低波', targetRatio: 0.6, order: 2 },
    ],
    holdings: [],
    codeCategoryMap: {},
    transactions: [],
    snapshots: [],
    rebalanceConfig: defaultRebalanceConfig(),
  };
}

describe('getHoldingValue', () => {
  it('cash 取 amount', () => {
    expect(getHoldingValue(holding({ source: 'cash', amount: 5000 }))).toBe(5000);
  });
  it('exchange 取 shares × price', () => {
    expect(
      getHoldingValue(holding({ source: 'exchange', shares: 100, latestPrice: 1.5 })),
    ).toBeCloseTo(150);
  });
  it('e_account 取 份额×净值 + 待对账增量', () => {
    expect(
      getHoldingValue(
        holding({
          source: 'e_account',
          shares: 1000,
          latestPrice: 1.1,
          pendingDeltaAmount: 100,
        }),
      ),
    ).toBeCloseTo(1200);
    // 无增量时退化为份额×净值
    expect(
      getHoldingValue(
        holding({ source: 'e_account', shares: 1000, latestPrice: 1.1 }),
      ),
    ).toBeCloseTo(1100);
  });
});

describe('参与再平衡总市值', () => {
  it('只统计 includeInRebalance 的一级分类', () => {
    const d = baseData();
    d.holdings = [
      holding({ id: 'c1', source: 'cash', amount: 10000, subCategoryId: 'cash' }),
      holding({ id: 'b1', source: 'exchange', subCategoryId: 'bond', shares: 400, latestPrice: 1 }),
      holding({ id: 'e1', source: 'exchange', subCategoryId: 'eq', shares: 600, latestPrice: 1 }),
    ];
    expect(totalValue(d)).toBeCloseTo(11000);
    expect(rebalanceTotalValue(d)).toBeCloseTo(1000); // 不含灵活取用的 10000
  });
});

describe('双阈值判断', () => {
  const cfg = defaultRebalanceConfig(); // abs 0.10, rel 0.50

  it('band：target=0.25 → [0.15, 0.35]', () => {
    const { lower, upper } = ratioBand(0.25, cfg);
    // lower = max(0.25-0.10, 0.25*0.5) = max(0.15, 0.125) = 0.15
    // upper = min(0.25+0.10, 0.25*1.5) = min(0.35, 0.375) = 0.35
    expect(lower).toBeCloseTo(0.15);
    expect(upper).toBeCloseTo(0.35);
  });

  it('小目标时相对阈值更窄：target=0.05 → [0.025, 0.075]', () => {
    const { lower, upper } = ratioBand(0.05, cfg);
    expect(lower).toBeCloseTo(0.025);
    expect(upper).toBeCloseTo(0.075);
  });

  it('target=0 → disabled；低于下限 buy；高于上限 sell；区间内 normal', () => {
    expect(rebalanceStatus(0.3, 0, cfg)).toBe('disabled');
    expect(rebalanceStatus(0.14, 0.25, cfg)).toBe('buy');
    expect(rebalanceStatus(0.36, 0.25, cfg)).toBe('sell');
    expect(rebalanceStatus(0.25, 0.25, cfg)).toBe('normal');
    expect(rebalanceStatus(0.15, 0.25, cfg)).toBe('normal'); // 边界内
    expect(rebalanceStatus(0.35, 0.25, cfg)).toBe('normal'); // 边界内
  });
});

describe('补低配优先分配', () => {
  it('按正缺口比例分配 newMoney，并给出买入后占比', () => {
    const d = baseData();
    d.holdings = [
      holding({ id: 'c1', source: 'cash', amount: 10000, subCategoryId: 'cash' }),
      holding({ id: 'b1', source: 'exchange', subCategoryId: 'bond', shares: 400, latestPrice: 1 }),
      holding({ id: 'e1', source: 'exchange', subCategoryId: 'eq', shares: 600, latestPrice: 1 }),
    ];
    const plan = planRebalance(d, 1000);
    expect(plan.rebalanceTotal).toBeCloseTo(1000);
    const bond = plan.plans.find((p) => p.subCategory.id === 'bond')!;
    const eq = plan.plans.find((p) => p.subCategory.id === 'eq')!;
    // projected=2000；gap_bond=2000*0.4-400=400；gap_eq=2000*0.6-600=600
    expect(bond.suggestBuy).toBeCloseTo(400);
    expect(eq.suggestBuy).toBeCloseTo(600);
    expect(bond.postRatio).toBeCloseTo(0.4);
    expect(eq.postRatio).toBeCloseTo(0.6);
  });

  it('超配分类 gap<0 时分到 0', () => {
    const d = baseData();
    d.holdings = [
      holding({ id: 'b1', source: 'exchange', subCategoryId: 'bond', shares: 900, latestPrice: 1 }),
      holding({ id: 'e1', source: 'exchange', subCategoryId: 'eq', shares: 100, latestPrice: 1 }),
    ];
    const plan = planRebalance(d, 500);
    const bond = plan.plans.find((p) => p.subCategory.id === 'bond')!;
    const eq = plan.plans.find((p) => p.subCategory.id === 'eq')!;
    // projected=1500；gap_bond=1500*0.4-900=-300 → 0；gap_eq=1500*0.6-100=800
    expect(bond.suggestBuy).toBe(0);
    expect(eq.suggestBuy).toBeCloseTo(500); // 唯一的低配项拿全部
    expect(bond.status).toBe('sell');
    expect(eq.status).toBe('buy');
  });

  it('不参与再平衡的一级分类不出现在 plans 中', () => {
    const d = baseData();
    const plan = planRebalance(d, 100);
    expect(plan.plans.map((p) => p.subCategory.id).sort()).toEqual([
      'bond',
      'eq',
    ]);
  });

  it('rebalanceTotal 为 0 时 currentRatio/postRatio 不产生 NaN', () => {
    const d = baseData();
    const plan = planRebalance(d, 0);
    for (const p of plan.plans) {
      expect(Number.isFinite(p.currentRatio)).toBe(true);
      expect(Number.isFinite(p.postRatio)).toBe(true);
    }
  });
});

describe('自定义一级分类（BucketId 开放为 string）', () => {
  it('自定义一级分类 ID 参与再平衡计算', () => {
    const d = baseData();
    d.buckets.push({
      id: 'house_fund',
      name: '买房基金',
      includeInRebalance: true,
      order: 3,
    });
    d.buckets.push({
      id: 'insurance',
      name: '保险',
      includeInRebalance: false,
      order: 4,
    });
    d.subCategories.push(
      { id: 'house_dp', bucketId: 'house_fund', name: '首付储蓄', targetRatio: 0.2, order: 3 },
      { id: 'ins_cash', bucketId: 'insurance', name: '保费', targetRatio: 0, order: 4 },
    );
    d.holdings = [
      holding({ id: 'h1', source: 'cash', subCategoryId: 'house_dp', amount: 200 }),
      holding({ id: 'h2', source: 'exchange', subCategoryId: 'bond', shares: 400, latestPrice: 1 }),
      holding({ id: 'h3', source: 'exchange', subCategoryId: 'eq', shares: 400, latestPrice: 1 }),
      holding({ id: 'h4', source: 'cash', subCategoryId: 'ins_cash', amount: 8888 }),
    ];
    // rebalanceTotal = bond 400 + eq 400 + house_dp 200 = 1000（insurance 不参与）
    expect(rebalanceTotalValue(d)).toBeCloseTo(1000);
    const plan = planRebalance(d, 0);
    // 自定义分类出现在 plans 中，目标比例归一仍按 targetRatio 计算
    const house = plan.plans.find((p) => p.subCategory.id === 'house_dp')!;
    expect(house.currentRatio).toBeCloseTo(0.2);
    expect(house.targetRatio).toBeCloseTo(0.2);
    // 不参与的一级分类不出现在 plans
    expect(plan.plans.some((p) => p.subCategory.id === 'ins_cash')).toBe(false);
  });
});
