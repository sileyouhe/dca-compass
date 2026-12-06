import { useEffect, useState } from 'react';
import { Download, FolderOpen, Upload } from 'lucide-react';
import type { PortfolioData } from '../../core/types';
import * as store from '../../core/storageBridge';
import { Modal, btnGhost, btnPrimary } from '../ui';

/** 数据存储路径与备份弹窗 */
export default function DataModal({
  data,
  onImported,
  onClose,
  showToast,
}: {
  data: PortfolioData;
  onImported: (d: PortfolioData) => void;
  onClose: () => void;
  showToast: (msg: string, tone?: 'ok' | 'warn' | 'err') => void;
}) {
  const [path, setPath] = useState('读取中…');
  const electron = store.isElectron();

  useEffect(() => {
    store.getDataPathLabel().then(setPath).catch(() => setPath('未知'));
  }, []);

  const chooseDir = async () => {
    const p = await store.chooseDataDir();
    if (p) {
      setPath(p);
      showToast('数据目录已切换，已有数据已迁移');
    }
  };

  const exportJson = async () => {
    const ok = await store.exportJsonBackup(data);
    if (ok) showToast('JSON 备份已导出');
  };

  const importJson = async () => {
    try {
      const res = await store.importJsonBackup();
      if (res) onImported(res.data);
    } catch (e) {
      showToast(`导入失败：${e instanceof Error ? e.message : String(e)}`, 'err');
    }
  };

  return (
    <Modal title="数据与备份" onClose={onClose}>
      <div className="space-y-4">
        <div>
          <div className="mb-1 text-xs font-medium text-slate-500">
            当前数据存储位置
          </div>
          <div className="break-all rounded-xl bg-slate-50 px-4 py-3 font-mono text-xs text-slate-600">
            {path}
          </div>
          <p className="mt-2 text-xs text-slate-400">
            {electron
              ? '数据以单个 JSON 文件保存在本地，不上传云端。可将存储目录切换为坚果云等同步文件夹实现多设备同步。'
              : '当前为浏览器开发预览模式，数据暂存在 localStorage；打包为桌面应用后使用本地 JSON 文件。'}
          </p>
        </div>
        {electron && (
          <button className={btnGhost} onClick={chooseDir}>
            <FolderOpen size={15} />
            切换数据文件夹…
          </button>
        )}
        <div className="flex gap-2 border-t border-slate-100 pt-4">
          <button className={btnPrimary} onClick={exportJson}>
            <Download size={15} />
            导出 JSON 备份
          </button>
          <button className={btnGhost} onClick={importJson}>
            <Upload size={15} />
            导入 JSON 备份
          </button>
        </div>
      </div>
    </Modal>
  );
}
