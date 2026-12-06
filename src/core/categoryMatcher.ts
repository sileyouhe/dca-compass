import type { SubCategory } from './types';

/**
 * 本地智能预匹配：根据基金名称猜测二级分类。
 * 第一层：内置常见指数/资产同义词组（按特异性从高到低）——基金名命中某组，
 *        且存在二级分类名也命中同组，返回该分类（同组内名称最长者优先）。
 * 第二层：通用兜底——二级分类名（≥2 字）本身是基金名的子串（适配
 *        「医药」「半导体」「消费」等用户自定义分类）。
 */

const KEYWORD_GROUPS: string[][] = [
  ['标普500', '标普', 's&p'],
  ['纳斯达克', '纳指', 'nasdaq'],
  ['恒生科技', '恒科'],
  ['红利低波', '红利', '低波'],
  ['黄金', '贵金属'],
  ['欧洲', '德国', 'dax', '法国'],
  ['日本', '日经', '东证'],
  ['沪深300'],
  ['中证500'],
  ['中证1000'],
  ['创业板'],
  ['科创50', '科创'],
  ['货币', '余额宝', '现金', '添益'],
  ['纯债', '短债', '中短债', '国债', '利率债', '信用债', '同业存单', '债券', '债'],
];

export function suggestSubCategory(
  fundName: string,
  subCategories: SubCategory[],
): string | undefined {
  const name = fundName.toLowerCase();

  // 第一层：同义词组（特异性从高到低，先命中先返回）
  for (const group of KEYWORD_GROUPS) {
    const kws = group.map((k) => k.toLowerCase());
    if (!kws.some((k) => name.includes(k))) continue;
    const candidates = subCategories.filter((sc) => {
      const scName = sc.name.toLowerCase();
      return kws.some((k) => scName.includes(k));
    });
    if (candidates.length > 0) {
      // 名称最长者优先（更具体），平级按原顺序
      const idx = new Map(subCategories.map((s, i) => [s.id, i]));
      candidates.sort(
        (a, b) =>
          b.name.trim().length - a.name.trim().length ||
          (idx.get(a.id) ?? 0) - (idx.get(b.id) ?? 0),
      );
      return candidates[0].id;
    }
  }

  // 第二层：二级分类名本身是基金名子串（名称长的优先，避免短名误中）
  const custom = [...subCategories]
    .filter((sc) => sc.name.trim().length >= 2)
    .sort((a, b) => b.name.trim().length - a.name.trim().length);
  for (const sc of custom) {
    if (name.includes(sc.name.trim().toLowerCase())) return sc.id;
  }
  return undefined;
}
