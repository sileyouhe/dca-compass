import type { ReactNode } from 'react';
import { X } from 'lucide-react';

export function Modal({
  title,
  onClose,
  children,
  wide,
  footer,
  closeOnBackdrop = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  /** 固定在弹窗底部的操作栏（不随内容滚动） */
  footer?: ReactNode;
  /** 是否允许点击遮罩关闭；表单类弹窗默认 false，防止误点丢失输入 */
  closeOnBackdrop?: boolean;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      onMouseDown={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`flex max-h-[85vh] w-full flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ${
          wide ? 'max-w-3xl' : 'max-w-lg'
        }`}
      >
        <div className="z-10 flex shrink-0 items-center justify-between border-b border-slate-100 bg-white px-5 py-4">
          <h2 className="text-base font-semibold">{title}</h2>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X size={18} />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <div className="shrink-0 border-t border-slate-100 bg-white px-5 py-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export function Badge({
  tone,
  children,
}: {
  tone: 'green' | 'red' | 'yellow' | 'gray' | 'blue';
  children: ReactNode;
}) {
  const cls = {
    green: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    red: 'bg-rose-50 text-rose-700 ring-rose-200',
    yellow: 'bg-amber-50 text-amber-700 ring-amber-200',
    gray: 'bg-slate-100 text-slate-500 ring-slate-200',
    blue: 'bg-sky-50 text-sky-700 ring-sky-200',
  }[tone];
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${cls}`}
    >
      {children}
    </span>
  );
}

export function SourceTag({ source }: { source: string }) {
  if (source === 'e_account') return <Badge tone="blue">E账户</Badge>;
  if (source === 'manual_fund') return <Badge tone="blue">场外</Badge>;
  if (source === 'exchange') return <Badge tone="green">场内</Badge>;
  return <Badge tone="gray">现金</Badge>;
}

export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-slate-500">
        {label}
      </span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-400">{hint}</span>}
    </label>
  );
}

/** 输入框基础样式（不含宽度）——需要自定义宽度/弹性时请用它而非 inputCls */
export const inputBaseCls =
  'rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-100';

export const inputCls = `w-full ${inputBaseCls}`;

export const btnPrimary =
  'inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-sm font-medium text-white shadow-sm hover:bg-sky-700 disabled:opacity-50';

export const btnGhost =
  'inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50';
