import type {
  Bucket,
  PortfolioData,
  RebalanceConfig,
  SubCategory,
} from './types';

export function defaultBuckets(): Bucket[] {
  return [
    { id: 'flexible', name: '灵活取用', includeInRebalance: false, order: 0 },
    { id: 'stable', name: '稳健投资', includeInRebalance: true, order: 1 },
    { id: 'long_term', name: '长期投资', includeInRebalance: true, order: 2 },
  ];
}

let seq = 0;
function sc(
  bucketId: Bucket['id'],
  name: string,
  targetRatio: number,
): SubCategory {
  return { id: `sc_${bucketId}_${seq++}`, bucketId, name, targetRatio, order: seq };
}

/** 开箱即用的默认二级分类，参与再平衡部分目标比例合计 100% */
export function defaultSubCategories(): SubCategory[] {
  seq = 0;
  return [
    sc('flexible', '应急现金', 0),
    sc('stable', '债券基金', 0.15),
    sc('long_term', '红利低波', 0.25),
    sc('long_term', '恒生科技', 0.15),
    sc('long_term', '标普500', 0.15),
    sc('long_term', '纳斯达克', 0.15),
    sc('long_term', '欧洲', 0.05),
    sc('long_term', '日本', 0.05),
    sc('long_term', '黄金', 0.05),
  ];
}

export function defaultRebalanceConfig(): RebalanceConfig {
  return { absThreshold: 0.1, relThreshold: 0.5 };
}

export function createDefaultData(): PortfolioData {
  return {
    version: 1,
    buckets: defaultBuckets(),
    subCategories: defaultSubCategories(),
    holdings: [],
    codeCategoryMap: {},
    transactions: [],
    snapshots: [],
    rebalanceConfig: defaultRebalanceConfig(),
  };
}

export function newId(prefix = 'id'): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function todayStr(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
