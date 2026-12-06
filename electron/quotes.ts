/**
 * 行情拉取模块（纯 Node，无 Electron 依赖）。
 * 同时被 Electron 主进程、Vite dev server middleware 与 Vitest 复用。
 *
 * 1. 场外公募基金净值：东方财富 lsjz 接口（已实测可用）
 *    GET https://api.fund.eastmoney.com/f10/lsjz?fundCode={code}&pageIndex=1&pageSize=1
 * 2. 场内 ETF / A 股行情：腾讯财经（已实测可用，GBK 编码）
 *    GET https://qt.gtimg.cn/q=sh510300,sz159915
 */

import type { HoldingMarketMetrics } from '../src/core/types';
import {
  computeMetricsFromSeries,
  parseEastmoneyNetWorthTrend,
  parseTencentQfqKline,
} from '../src/core/marketMetrics';

export interface FundQuoteResult {
  code: string;
  ok: boolean;
  name?: string;
  nav?: number;
  navDate?: string;
  dailyChangePct?: number;
  isMoneyFund?: boolean;
  error?: string;
}

export interface ExchangeQuoteResult {
  /** 用户输入的原始代码（不带交易所前缀） */
  code: string;
  /** 带交易所前缀的代码，如 sh510300 */
  prefixed?: string;
  ok: boolean;
  name?: string;
  price?: number;
  /** YYYY-MM-DD */
  date?: string;
  changePct?: number;
  error?: string;
}

export interface QuoteProgressEvent {
  kind: 'fund' | 'exchange' | 'fund_history' | 'exchange_history';
  code?: string;
  ok?: boolean;
  completed: number;
  total: number;
  error?: string;
}

export interface HistoryMetricsResult {
  code: string;
  ok: boolean;
  metrics?: HoldingMarketMetrics;
  skipped?: boolean;
  error?: string;
}

const FUND_API = 'https://api.fund.eastmoney.com/f10/lsjz';
const FUND_TREND_API = 'https://fund.eastmoney.com/pingzhongdata';
const FUND_SEARCH_API =
  'https://fundsuggest.eastmoney.com/FundSearch/api/FundSearchAPI.ashx';
const EXCHANGE_API = 'https://qt.gtimg.cn/q=';
const EXCHANGE_KLINE_API = 'https://web.ifzq.gtimg.cn/appstock/app/fqkline/get';
const FUND_TIMEOUT_MS = 8000;
const HISTORY_TIMEOUT_MS = 10000;
const FUND_CONCURRENCY = 6;
const EXCHANGE_TIMEOUT_MS = 15000;

const DEFAULT_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
};

/* ---------------------------------- 工具 ---------------------------------- */

async function mapPool<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let cursor = 0;
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (cursor < items.length) {
        const idx = cursor++;
        out[idx] = await fn(items[idx]);
      }
    },
  );
  await Promise.all(workers);
  return out;
}

function toNumber(raw: unknown): number | undefined {
  if (raw === null || raw === undefined) return undefined;
  const n = parseFloat(String(raw).replace(/[,\s]/g, ''));
  return Number.isFinite(n) ? n : undefined;
}

/* ------------------------------- 场外基金净值 ------------------------------ */

