import type {
  BucketId,
  Holding,
  MonthlySnapshot,
  PortfolioData,
  RebalanceConfig,
  SubCategory,
} from './types';

/** 单个持仓市值：现金取 amount；场内取 股数×价；E 账户取 份额×净值 + 待对账增量 */
export function getHoldingValue(h: Holding): number {
  switch (h.source) {
    case 'cash':
      return h.amount ?? 0;
    case 'exchange':
    case 'manual_fund':
      return h.shares * h.latestPrice;
    case 'e_account':
      return h.shares * h.latestPrice + (h.pendingDeltaAmount ?? 0);
  }
}

export function totalValue(data: PortfolioData): number {
  return data.holdings.reduce((sum, h) => sum + getHoldingValue(h), 0);
}

/** 二级分类 id → 市值 */
export function subCategoryValueMap(data: PortfolioData): Map<string, number> {
  const map = new Map<string, number>();
  for (const sc of data.subCategories) map.set(sc.id, 0);
  for (const h of data.holdings) {
    map.set(h.subCategoryId, (map.get(h.subCategoryId) ?? 0) + getHoldingValue(h));
  }
  return map;
}

/** 一级分类 id → 市值（含不参与再平衡的） */
export function bucketValueMap(data: PortfolioData): Map<BucketId, number> {
  const scValues = subCategoryValueMap(data);
  const map = new Map<BucketId, number>();
  for (const b of data.buckets) map.set(b.id, 0);
  for (const sc of data.subCategories) {
    map.set(sc.bucketId, (map.get(sc.bucketId) ?? 0) + (scValues.get(sc.id) ?? 0));
  }
  return map;
}

/** 参与再平衡的总市值 = includeInRebalance === true 的一级分类下所有二级分类市值之和 */
export function rebalanceTotalValue(data: PortfolioData): number {
  const scValues = subCategoryValueMap(data);
  const included = new Set(
    data.buckets.filter((b) => b.includeInRebalance).map((b) => b.id),
  );
  let total = 0;
  for (const sc of data.subCategories) {
    if (included.has(sc.bucketId)) total += scValues.get(sc.id) ?? 0;
  }
  return total;
}

export function subCategoryInRebalance(
  data: PortfolioData,
  sc: SubCategory,
): boolean {
  const bucket = data.buckets.find((b) => b.id === sc.bucketId);
  return bucket?.includeInRebalance === true;
}

/* ------------------------------ 双阈值判断 ------------------------------ */

export interface RatioBand {
  lower: number;
  upper: number;
}

/** 双阈值：lower = max(target - abs, target*(1-rel))；upper = min(target + abs, target*(1+rel)) */
export function ratioBand(target: number, cfg: RebalanceConfig): RatioBand {
  if (target === 0) return { lower: 0, upper: 0 };
  return {
    lower: Math.max(target - cfg.absThreshold, target * (1 - cfg.relThreshold)),
    upper: Math.min(target + cfg.absThreshold, target * (1 + cfg.relThreshold)),
  };
}

export type RebalanceStatus = 'disabled' | 'buy' | 'sell' | 'normal';

export function rebalanceStatus(
  currentRatio: number,
  target: number,
  cfg: RebalanceConfig,
): RebalanceStatus {
  if (target === 0) return 'disabled';
  const { lower, upper } = ratioBand(target, cfg);
  if (currentRatio < lower) return 'buy';
  if (currentRatio > upper) return 'sell';
  return 'normal';
}

/* ---------------------------- 补低配优先分配 ---------------------------- */

export interface SubCategoryPlan {
  subCategory: SubCategory;
  currentValue: number;
  /** 当前占「参与再平衡总市值」的比例 */
  currentRatio: number;
  targetRatio: number;
  status: RebalanceStatus;
  /** 低配缺口：为正表示需要补的金额 */
  gap: number;
  /** 建议买入金额 */
  suggestBuy: number;
  /** 买入后预计占比 */
  postRatio: number;
}

export interface RebalancePlan {
  /** 全部资产总市值 */
  total: number;
  /** 参与再平衡的总市值 */
  rebalanceTotal: number;
  plans: SubCategoryPlan[];
}

/**
 * 输入本月新增资金 newMoney >= 0：
 * gap_i = (rebalanceTotal + newMoney) * target_i - value_i
 * 仅 gap_i > 0 的分类按 gap_i / sum(positive gaps) * newMoney 分配，其余为 0。
 */
export function planRebalance(
  data: PortfolioData,
  newMoney: number,
): RebalancePlan {
  const cfg = data.rebalanceConfig;
  const scValues = subCategoryValueMap(data);
  const total = totalValue(data);
  const rebalanceTotal = rebalanceTotalValue(data);
  const money = Math.max(0, newMoney);
  const projectedTotal = rebalanceTotal + money;

  const includedSc = data.subCategories.filter((sc) =>
    subCategoryInRebalance(data, sc),
  );

  const plans: SubCategoryPlan[] = includedSc.map((sc) => {
    const value = scValues.get(sc.id) ?? 0;
    const currentRatio = rebalanceTotal > 0 ? value / rebalanceTotal : 0;
    const gap = projectedTotal * sc.targetRatio - value;
    return {
      subCategory: sc,
      currentValue: value,
      currentRatio,
      targetRatio: sc.targetRatio,
      status: rebalanceStatus(currentRatio, sc.targetRatio, cfg),
      gap,
      suggestBuy: 0,
      postRatio: currentRatio,
    };
  });

  const positiveGapSum = plans.reduce((s, p) => s + Math.max(0, p.gap), 0);
  for (const p of plans) {
    if (money > 0 && p.gap > 0 && positiveGapSum > 0) {
      p.suggestBuy = (p.gap / positiveGapSum) * money;
    }
    p.postRatio =
      projectedTotal > 0
        ? (p.currentValue + p.suggestBuy) / projectedTotal
        : 0;
  }

  return { total, rebalanceTotal, plans };
}

export function latestSnapshot(
  snapshots: MonthlySnapshot[],
): MonthlySnapshot | null {
  if (snapshots.length === 0) return null;
  return snapshots.reduce((a, b) => (a.date >= b.date ? a : b));
}
