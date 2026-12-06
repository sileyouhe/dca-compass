import { describe, expect, it } from 'vitest';
import type { SubCategory } from '../types';
import { suggestSubCategory } from '../categoryMatcher';
import { defaultSubCategories } from '../defaults';

function sc(id: string, name: string): SubCategory {
  return { id, bucketId: 'long_term', name, targetRatio: 0, order: 0 };
}

/** 模拟默认二级分类：应急现金/债券基金/红利低波/恒生科技/标普500/纳斯达克/欧洲/日本/黄金 */
const defaults = defaultSubCategories();
const idOf = (name: string) => defaults.find((s) => s.name === name)!.id;

describe('suggestSubCategory 第一层：内置同义词组', () => {
  const cases: [string, string][] = [
    ['易方达标普500ETF联接(QDII)', '标普500'],
    ['广发纳斯达克100ETF联接', '纳斯达克'],
    ['华夏恒生科技ETF(QDII)', '恒生科技'],
    ['华泰柏瑞中证红利低波ETF', '红利低波'],
    ['嘉实中证红利ETF', '红利低波'], // 「红利」命中红利低波组
    ['华安德国(DAX)ETF', '欧洲'],
    ['法国CAC40联接', '欧洲'],
    ['易方达日经225ETF', '日本'],
    ['博时黄金ETF', '黄金'],
    ['上投摩根亚太优势混合', undefined as unknown as string],
  ];
  for (const [fund, expected] of cases) {
    it(`${fund} → ${expected}`, () => {
      const r = suggestSubCategory(fund, defaults);
      if (expected === undefined) expect(r).toBeUndefined();
      else expect(r).toBe(idOf(expected));
    });
  }

  it('纯债/短债/同业存单 → 债券基金', () => {
    expect(suggestSubCategory('博时富瑞纯债债券', defaults)).toBe(idOf('债券基金'));
    expect(suggestSubCategory('嘉实超短债债券', defaults)).toBe(idOf('债券基金'));
    expect(suggestSubCategory('富国同业存单指数7天持有', defaults)).toBe(
      idOf('债券基金'),
    );
  });

  it('货币基金 → 应急现金', () => {
    expect(suggestSubCategory('天弘余额宝货币市场基金', defaults)).toBe(
      idOf('应急现金'),
    );
    expect(suggestSubCategory('易方达易理财货币A', defaults)).toBe(
      idOf('应急现金'),
    );
  });

  it('标普500 不误匹配中证500（同义词组按特异性排序）', () => {
    const subs = [sc('sp', '标普500'), sc('zz500', '中证500')];
    expect(suggestSubCategory('易方达标普500ETF联接', subs)).toBe('sp');
    expect(suggestSubCategory('嘉实中证500ETF', subs)).toBe('zz500');
    // 只有「中证500」分类时，标普500基金不应被硬塞进去
    expect(
      suggestSubCategory('易方达标普500ETF联接', [sc('zz500', '中证500')]),
    ).toBeUndefined();
  });

  it('基金名命中组词但无对应分类时继续向下兜底或返回 undefined', () => {
    // 「美股」分类不含任何同义词组关键词 → 不为标普500匹配它
    expect(suggestSubCategory('易方达标普500ETF', [sc('us', '美股')])).toBeUndefined();
  });
});

describe('suggestSubCategory 第二层：自定义分类子串兜底', () => {
  it('用户自定义分类（半导体/医药）通过名称子串命中', () => {
    const subs = [
      ...defaults,
      sc('semi', '半导体'),
      sc('med', '医药'),
    ];
    expect(suggestSubCategory('国联安中证全指半导体ETF', subs)).toBe('semi');
    expect(suggestSubCategory('招商国证生物医药指数A', subs)).toBe('med');
  });

  it('无任何匹配返回 undefined', () => {
    expect(suggestSubCategory('某某新兴产业灵活配置混合', defaults)).toBeUndefined();
    expect(suggestSubCategory('', defaults)).toBeUndefined();
  });
});
