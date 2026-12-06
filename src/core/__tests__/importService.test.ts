import { describe, expect, it } from 'vitest';
import type { Holding, PortfolioData } from '../types';
import { createDefaultData } from '../defaults';
import { applyEAccountImport, IGNORED_CATEGORY_ID } from '../importService';
import type { EAccountRow } from '../eAccountParser';

function h(p: Partial<Holding>): Holding {
  return {
    id: p.id ?? 'h_x',
    source: 'e_account',
    name: '标的',
    subCategoryId: 'sc1',
    shares: 0,
    latestPrice: 0,
    updatedAt: '2024-01-01',
    ...p,
  };
}

function row(p: Partial<EAccountRow>): EAccountRow {
  return {
    code: '000000',
    name: '示例基金',
    shares: 100,
    value: 100,
    ...p,
  };
}

function dataWith(holdings: Holding[]): PortfolioData {
  const d = createDefaultData();
  return {
    ...d,
    holdings,
    codeCategoryMap: { '110011': 'sc1', '220022': 'sc1' },
  };
}

describe('applyEAccountImport（E 账户全量导入）', () => {
  it('更新已存在标的：官方份额/净值覆盖，待对账增量清零', () => {
    const base = dataWith([
      h({
        id: 'h1',
        code: '110011',
        shares: 500,
        latestPrice: 1.0,
        pendingDeltaAmount: 800,
      }),
    ]);
    const { next, added, updated, removed } = applyEAccountImport(base, [
      row({ code: '110011', shares: 1200, nav: 1.5, navDate: '2024-02-01', value: 1800 }),
    ]);
    const uh = next.holdings.find((x) => x.id === 'h1')!;
    expect(uh.shares).toBe(1200);
    expect(uh.latestPrice).toBeCloseTo(1.5);
    expect(uh.priceDate).toBe('2024-02-01');
    expect(uh.pendingDeltaAmount).toBe(0);
    expect(uh.eAccountValue).toBe(1800);
    expect({ added, updated, removed }).toEqual({ added: 0, updated: 1, removed: 0 });
    expect(next.lastEAccountImportAt).toBeTruthy();
  });

  it('本次导出中缺失的 e_account 标的视为清仓移除，归类记忆保留', () => {
    const base = dataWith([
      h({ id: 'h1', code: '110011', shares: 500, latestPrice: 1.0 }),
      h({ id: 'h2', code: '220022', shares: 300, latestPrice: 2.0 }),
      h({ id: 'h3', source: 'exchange', code: '510300', shares: 100, latestPrice: 4 }),
      h({ id: 'h4', source: 'cash', name: '活期', amount: 5000 }),
    ]);
    // 导出表中只剩 110011
    const { next, removed } = applyEAccountImport(base, [
      row({ code: '110011', shares: 500, nav: 1.0, value: 500 }),
    ]);
    expect(removed).toBe(1);
    expect(next.holdings.map((x) => x.id).sort()).toEqual(['h1', 'h3', 'h4']);
    // codeCategoryMap 中 220022 的历史归类保留（将来买回自动匹配）
    expect(next.codeCategoryMap['220022']).toBe('sc1');
    // 场内/现金标的不受全量导出影响
    expect(next.holdings.find((x) => x.id === 'h3')).toBeTruthy();
    expect(next.holdings.find((x) => x.id === 'h4')).toBeTruthy();
  });

  it('新基金按 extraMapping 归类新增，并写入 codeCategoryMap', () => {
    const base = dataWith([]);
    const { next, added } = applyEAccountImport(
      base,
      [row({ code: '330033', shares: 88, nav: 2.0, navDate: '2024-02-01', value: 176 })],
      { '330033': 'sc_gold' },
    );
    expect(added).toBe(1);
    const nh = next.holdings[0];
    expect(nh.code).toBe('330033');
    expect(nh.subCategoryId).toBe('sc_gold');
    expect(nh.shares).toBe(88);
    expect(nh.latestPrice).toBe(2.0);
    expect(next.codeCategoryMap['330033']).toBe('sc_gold');
  });

  it('标记 __ignore__ 的基金不导入，映射永久记住', () => {
    const base = dataWith([]);
    const { next, added } = applyEAccountImport(
      base,
      [
        row({ code: '440044', shares: 0.01, nav: 1.0, value: 0.01 }),
        row({ code: '550055', shares: 100, nav: 1.0, value: 100 }),
      ],
      { '440044': IGNORED_CATEGORY_ID, '550055': 'sc1' },
    );
    expect(added).toBe(1);
    expect(next.holdings.find((x) => x.code === '440044')).toBeUndefined();
    expect(next.holdings.find((x) => x.code === '550055')).toBeTruthy();
    // 忽略映射写入 codeCategoryMap，下次导入不再询问
    expect(next.codeCategoryMap['440044']).toBe(IGNORED_CATEGORY_ID);
  });

  it('曾导入过的基金标记 __ignore__ 后按清仓移除，不报错', () => {
    const base = dataWith([
      h({ id: 'h1', code: '110011', shares: 500, latestPrice: 1.0 }),
    ]);
    // codeCategoryMap 已有 110011 → sc1，本次标记为忽略
    const { next, removed } = applyEAccountImport(
      base,
      [row({ code: '110011', shares: 500, nav: 1.0, value: 500 })],
      { '110011': IGNORED_CATEGORY_ID },
    );
    expect(removed).toBe(1);
    expect(next.holdings.find((x) => x.code === '110011')).toBeUndefined();
    expect(next.codeCategoryMap['110011']).toBe(IGNORED_CATEGORY_ID);
    // 再次导入同一批数据：忽略记忆生效，不再新增也不报错
    const again = applyEAccountImport(next, [
      row({ code: '110011', shares: 500, nav: 1.0, value: 500 }),
    ]);
    expect(again.added).toBe(0);
    expect(again.next.holdings).toHaveLength(0);
  });

  it('manual_fund 不在导出表中时保留不动（不按清仓移除）', () => {
    const base = dataWith([
      h({ id: 'h1', code: '110011', shares: 500, latestPrice: 1.0 }),
      h({ id: 'h2', source: 'manual_fund', code: '220022', shares: 300, latestPrice: 2.0 }),
      h({ id: 'h3', code: '330033', shares: 10, latestPrice: 1.0 }),
    ]);
    // 导出表只剩 110011：e_account 的 330033 被清仓移除，manual_fund 220022 保留
    const { next, removed } = applyEAccountImport(base, [
      row({ code: '110011', shares: 500, nav: 1.0, value: 500 }),
    ]);
    expect(removed).toBe(1);
    const mf = next.holdings.find((x) => x.id === 'h2')!;
    expect(mf.source).toBe('manual_fund');
    expect(mf.shares).toBe(300);
    expect(mf.latestPrice).toBe(2.0);
    expect(next.holdings.find((x) => x.id === 'h3')).toBeUndefined();
    expect(next.holdings.map((x) => x.id).sort()).toEqual(['h1', 'h2']);
  });

  it('导出表出现同代码时 manual_fund 自动升级合并为 e_account', () => {
    const base = dataWith([
      h({
        id: 'h1',
        source: 'manual_fund',
        code: '220022',
        name: '手动录入名',
        subCategoryId: 'sc1',
        shares: 100,
        latestPrice: 2.0,
      }),
    ]);
    const { next, added, updated, removed } = applyEAccountImport(base, [
      row({
        code: '220022',
        name: '官方基金名',
        shares: 800,
        nav: 2.5,
        navDate: '2024-02-01',
        value: 2000,
      }),
    ]);
    expect({ added, updated, removed }).toEqual({ added: 0, updated: 1, removed: 0 });
    expect(next.holdings).toHaveLength(1);
    const uh = next.holdings[0];
    expect(uh.id).toBe('h1');
    expect(uh.source).toBe('e_account');
    expect(uh.name).toBe('官方基金名');
    expect(uh.shares).toBe(800);
    expect(uh.latestPrice).toBe(2.5);
    expect(uh.eAccountValue).toBe(2000);
    // 归类优先使用映射（mapping['220022'] = 'sc1' 与原分类一致）
    expect(uh.subCategoryId).toBe('sc1');
  });

  it('无归类的代码跳过、所有 e_account 待对账增量清零', () => {
    const base = dataWith([
      h({ id: 'h1', code: '110011', shares: 500, latestPrice: 1.0, pendingDeltaAmount: 300 }),
    ]);
    // 行里有 110011 和无归类的 999999
    const { next, added, updated } = applyEAccountImport(base, [
      row({ code: '110011', shares: 500, nav: 1.0, value: 500 }),
      row({ code: '999999', shares: 10, nav: 1.0, value: 10 }),
    ]);
    expect({ added, updated }).toEqual({ added: 0, updated: 1 });
    expect(next.holdings.find((x) => x.code === '999999')).toBeUndefined();
    expect(next.holdings.find((x) => x.id === 'h1')!.pendingDeltaAmount).toBe(0);
  });
});
