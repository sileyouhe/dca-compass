import type { Holding, HoldingMarketMetrics } from './types';
import { getHoldingValue } from './rebalance';

export interface PricePoint {
  date: string;
  value: number;
}

export interface CategoryMarketMetrics {
  ret1mPct?: number;
  ret3mPct?: number;
  drawdown1yPct?: number;
  /** 分类下没有任何满 1 年历史的资产项时为 true */
  partialYear: boolean;
  coveredCount: number;
}

const DAY_MS = 86_400_000;

function parseDayMs(dateStr: string): number {
  return Date.parse(`${dateStr}T00:00:00Z`);
}

function daysBetween(fromDate: string, toDate: string): number {
  return Math.round((parseDayMs(toDate) - parseDayMs(fromDate)) / DAY_MS);
}

/** 东财时间戳为北京时间 00:00（对应 UTC 前一天 16:00），加 8 小时转 YYYY-MM-DD */
function msToCstDate(ms: number): string {
  return new Date(ms + 8 * 3_600_000).toISOString().slice(0, 10);
}

/**
 * 解析东方财富 pingzhongdata/{code}.js 里的 Data_netWorthTrend，
 * 通过每日回报率 equityReturn 累乘还原分红复权净值序列，避免分红除权失真。
 * 货币基金（含 Data_millionCopiesIncome）或无效响应返回 null。
 */
export function parseEastmoneyNetWorthTrend(jsText: string): PricePoint[] | null {
  if (/var\s+Data_millionCopiesIncome\s*=/.test(jsText)) {
    return null;
  }
  const match = jsText.match(/var\s+Data_netWorthTrend\s*=\s*(\[[\s\S]*?\]);/);
  if (!match) return null;

  let rawList: unknown;
  try {
    rawList = JSON.parse(match[1]);
  } catch {
    return null;
  }
  if (!Array.isArray(rawList) || rawList.length < 2) return null;

  interface RawItem {
    x: number;
    y: number;
    equityReturn?: number;
  }

  const valid: RawItem[] = [];
  for (const row of rawList) {
    if (!row || typeof row !== 'object') continue;
    const o = row as Record<string, unknown>;
    const x = Number(o.x);
    const y = Number(o.y);
    const er =
      o.equityReturn !== undefined && o.equityReturn !== null && o.equityReturn !== ''
        ? Number(o.equityReturn)
        : undefined;
    if (Number.isFinite(x) && Number.isFinite(y) && y > 0) {
      valid.push({
        x,
        y,
        equityReturn: er !== undefined && Number.isFinite(er) ? er : undefined,
      });
    }
  }
  if (valid.length < 2) return null;

  const maxX = valid[valid.length - 1].x;
  const cutoffX = maxX - 400 * DAY_MS;
  const recent = valid.filter((item) => item.x >= cutoffX);
  if (recent.length < 2) return null;

  const points: PricePoint[] = [];
  let adj = 100;
  for (let i = 0; i < recent.length; i++) {
    const cur = recent[i];
    if (i > 0) {
      if (cur.equityReturn !== undefined) {
        adj = adj * (1 + cur.equityReturn / 100);
      } else {
        const prev = recent[i - 1];
        adj = adj * (cur.y / prev.y);
      }
    }
    if (!Number.isFinite(adj) || adj <= 0) continue;
    points.push({ date: msToCstDate(cur.x), value: adj });
  }

  return points.length >= 2 ? points : null;
}

/**
 * 解析腾讯前复权日 K 接口（web.ifzq.gtimg.cn/appstock/app/fqkline/get）
 * rows 格式：[date, open, close, high, low, volume, ...]
 */
export function parseTencentQfqKline(
  json: unknown,
  prefixed: string,
): PricePoint[] | null {
  const dataObj = (json as { data?: Record<string, unknown> })?.data;
  if (!dataObj || typeof dataObj !== 'object') return null;
  const entry = dataObj[prefixed] as Record<string, unknown> | undefined;
  if (!entry || typeof entry !== 'object') return null;

  const rawRows = Array.isArray(entry.qfqday)
    ? entry.qfqday
    : Array.isArray(entry.day)
      ? entry.day
      : null;
  if (!rawRows || rawRows.length < 2) return null;

  const points: PricePoint[] = [];
  for (const row of rawRows) {
    if (!Array.isArray(row) || row.length < 3) continue;
    const date = String(row[0] ?? '').trim();
    const close = parseFloat(String(row[2] ?? ''));
    if (/^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(close) && close > 0) {
      points.push({ date, value: close });
    }
  }
  return points.length >= 2 ? points : null;
}

