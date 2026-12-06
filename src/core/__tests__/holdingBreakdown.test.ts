import { describe, expect, it } from 'vitest';
import type { Holding } from '../types';
import {
  inferHoldingGroup,
  summarizeSubCategoryGroups,
} from '../holdingBreakdown';

function makeHolding(p: Partial<Holding>): Holding {
  return {
    id: p.id ?? 'h1',
    source: p.source ?? 'e_account',
    name: p.name ?? '测试基金',
    subCategoryId: p.subCategoryId ?? 'sp',
    shares: p.shares ?? 100,
    latestPrice: p.latestPrice ?? 1,
    updatedAt: '2026-12-06',
    ...p,
  };
}

describe('inferHoldingGroup', () => {
  it('自动识别常见美股与宽基名称', () => {
    expect(inferHoldingGroup(makeHolding({ name: '博时标普500ETF' }))).toBe('标普500');
    expect(inferHoldingGroup(makeHolding({ name: '天弘纳斯达克100指数(QDII)C' }))).toBe('纳斯达克');
    expect(inferHoldingGroup(makeHolding({ name: '国泰纳指ETF' }))).toBe('纳斯达克');
    expect(inferHoldingGroup(makeHolding({ name: '华安德国(DAX)ETF' }))).toBe('欧洲');
  });

  it('用户手动 tag 优先级高于自动识别', () => {
    expect(
      inferHoldingGroup(makeHolding({ name: '易方达标普500ETF', tag: '标普等权' })),
    ).toBe('标普等权');
  });

  it('无法识别且无 tag 时返回 undefined', () => {
    expect(inferHoldingGroup(makeHolding({ name: '某某全球精选混合' }))).toBeUndefined();
  });
});

describe('summarizeSubCategoryGroups', () => {
  it('合并后正确聚合多只标普与多只纳指并标记 meaningful', () => {
    const holdings = [
      makeHolding({ id: '1', name: '易方达标普500ETF联接A', shares: 150, latestPrice: 1 }),
      makeHolding({ id: '2', name: '广发纳斯达克100ETF联接A', shares: 250, latestPrice: 1 }),
      makeHolding({ id: '3', name: '摩根纳指100指数A', shares: 100, latestPrice: 1 }),
    ];
    const summary = summarizeSubCategoryGroups(holdings, 500);
    expect(summary.meaningful).toBe(true);
    expect(summary.groups).toHaveLength(2);
    expect(summary.groups[0]).toMatchObject({ label: '纳斯达克', value: 350, count: 2 });
    expect(summary.groups[0].ratio).toBeCloseTo(0.7);
    expect(summary.groups[1]).toMatchObject({ label: '标普500', value: 150, count: 1 });
    expect(summary.groups[1].ratio).toBeCloseTo(0.3);
  });

  it('单一主题多只基金时 meaningful 为 false', () => {
    const holdings = [
      makeHolding({ id: '1', name: '博时黄金ETF', shares: 100, latestPrice: 1 }),
      makeHolding({ id: '2', name: '华安黄金易ETF联接C', shares: 200, latestPrice: 1 }),
    ];
    const summary = summarizeSubCategoryGroups(holdings, 300);
    expect(summary.meaningful).toBe(false);
    expect(summary.groups).toHaveLength(1);
  });

  it('未识别标的一起归为「其他」且排在最后', () => {
    const holdings = [
      makeHolding({ id: '1', name: '某某未知美股基金', shares: 400, latestPrice: 1 }),
      makeHolding({ id: '2', name: '广发标普500ETF', shares: 100, latestPrice: 1 }),
    ];
    const summary = summarizeSubCategoryGroups(holdings, 500);
    expect(summary.meaningful).toBe(true);
    expect(summary.groups[0].label).toBe('标普500');
    expect(summary.groups[1].label).toBe('其他');
  });
});
