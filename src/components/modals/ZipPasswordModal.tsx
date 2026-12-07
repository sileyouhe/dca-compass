import { useState } from 'react';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { Field, Modal, btnGhost, btnPrimary, inputCls } from '../ui';

export default function ZipPasswordModal({
  fileName,
  error,
  busy = false,
  onSubmit,
  onClose,
}: {
  fileName: string;
  error?: string;
  busy?: boolean;
  onSubmit: (password: string) => void;
  onClose: () => void;
}) {
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);

  const handleSubmit = () => {
    if (!password || busy) return;
    onSubmit(password);
  };

  return (
    <Modal
      title="输入压缩包密码"
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-2">
          <button type="button" className={btnGhost} onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className={btnPrimary}
            disabled={!password || busy}
            onClick={handleSubmit}
          >
            {busy ? '解压中…' : '解压并导入'}
          </button>
        </div>
      }
    >
      <div className="space-y-3">
        <div className="flex items-start gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 text-xs text-slate-600">
          <Lock size={14} className="mt-0.5 shrink-0 text-slate-400" />
          <div className="min-w-0">
            <div className="truncate font-medium text-slate-800">{fileName}</div>
            <div className="mt-0.5 leading-relaxed text-slate-500">
              该压缩包已加密，请输入解压密码（基金 E 账户通常为证件号后 6 位，或导出时自行设置的密码）。
            </div>
          </div>
        </div>

        <Field label="解压密码">
          <div className="relative">
            <input
              autoFocus
              type={showPwd ? 'text' : 'password'}
              className={`${inputCls} pr-9`}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSubmit();
              }}
              placeholder="输入解压密码"
            />
            <button
              type="button"
              onClick={() => setShowPwd((v) => !v)}
              title={showPwd ? '隐藏密码' : '显示密码'}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              {showPwd ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>
        </Field>

        {error && (
          <p className="text-xs font-medium text-rose-600">{error}</p>
        )}
      </div>
    </Modal>
  );
}