function findLookbackReturn(
  points: PricePoint[],
  last: PricePoint,
  lookbackDays: number,
  maxGapDays: number,
): number | undefined {
  let base: PricePoint | undefined;
  for (let i = points.length - 2; i >= 0; i--) {
    const diff = daysBetween(points[i].date, last.date);
    if (diff >= lookbackDays) {
      if (diff <= maxGapDays) base = points[i];
      break;
    }
  }
  if (!base || base.value <= 0) return undefined;
  return ((last.value / base.value) - 1) * 100;
}

/** 根据复权价格序列计算近 1 月、近 3 月涨跌幅与距近 1 年高点回撤 */
export function computeMetricsFromSeries(
  series: PricePoint[],
): HoldingMarketMetrics | null {
  const deduped = new Map<string, number>();
  for (const p of series) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(p.date) && Number.isFinite(p.value) && p.value > 0) {
      deduped.set(p.date, p.value);
    }
  }
  const sorted: PricePoint[] = [...deduped.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([date, value]) => ({ date, value }));

  if (sorted.length < 2) return null;

  const last = sorted[sorted.length - 1];
  const window1y = sorted.filter((p) => daysBetween(p.date, last.date) <= 366);
  if (window1y.length < 2) return null;

  let peak = 0;
  for (const p of window1y) {
    if (p.value > peak) peak = p.value;
  }

  const drawdown1yPct = peak > 0 ? ((last.value / peak) - 1) * 100 : undefined;
  const spanDays = daysBetween(window1y[0].date, last.date);
  const isFullYear = spanDays >= 300;

  return {
    asOfDate: last.date,
    ret1mPct: findLookbackReturn(sorted, last, 30, 55),
    ret3mPct: findLookbackReturn(sorted, last, 90, 120),
    drawdown1yPct:
      drawdown1yPct !== undefined ? Math.min(0, drawdown1yPct) : undefined,
    isFullYear,
  };
}

function weightedAverage(
  items: Array<{ value: number; metric?: number }>,
): number | undefined {
  let wSum = 0;
  let mSum = 0;
  for (const item of items) {
    if (item.metric !== undefined && Number.isFinite(item.metric) && item.value > 0) {
      wSum += item.value;
      mSum += item.value * item.metric;
    }
  }
  return wSum > 0 ? mSum / wSum : undefined;
}

/**
 * 方案 A：按当前持仓市值对同一个二级分类下的非现金资产项加权汇总市场温度。
 * 优先仅用历史满 1 年（isFullYear）的资产项计算 1 年高点回撤，避免新成立基金拉偏分类回撤。
 */
export function aggregateSubCategoryMetrics(
  holdings: Holding[],
): CategoryMarketMetrics | null {
  const valid = holdings
    .filter((h) => h.source !== 'cash' && h.marketMetrics)
    .map((h) => ({
      value: getHoldingValue(h),
      metrics: h.marketMetrics!,
    }))
    .filter((x) => x.value > 0);

  if (valid.length === 0) return null;

  const fullYearItems = valid.filter(
    (x) => x.metrics.isFullYear && x.metrics.drawdown1yPct !== undefined,
  );
  const drawdownPool = fullYearItems.length > 0 ? fullYearItems : valid;

  const ret1mPct = weightedAverage(
    valid.map((x) => ({ value: x.value, metric: x.metrics.ret1mPct })),
  );
  const ret3mPct = weightedAverage(
    valid.map((x) => ({ value: x.value, metric: x.metrics.ret3mPct })),
  );
  const drawdown1yPct = weightedAverage(
    drawdownPool.map((x) => ({ value: x.value, metric: x.metrics.drawdown1yPct })),
  );

  if (
    ret1mPct === undefined &&
    ret3mPct === undefined &&
    drawdown1yPct === undefined
  ) {
    return null;
  }

  return {
    ret1mPct,
    ret3mPct,
    drawdown1yPct,
    partialYear: fullYearItems.length === 0,
    coveredCount: valid.length,
  };
}
