import type { PortfolioData } from '../../core/types';
import { fmtMoney, fmtSignedMoney } from '../../core/format';
import { Modal } from '../ui';

/** 历史快照弹窗：列表 + 极简 SVG 折线图 */
export default function SnapshotsModal({
  data,
  onClose,
}: {
  data: PortfolioData;
  onClose: () => void;
}) {
  const snaps = [...data.snapshots].sort((a, b) =>
    a.date < b.date ? -1 : 1,
  );

  // 极简 SVG 折线图
  const W = 560;
  const H = 140;
  const PAD = 8;
  const values = snaps.map((s) => s.totalValue);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const points = snaps
    .map((s, i) => {
      const x =
        snaps.length === 1
          ? W / 2
          : PAD + (i / (snaps.length - 1)) * (W - PAD * 2);
      const y = H - PAD - ((s.totalValue - min) / span) * (H - PAD * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <Modal title="历史快照" onClose={onClose} wide>
      {snaps.length === 0 ? (
        <p className="py-8 text-center text-sm text-slate-400">
          还没有快照 — 每月更新完资产后点「保存本月快照」。
        </p>
      ) : (
        <>
          {snaps.length > 1 && (
            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="mb-4 w-full rounded-xl bg-slate-50"
            >
              <polyline
                points={points}
                fill="none"
                stroke="#0ea5e9"
                strokeWidth="2"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {points.split(' ').map((p, i) => {
                const [x, y] = p.split(',').map(Number);
                return <circle key={i} cx={x} cy={y} r="3" fill="#0ea5e9" />;
              })}
            </svg>
          )}
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-400">
                <th className="py-1.5 font-medium">日期</th>
                <th className="py-1.5 text-right font-medium">总资产</th>
                <th className="py-1.5 text-right font-medium">
                  参与再平衡资产
                </th>
                <th className="py-1.5 text-right font-medium">较上期变动</th>
              </tr>
            </thead>
            <tbody>
              {snaps
                .map((s, i) => ({
                  snap: s,
                  delta: i > 0 ? s.totalValue - snaps[i - 1].totalValue : undefined,
                }))
                .reverse()
                .map(({ snap: s, delta }) => (
                  <tr key={s.id} className="border-t border-slate-50">
                    <td className="py-2 tabular-nums">{s.date}</td>
                    <td className="py-2 text-right font-medium tabular-nums">
                      {fmtMoney(s.totalValue, 2)}
                    </td>
                    <td className="py-2 text-right tabular-nums text-slate-500">
                      {fmtMoney(s.rebalanceTotalValue, 2)}
                    </td>
                    <td
                      className={`py-2 text-right tabular-nums ${
                        delta === undefined
                          ? 'text-slate-300'
                          : delta >= 0
                            ? 'text-rose-600'
                            : 'text-emerald-600'
                      }`}
                    >
                      {delta === undefined ? '—' : fmtSignedMoney(delta)}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </>
      )}
    </Modal>
  );
}
