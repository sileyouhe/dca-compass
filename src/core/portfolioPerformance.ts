import type { MonthlySnapshot } from './types';

export interface SnapshotPerfPoint {
  snapshot: MonthlySnapshot;
  /** 参与再平衡投资池市值 */
  value: number;
  /** 截至该期的累计投入本金 */
  principal: number;
  /** 本期净投入（首期为 0） */
  netInflow: number;
  /** 非首期是否缺少 netInflow（未填时视为 0，但提示补录） */
  netInflowMissing: boolean;
  /** 本期投资盈亏（V_i - V_{i-1} - cf_i，首期为 undefined） */
  periodProfit?: number;
  /** 累计净收益（V_i - principal_i） */
  cumProfit: number;
  /** 累计收益率（%，cumProfit / principal * 100；principal <= 0 时为 undefined） */
  cumReturnPct?: number;
  /** 当期 Modified Dietz 收益率（小数，如 0.05 表示 +5%） */
  periodReturn?: number;
  /** 个人组合单位净值（首期为 1） */
  nav: number;
}

export interface PortfolioPerformanceSummary {
  points: SnapshotPerfPoint[];
  hasData: boolean;
  currentValue: number;
  totalPrincipal: number;
  cumProfit: number;
  cumReturnPct?: number;
  nav: number;
  /** 个人净值累计涨跌幅（%），至少 2 期快照时才提供 */
  twrCumPct?: number;
  /** 真实年化内部收益率 XIRR（%），至少 2 期且跨度 >= 30 天时才计算 */
  xirrPct?: number;
  spanDays: number;
  missingInflowCount: number;
}

const DAY_MS = 86_400_000;
const XIRR_GRID = [
  -0.99, -0.9, -0.7, -0.5, -0.3, -0.1, 0, 0.05, 0.1, 0.2, 0.4, 0.8, 1.5, 3,
  6, 10,
];

function parseDayMs(dateStr: string): number {
  return Date.parse(`${dateStr}T00:00:00Z`);
}

function daysBetween(fromDate: string, toDate: string): number {
  const diff = (parseDayMs(toDate) - parseDayMs(fromDate)) / DAY_MS;
  return Number.isFinite(diff) ? Math.max(0, diff) : 0;
}

/**
 * 求解月度/不规则现金流的年化内部收益率（XIRR，返回小数如 0.10）。
 * 采用网格扫根 + 60 轮二分 + 有界 Newton-Raphson 微调，保证稳定收敛。
 */
export function solveXirr(
  cashflows: Array<{ dayOffset: number; amount: number }>,
): number | undefined {
  const nonZero = cashflows.filter(
    (c) => Number.isFinite(c.dayOffset) && Number.isFinite(c.amount) && Math.abs(c.amount) > 1e-9,
  );
  if (nonZero.length < 2) return undefined;

  let hasPos = false;
  let hasNeg = false;
  let minDay = Infinity;
  let maxDay = -Infinity;
  for (const c of nonZero) {
    if (c.amount > 0) hasPos = true;
    if (c.amount < 0) hasNeg = true;
    if (c.dayOffset < minDay) minDay = c.dayOffset;
    if (c.dayOffset > maxDay) maxDay = c.dayOffset;
  }
  if (!hasPos || !hasNeg || maxDay - minDay < 30) return undefined;

  const npv = (r: number): number => {
    const base = 1 + r;
    if (base <= 0) return NaN;
    let sum = 0;
    for (const c of nonZero) {
      sum += c.amount * Math.pow(base, -c.dayOffset / 365);
    }
    return sum;
  };

  const dnpv = (r: number): number => {
    const base = 1 + r;
    if (base <= 0) return NaN;
    let sum = 0;
    for (const c of nonZero) {
      const yr = c.dayOffset / 365;
      sum -= yr * c.amount * Math.pow(base, -yr - 1);
    }
    return sum;
  };

  let lo: number | undefined;
  let hi: number | undefined;
  let prevR = XIRR_GRID[0];
  let prevV = npv(prevR);
  if (Number.isFinite(prevV) && Math.abs(prevV) < 1e-9) return prevR;

  for (let i = 1; i < XIRR_GRID.length; i++) {
    const r = XIRR_GRID[i];
    const v = npv(r);
    if (!Number.isFinite(v)) continue;
    if (Math.abs(v) < 1e-9) return r;
    if (Number.isFinite(prevV) && prevV * v < 0) {
      lo = prevR;
      hi = r;
      break;
    }
    prevR = r;
    prevV = v;
  }

  if (lo === undefined || hi === undefined) return undefined;

  let vLo = npv(lo);
  let mid = (lo + hi) / 2;
  for (let iter = 0; iter < 60; iter++) {
    mid = (lo + hi) / 2;
    const vMid = npv(mid);
    if (!Number.isFinite(vMid)) return undefined;
    if (Math.abs(vMid) < 1e-7) break;
    if (vLo * vMid <= 0) {
      hi = mid;
    } else {
      lo = mid;
      vLo = vMid;
    }
  }

  // 有界 Newton-Raphson 微调
  let r = mid;
  for (let iter = 0; iter < 5; iter++) {
    const f = npv(r);
    const df = dnpv(r);
    if (!Number.isFinite(f) || !Number.isFinite(df) || Math.abs(df) < 1e-12) {
      break;
    }
    if (Math.abs(f) < 1e-9) break;
    const next = r - f / df;
    if (next <= lo || next >= hi || !Number.isFinite(next)) break;
    r = next;
  }

  return Number.isFinite(r) && r > -1 ? r : undefined;
}

