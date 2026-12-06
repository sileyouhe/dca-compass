export function fmtMoney(n: number, digits = 0): string {
  return (
    '¥' +
    n.toLocaleString('zh-CN', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    })
  );
}

export function fmtSignedMoney(n: number): string {
  const sign = n > 0 ? '+' : n < 0 ? '-' : '';
  return sign + fmtMoney(Math.abs(n));
}

/** 0~1 比例 → 百分比字符串 */
export function fmtPct(ratio: number, digits = 1): string {
  return (ratio * 100).toFixed(digits) + '%';
}

export function fmtSignedPct(pct: number | undefined, digits = 2): string {
  if (pct === undefined || !Number.isFinite(pct)) return '—';
  const sign = pct > 0 ? '+' : '';
  return sign + pct.toFixed(digits) + '%';
}

export function fmtDateTime(iso?: string): string {
  if (!iso) return '从未';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