/** 解析东方财富 lsjz 接口返回的 JSON（可独立测试） */
export function parseLsjzJson(code: string, json: unknown): FundQuoteResult {
  const item = (json as { Data?: { LSJZList?: Array<Record<string, unknown>> } })
    ?.Data?.LSJZList?.[0];
  if (!item) {
    return { code, ok: false, error: '接口未返回净值数据' };
  }
  // NAVTYPE "2" 为货币基金：单位净值固定按 1.0 处理
  const isMoneyFund = String(item.NAVTYPE ?? '') === '2';
  const nav = isMoneyFund ? 1 : toNumber(item.DWJZ);
  const navDate = item.FSRQ ? String(item.FSRQ) : undefined;
  const dailyChangePct = toNumber(item.JZZZL);
  if (!isMoneyFund && (nav === undefined || nav <= 0)) {
    return { code, ok: false, navDate, error: '净值数据无效' };
  }
  return {
    code,
    ok: true,
    nav,
    navDate,
    dailyChangePct,
    isMoneyFund,
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchOneFundOnce(code: string): Promise<FundQuoteResult> {
  try {
    const url = `${FUND_API}?fundCode=${encodeURIComponent(code)}&pageIndex=1&pageSize=1`;
    const res = await fetch(url, {
      headers: {
        ...DEFAULT_HEADERS,
        Referer: 'https://fundf10.eastmoney.com/',
      },
      signal: AbortSignal.timeout(FUND_TIMEOUT_MS),
    });
    if (!res.ok) {
      return { code, ok: false, error: `HTTP ${res.status}` };
    }
    const json = await res.json();
    return parseLsjzJson(code, json);
  } catch (err) {
    return {
      code,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/** 单只失败后间隔 300ms 轻量重试 1 次（东财 lsjz 并发下偶发超时） */
async function fetchOneFund(code: string): Promise<FundQuoteResult> {
  const first = await fetchOneFundOnce(code);
  if (first.ok) return first;
  await sleep(300);
  return fetchOneFundOnce(code);
}

/**
 * 解析东财 FundSearchAPI 返回 JSON，取基金名称。
 * Datas 数组中找 CODE === code 的项（找不到取首项），取 NAME 或 FundBaseInfo.SHORTNAME。
 */
export function parseFundSearchName(
  code: string,
  json: unknown,
): string | undefined {
  const datas = (json as { Datas?: unknown[] })?.Datas;
  if (!Array.isArray(datas) || datas.length === 0) return undefined;
  const itemOf = (d: unknown) => (d && typeof d === 'object' ? (d as Record<string, unknown>) : {});
  const pick =
    datas.find((d) => {
      const o = itemOf(d);
      return String(o.CODE ?? o.Code ?? o.code ?? '') === code;
    }) ?? datas[0];
  const o = itemOf(pick);
  const base = itemOf(o.FundBaseInfo);
  const name = o.NAME ?? o.Name ?? o.name ?? base.SHORTNAME ?? base.ShortName;
  return name ? String(name) : undefined;
}

async function fetchFundName(code: string): Promise<string | undefined> {
  try {
    const url = `${FUND_SEARCH_API}?m=1&key=${encodeURIComponent(code)}`;
    const res = await fetch(url, {
      headers: {
        ...DEFAULT_HEADERS,
        Referer: 'https://fund.eastmoney.com/',
      },
      signal: AbortSignal.timeout(FUND_TIMEOUT_MS),
    });
    if (!res.ok) return undefined;
    return parseFundSearchName(code, await res.json());
  } catch {
    return undefined;
  }
}

/** 批量拉取场外公募基金净值，单只失败不影响整体 */
export async function fetchFundQuotes(
  codes: string[],
  onProgress?: (ev: QuoteProgressEvent) => void,
): Promise<FundQuoteResult[]> {
  const unique = [...new Set(codes.map((c) => c.trim()).filter(Boolean))];
  if (unique.length === 0) return [];
  let completed = 0;
  const [results, name] = await Promise.all([
    mapPool(unique, FUND_CONCURRENCY, async (code) => {
      const r = await fetchOneFund(code);
      completed++;
      onProgress?.({
        kind: 'fund',
        code,
        ok: r.ok,
        completed,
        total: unique.length,
        error: r.error,
      });
      return r;
    }),
    // 仅单只查询（新增资产项点「查行情」场景）时并行补全名称，不拖慢批量刷新
    unique.length === 1 ? fetchFundName(unique[0]) : Promise.resolve(undefined),
  ]);
  if (name && results.length === 1 && !results[0].name) {
    results[0] = { ...results[0], name };
  }
  return results;
}

/* ------------------------------ 场内 ETF / A股 ---------------------------- */

/**
 * 交易所前缀规则：
 * 5/6 开头 → sh；0/1/2/3 开头 → sz；4/8/9 开头 → bj；
 * 已有 sh/sz/bj/hk 前缀则保留。
 */
export function prefixExchangeCode(code: string): string {
  const c = code.trim().toLowerCase();
  if (/^(sh|sz|bj|hk)/.test(c)) return c;
  const first = c[0];
  if (first === '5' || first === '6') return `sh${c}`;
  if (first === '0' || first === '1' || first === '2' || first === '3') {
    return `sz${c}`;
  }
  if (first === '4' || first === '8' || first === '9') return `bj${c}`;
  return c;
}

/** 解析腾讯财经批量行情文本（需先 GBK 解码，可独立测试） */
export function parseTencentQuotes(text: string): ExchangeQuoteResult[] {
  const results: ExchangeQuoteResult[] = [];
  const re = /v_([a-zA-Z]{2}\w*)\s*=\s*"([^"]*)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const prefixed = m[1].toLowerCase();
    const parts = m[2].split('~');
    const name = parts[1] ? String(parts[1]) : undefined;
    const rawCode = parts[2] ? String(parts[2]) : prefixed.replace(/^[a-z]{2}/, '');
    // parts[3] 最新价，为 0 或空时回退 parts[4] 昨收
    let price = toNumber(parts[3]);
    if (!price || price <= 0) price = toNumber(parts[4]);
    const ts = parts[30] ? String(parts[30]) : '';
    const date = /^\d{8}/.test(ts)
      ? `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}`
      : undefined;
    const changePct = toNumber(parts[32]);
    results.push({
      code: rawCode,
      prefixed,
      ok: Boolean(name) && price !== undefined && price > 0,
      name,
      price,
      date,
      changePct,
      error:
        Boolean(name) && price !== undefined && price > 0
          ? undefined
          : '行情数据无效或停牌',
    });
  }
  return results;
}

/** 批量拉取场内行情（单次请求，腾讯接口本身支持逗号分隔批量） */
export async function fetchExchangeQuotes(
  codes: string[],
  onProgress?: (ev: QuoteProgressEvent) => void,
): Promise<ExchangeQuoteResult[]> {
  const unique = [...new Set(codes.map((c) => c.trim()).filter(Boolean))];
  if (unique.length === 0) return [];
  const prefixedMap = new Map(unique.map((c) => [prefixExchangeCode(c), c]));
  const prefixed = [...prefixedMap.keys()];
  let results: ExchangeQuoteResult[];
  try {
    const res = await fetch(EXCHANGE_API + prefixed.join(','), {
      headers: DEFAULT_HEADERS,
      signal: AbortSignal.timeout(EXCHANGE_TIMEOUT_MS),
    });
    if (!res.ok) {
      results = unique.map((code) => ({
        code,
        ok: false,
        error: `HTTP ${res.status}`,
      }));
    } else {
      const buf = await res.arrayBuffer();
      const text = new TextDecoder('gbk').decode(buf);
      const parsed = parseTencentQuotes(text);
      const byPrefixed = new Map(parsed.map((p) => [p.prefixed, p]));
      results = prefixed.map((p) => {
        const orig = prefixedMap.get(p) ?? p;
        const hit = byPrefixed.get(p);
        if (!hit) return { code: orig, prefixed: p, ok: false, error: '无行情数据' };
        return { ...hit, code: orig, prefixed: p };
      });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    results = unique.map((code) => ({
      code,
      prefixed: prefixExchangeCode(code),
      ok: false,
      error: msg,
    }));
  }
  onProgress?.({
    kind: 'exchange',
    completed: results.length,
    total: unique.length,
  });
  return results;
}

/* -------------------------- 近 1 年历史温度指标 -------------------------- */

async function fetchOneFundHistoryOnce(
  code: string,
): Promise<HistoryMetricsResult> {
  try {
    const url = `${FUND_TREND_API}/${encodeURIComponent(code)}.js`;
    const res = await fetch(url, {
      headers: {
        ...DEFAULT_HEADERS,
        Referer: 'https://fund.eastmoney.com/',
      },
      signal: AbortSignal.timeout(HISTORY_TIMEOUT_MS),
    });
    if (!res.ok) {
      return { code, ok: false, error: `HTTP ${res.status}` };
    }
    const text = await res.text();
    const series = parseEastmoneyNetWorthTrend(text);
    if (!series) {
      return { code, ok: true, skipped: true };
    }
    const metrics = computeMetricsFromSeries(series);
    if (!metrics) {
      return { code, ok: true, skipped: true };
    }
    return { code, ok: true, metrics };
  } catch (err) {
    return {
      code,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function fetchOneFundHistory(code: string): Promise<HistoryMetricsResult> {
  const first = await fetchOneFundHistoryOnce(code);
  if (first.ok) return first;
  await sleep(300);
  return fetchOneFundHistoryOnce(code);
}

/** 批量拉取场外基金近 1 年复权历史序列并计算市场温度计指标 */
export async function fetchFundHistoryMetrics(
  codes: string[],
  onProgress?: (ev: QuoteProgressEvent) => void,
): Promise<HistoryMetricsResult[]> {
  const unique = [...new Set(codes.map((c) => c.trim()).filter(Boolean))];
  if (unique.length === 0) return [];
  let completed = 0;
  return mapPool(unique, FUND_CONCURRENCY, async (code) => {
    const r = await fetchOneFundHistory(code);
    completed++;
    onProgress?.({
      kind: 'fund_history',
      code,
      ok: r.ok,
      completed,
      total: unique.length,
      error: r.error,
    });
    return r;
  });
}

async function fetchOneExchangeHistoryOnce(
  code: string,
): Promise<HistoryMetricsResult> {
  const prefixed = prefixExchangeCode(code);
  try {
    const url = `${EXCHANGE_KLINE_API}?param=${encodeURIComponent(prefixed)},day,,,260,qfq`;
    const res = await fetch(url, {
      headers: DEFAULT_HEADERS,
      signal: AbortSignal.timeout(HISTORY_TIMEOUT_MS),
    });
    if (!res.ok) {
      return { code, ok: false, error: `HTTP ${res.status}` };
    }
    const json = await res.json();
    const series = parseTencentQfqKline(json, prefixed);
    if (!series) {
      return { code, ok: false, error: '无历史 K 线数据' };
    }
    const metrics = computeMetricsFromSeries(series);
    if (!metrics) {
      return { code, ok: false, error: '历史数据不足' };
    }
    return { code, ok: true, metrics };
  } catch (err) {
    return {
      code,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function fetchOneExchangeHistory(
  code: string,
): Promise<HistoryMetricsResult> {
  const first = await fetchOneExchangeHistoryOnce(code);
  if (first.ok) return first;
  await sleep(300);
  return fetchOneExchangeHistoryOnce(code);
}

/** 批量拉取场内 ETF/A 股近 1 年前复权日 K 并计算市场温度计指标 */
export async function fetchExchangeHistoryMetrics(
  codes: string[],
  onProgress?: (ev: QuoteProgressEvent) => void,
): Promise<HistoryMetricsResult[]> {
  const unique = [...new Set(codes.map((c) => c.trim()).filter(Boolean))];
  if (unique.length === 0) return [];
  let completed = 0;
  return mapPool(unique, FUND_CONCURRENCY, async (code) => {
    const r = await fetchOneExchangeHistory(code);
    completed++;
    onProgress?.({
      kind: 'exchange_history',
      code,
      ok: r.ok,
      completed,
      total: unique.length,
      error: r.error,
    });
    return r;
  });
}
