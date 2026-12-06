import type { PortfolioData } from './types';
import type { EAccountRow } from './eAccountParser';
import { newId } from './defaults';

/**
 * 归类弹窗中的特殊选项：忽略此基金（不导入）。
 * 用于清仓后残留的 ¥0.01 ~ ¥0.17 零头基金等。映射会记入 codeCategoryMap
 * 永久生效：下次导入不再弹窗询问；已导入过的持仓在下次导入时按清仓移除。
 */
export const IGNORED_CATEGORY_ID = '__ignore__';

/**
 * E 账户全量导入（纯函数，便于测试）：
 * - 基金 E 账户导出的是全量场外持仓：旧持仓中未出现在本次导出的 e_account
 *   标的视为已清仓，自动移除（codeCategoryMap 中的历史归类保留，买回后自动匹配）。
 * - 导入完成时清零所有 e_account 标的的 pendingDeltaAmount（官方份额已覆盖）。
 */
export interface EAccountImportResult {
  next: PortfolioData;
  added: number;
  updated: number;
  /** 因不在本次导出中而被移除的已清仓标的数 */
  removed: number;
}

export function applyEAccountImport(
  base: PortfolioData,
  rows: EAccountRow[],
  extraMapping: Record<string, string> = {},
): EAccountImportResult {
  const now = new Date().toISOString();
  const mapping = { ...base.codeCategoryMap, ...extraMapping };
  // 被标记为「忽略」的代码不参与导入：若此前已导入过，也按清仓移除
  const importedCodes = new Set(
    rows
      .filter((r) => mapping[r.code] !== IGNORED_CATEGORY_ID)
      .map((r) => r.code),
  );

  let removed = 0;
  const holdings = base.holdings
    .filter((h) => {
      if (h.source === 'e_account' && h.code && !importedCodes.has(h.code)) {
        removed++;
        return false;
      }
      return true;
    })
    .map((h) =>
      h.source === 'e_account'
        ? { ...h, pendingDeltaAmount: 0, updatedAt: now }
        : h,
    );

  let added = 0;
  let updated = 0;
  for (const row of rows) {
    const subCategoryId = mapping[row.code];
    if (!subCategoryId || subCategoryId === IGNORED_CATEGORY_ID) continue;
    // manual_fund 同代码命中时自动升级合并为 e_account（官方份额覆盖）；
    // 未出现在导出表中的 manual_fund 则保留不动（不被清仓移除）
    const idx = holdings.findIndex(
      (h) =>
        (h.source === 'e_account' || h.source === 'manual_fund') &&
        h.code === row.code,
    );
    if (idx >= 0) {
      const h = holdings[idx];
      holdings[idx] = {
        ...h,
        source: 'e_account',
        name: row.name || h.name,
        subCategoryId,
        shares: row.shares,
        latestPrice: row.nav ?? h.latestPrice,
        priceDate: row.navDate ?? h.priceDate,
        quoteStatus: 'manual',
        eAccountNav: row.nav,
        eAccountNavDate: row.navDate,
        eAccountValue: row.value,
        pendingDeltaAmount: 0,
        updatedAt: now,
      };
      updated++;
    } else {
      holdings.push({
        id: newId('h'),
        source: 'e_account',
        code: row.code,
        name: row.name,
        subCategoryId,
        shares: row.shares,
        latestPrice: row.nav ?? 0,
        priceDate: row.navDate,
        quoteStatus: 'manual',
        pendingDeltaAmount: 0,
        eAccountNav: row.nav,
        eAccountNavDate: row.navDate,
        eAccountValue: row.value,
        updatedAt: now,
      });
      added++;
    }
  }

  return {
    next: {
      ...base,
      holdings,
      codeCategoryMap: mapping,
      lastEAccountImportAt: now,
    },
    added,
    updated,
    removed,
  };
}
