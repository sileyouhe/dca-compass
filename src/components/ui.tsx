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
        className={`flex max-h-[85vh] w-full flex-col overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-xl ${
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
    green: 'bg-emerald-50/80 text-emerald-700 ring-emerald-200/80',
    red: 'bg-rose-50/80 text-rose-700 ring-rose-200/80',
    yellow: 'bg-amber-50/80 text-amber-700 ring-amber-200/80',
    gray: 'bg-slate-100 text-slate-600 ring-slate-200/80',
    blue: 'bg-sky-50/80 text-sky-700 ring-sky-200/80',
  }[tone];
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${cls}`}
    >
      {children}
    </span>
  );
}

export function SourceTag({ source }: { source: string }) {
  const meta =
    source === 'e_account'
      ? {
          label: 'E账户',
          cls: 'bg-violet-50 text-violet-700 ring-1 ring-inset ring-violet-200/80',
        }
      : source === 'manual_fund'
        ? {
            label: '场外',
            cls: 'bg-violet-50 text-violet-700 ring-1 ring-inset ring-violet-200/80',
          }
        : source === 'exchange'
          ? {
              label: '场内',
              cls: 'bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200/80',
            }
          : {
              label: '现金',
              cls: 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200/80',
            };
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium ${meta.cls}`}
    >
      {meta.label}
    </span>
  );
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
  'rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm outline-none transition focus:border-slate-400 focus:ring-2 focus:ring-slate-200/70';

export const inputCls = `w-full ${inputBaseCls}`;

export const btnPrimary =
  'inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3 text-xs font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:opacity-50';

export const btnGhost =
  'inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200/90 bg-white px-3 text-xs font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50';

export const btnSubtle =
  'inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50';