/**
 * 基于月度快照（参与再平衡投资池口径）计算累计收益、个人组合净值（Modified Dietz）及 XIRR。
 */
export function calculatePortfolioPerformance(
  snapshots: MonthlySnapshot[],
): PortfolioPerformanceSummary {
  if (snapshots.length === 0) {
    return {
      points: [],
      hasData: false,
      currentValue: 0,
      totalPrincipal: 0,
      cumProfit: 0,
      nav: 1,
      spanDays: 0,
      missingInflowCount: 0,
    };
  }

  const sorted = [...snapshots].sort((a, b) => a.date.localeCompare(b.date));
  const points: SnapshotPerfPoint[] = [];
  let missingInflowCount = 0;

  for (let i = 0; i < sorted.length; i++) {
    const snap = sorted[i];
    const value = snap.rebalanceTotalValue;

    if (i === 0) {
      const hasInit =
        snap.initialPrincipal !== undefined &&
        Number.isFinite(snap.initialPrincipal);
      const principal = hasInit ? snap.initialPrincipal! : value;
      const cumProfit = value - principal;
      points.push({
        snapshot: snap,
        value,
        principal,
        netInflow: 0,
        netInflowMissing: false,
        cumProfit,
        cumReturnPct: principal > 0 ? (cumProfit / principal) * 100 : undefined,
        nav: 1,
      });
      continue;
    }

    const prev = points[i - 1];
    const netInflowMissing =
      snap.netInflow === undefined || !Number.isFinite(snap.netInflow);
    if (netInflowMissing) missingInflowCount++;
    const cf = netInflowMissing ? 0 : snap.netInflow!;
    const principal = prev.principal + cf;
    const periodProfit = value - prev.value - cf;
    const cumProfit = value - principal;

    const denom =
      prev.value <= 0 && cf > 0 ? cf : prev.value + 0.5 * cf;
    let periodReturn: number | undefined;
    let nav = prev.nav;
    if (denom > 1e-6) {
      const rawRet = periodProfit / denom;
      periodReturn = Math.max(-0.9999, rawRet);
      nav = prev.nav * (1 + periodReturn);
    }

    points.push({
      snapshot: snap,
      value,
      principal,
      netInflow: cf,
      netInflowMissing,
      periodProfit,
      cumProfit,
      cumReturnPct: principal > 0 ? (cumProfit / principal) * 100 : undefined,
      periodReturn,
      nav,
    });
  }

  const first = points[0];
  const last = points[points.length - 1];
  const spanDays = daysBetween(first.snapshot.date, last.snapshot.date);

  let xirrPct: number | undefined;
  if (points.length >= 2 && spanDays >= 30) {
    const firstDate = first.snapshot.date;
    const cashflows: Array<{ dayOffset: number; amount: number }> = [
      { dayOffset: 0, amount: -first.value },
    ];
    for (let i = 1; i < points.length; i++) {
      const cf = points[i].netInflow;
      if (Math.abs(cf) > 1e-9) {
        const dPrev = daysBetween(firstDate, points[i - 1].snapshot.date);
        const dCur = daysBetween(firstDate, points[i].snapshot.date);
        cashflows.push({
          dayOffset: (dPrev + dCur) / 2,
          amount: -cf,
        });
      }
    }
    cashflows.push({
      dayOffset: spanDays,
      amount: last.value,
    });
    const r = solveXirr(cashflows);
    if (r !== undefined) xirrPct = r * 100;
  }

  return {
    points,
    hasData: true,
    currentValue: last.value,
    totalPrincipal: last.principal,
    cumProfit: last.cumProfit,
    cumReturnPct: last.cumReturnPct,
    nav: last.nav,
    twrCumPct: points.length >= 2 ? (last.nav - 1) * 100 : undefined,
    xirrPct,
    spanDays,
    missingInflowCount,
  };
}
