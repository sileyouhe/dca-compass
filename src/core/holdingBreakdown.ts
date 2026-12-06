import type { Holding } from './types';
import { getHoldingValue } from './rebalance';

/** 常见指数/风格子分组识别规则（从特异到宽泛） */
const GROUP_RULES: Array<{ label: string; keywords: string[] }> = [
  { label: '标普500', keywords: ['标普', 's&p'] },
  { label: '纳斯达克', keywords: ['纳斯达克', '纳指', 'nasdaq'] },
  { label: '道琼斯', keywords: ['道琼斯', '道指'] },
  { label: '罗素2000', keywords: ['罗素'] },
  { label: '恒生科技', keywords: ['恒生科技', '恒科'] },
  { label: '恒生指数', keywords: ['恒生指数', '恒指'] },
  { label: '中概互联', keywords: ['中概'] },
  { label: '红利低波', keywords: ['红利低波'] },
  { label: '港股红利', keywords: ['港股通红利', '港股红利', '恒生红利'] },
  { label: '红利', keywords: ['红利'] },
  { label: '沪深300', keywords: ['沪深300'] },
  { label: '中证500', keywords: ['中证500'] },
  { label: '中证1000', keywords: ['中证1000'] },
  { label: '创业板', keywords: ['创业板'] },
  { label: '科创50', keywords: ['科创50', '科创'] },
  { label: '短债', keywords: ['超短债', '短债'] },
  { label: '同业存单', keywords: ['同业存单'] },
  { label: '国债/利率债', keywords: ['国债', '利率债', '政金债'] },
  { label: '纯债', keywords: ['纯债', '信用债', '债券'] },
  { label: '黄金', keywords: ['黄金', '贵金属'] },
  { label: '欧洲', keywords: ['欧洲', '德国', 'dax', '法国'] },
  { label: '日本', keywords: ['日本', '日经', '东证'] },
];

/**
 * 识别标的在所属二级分类下的子主题（如 标普500 / 纳斯达克）：
 * 优先使用用户手动指定的 holding.tag；留空时按名称关键词自动识别。
 */
export function inferHoldingGroup(holding: Holding): string | undefined {
  const manual = holding.tag?.trim();
  if (manual) return manual;

  const lower = holding.name.toLowerCase();
  for (const rule of GROUP_RULES) {
    if (rule.keywords.some((kw) => lower.includes(kw))) {
      return rule.label;
    }
  }
  return undefined;
}

export interface SubCategoryGroupStat {
  label: string;
  value: number;
  ratio: number;
  count: number;
}

export interface SubCategoryGroupSummary {
  groups: SubCategoryGroupStat[];
  /** 仅当存在 ≥2 个分组且至少 1 个非「其他」分组时，才值得展示子分组聚合条 */
  meaningful: boolean;
}

const OTHER_GROUP = '其他';

/** 汇总同一个二级分类下各子主题的市值与类内占比 */
export function summarizeSubCategoryGroups(
  holdings: Holding[],
  subTotal: number,
): SubCategoryGroupSummary {
  if (subTotal <= 0 || holdings.length === 0) {
    return { groups: [], meaningful: false };
  }

  const acc = new Map<string, { value: number; count: number }>();
  for (const h of holdings) {
    const label = inferHoldingGroup(h) ?? OTHER_GROUP;
    const prev = acc.get(label) ?? { value: 0, count: 0 };
    acc.set(label, {
      value: prev.value + getHoldingValue(h),
      count: prev.count + 1,
    });
  }

  const groups: SubCategoryGroupStat[] = [...acc.entries()]
    .map(([label, { value, count }]) => ({
      label,
      value,
      ratio: subTotal > 0 ? value / subTotal : 0,
      count,
    }))
    .sort((a, b) => {
      if (a.label === OTHER_GROUP && b.label !== OTHER_GROUP) return 1;
      if (b.label === OTHER_GROUP && a.label !== OTHER_GROUP) return -1;
      return b.value - a.value;
    });

  const meaningful =
    groups.length >= 2 && groups.some((g) => g.label !== OTHER_GROUP);

  return { groups, meaningful };
}
