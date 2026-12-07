import { useState } from 'react';
import { X, ZoomIn } from 'lucide-react';
import eAccountDownloadImg from '../../assets/guide/e-account-download.png';
import eAccountExportImg from '../../assets/guide/e-account-export.png';
import { Modal, btnPrimary } from '../ui';

interface PreviewImage {
  src: string;
  caption: string;
}

const GUIDE_IMAGES: PreviewImage[] = [
  {
    src: eAccountDownloadImg,
    caption: '① 下载官方「基金 E 账户」App（可扫码）',
  },
  {
    src: eAccountExportImg,
    caption: '② 公募基金查询页点击右上角导出',
  },
];

function StepHeader({ num, title }: { num: number; title: string }) {
  return (
    <div className="mb-2.5 flex items-center gap-2.5">
      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-semibold text-white">
        {num}
      </span>
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
    </div>
  );
}

export default function GuideModal({ onClose }: { onClose: () => void }) {
  const [preview, setPreview] = useState<PreviewImage | null>(null);

  return (
    <>
      <Modal
        title="使用指南"
        onClose={onClose}
        wide
        closeOnBackdrop
        footer={
          <div className="flex justify-end">
            <button type="button" className={btnPrimary} onClick={onClose}>
              知道了
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-slate-500">
            按月同步持仓、跟踪资产配比与再平衡建议。数据仅保存在本地，无需高频记账。
          </p>

          {/* 1. 场外基金 */}
          <div className="rounded-xl border border-slate-200/80 bg-white p-4">
            <StepHeader num={1} title="场外基金：每月导入一次 E 账户" />
            <p className="mb-2 pl-7 text-xs leading-relaxed text-slate-500">
              通常指在支付宝、微信理财通、天天基金、雪球基金、银行 App 等平台购买的公募基金（即便是在券商 App 理财频道买的场外基金，也都会自动汇总在官方「基金 E 账户」中）。
            </p>
            <ul className="space-y-1.5 pl-7 text-xs leading-relaxed text-slate-600">
              <li>
                应用商店搜索下载{' '}
                <strong className="font-medium text-slate-800">
                  「基金 E 账户」
                </strong>
                （中国结算官方 App）并注册登录。
              </li>
              <li>
                进入「资产」→「公募基金查询」，点击右上角{' '}
                <strong className="font-medium text-slate-800">「导出」</strong>{' '}
                获取持仓文件（支持直接导入{' '}
                <code className="rounded bg-slate-100 px-1 py-0.5 text-[11px]">
                  .xlsx
                </code>{' '}
                或加密 / 未加密{' '}
                <code className="rounded bg-slate-100 px-1 py-0.5 text-[11px]">
                  .zip
                </code>
                ，加密包会自动提示输入解压密码）。
              </li>
              <li>
                点击顶部{' '}
                <strong className="font-medium text-slate-800">
                  「导入 E 账户」
                </strong>{' '}
                或直接拖入文件；首次导入时为新基金选择分类，后续自动记住。
              </li>
              <li>平时无需手动记账，每月重新导入一次即可同步最新份额。</li>
            </ul>

            <div className="mt-3 grid grid-cols-1 gap-3 pl-7 sm:grid-cols-2">
              {GUIDE_IMAGES.map((img) => (
                <button
                  key={img.caption}
                  type="button"
                  onClick={() => setPreview(img)}
                  className="group overflow-hidden rounded-lg border border-slate-200/90 bg-slate-50/60 text-left transition hover:border-slate-300 hover:shadow-sm"
                >
                  <div className="relative flex h-44 w-full items-center justify-center overflow-hidden bg-slate-50">
                    <img
                      src={img.src}
                      alt={img.caption}
                      className="h-full w-full object-contain transition-transform duration-200 group-hover:scale-[1.02]"
                    />
                    <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-md bg-slate-900/70 px-1.5 py-0.5 text-[10px] text-white opacity-0 transition group-hover:opacity-100">
                      <ZoomIn size={11} />
                      放大
                    </span>
                  </div>
                  <div className="border-t border-slate-200/70 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-600">
                    {img.caption}
                  </div>
                </button>
              ))}
            </div>
            <p className="mt-2 pl-7 text-[11px] text-slate-400">
              图片仅供参考，建议去应用商店下载最新版。
            </p>
          </div>

          {/* 2. 场内 ETF / 股票 */}
          <div className="rounded-xl border border-slate-200/80 bg-white p-4">
            <StepHeader num={2} title="场内 ETF / 股票：建仓查行情，交易后记股数" />
            <p className="mb-2 pl-7 text-xs leading-relaxed text-slate-500">
              指在证券公司 App 的股票交易账户里，像买股票一样按实时价格和股数买卖的 ETF、股票或场内基金（不会出现在基金 E 账户导出表中，因此需要手动建仓和记股数）。
            </p>
            <ul className="space-y-1.5 pl-7 text-xs leading-relaxed text-slate-600">
              <li>
                首次添加：点击右上角{' '}
                <strong className="font-medium text-slate-800">
                  「记一笔」→「新增资产项」
                </strong>
                （或在目标分类行右侧点{' '}
                <code className="rounded bg-slate-100 px-1 py-0.5 text-[11px]">
                  +
                </code>
                ），选择「场内 ETF / 股票」，输入代码后点击{' '}
                <strong className="font-medium text-slate-800">「查行情」</strong>
                ，填入当前持有股数即可。
              </li>
              <li>
                后续买卖：成交后点{' '}
                <strong className="font-medium text-slate-800">「记一笔」</strong>
                ，选中对应资产并输入{' '}
                <strong className="font-medium text-slate-800">成交股数</strong>
                ；若不想逐笔加减，可直接切到{' '}
                <strong className="font-medium text-slate-800">「直接校准」</strong>{' '}
                填入券商 App 中的最新总股数。
              </li>
              <li className="text-slate-500">
                补充：活钱或存款可在「新增资产项」中选择「现金项」记录。
              </li>
            </ul>
          </div>

          {/* 3. 更新行情 */}
          <div className="rounded-xl border border-slate-200/80 bg-white p-4">
            <StepHeader num={3} title="更新行情与市场温度" />
            <p className="pl-7 text-xs leading-relaxed text-slate-600">
              资产项导入或添加完成后，点击右上角{' '}
              <strong className="font-medium text-slate-800">「更新行情」</strong>
              ，即可获取最新净值、场内价格，以及各分类的近 1 年高点回撤与近 1 月 / 近 3 月走势。
            </p>
          </div>

          {/* 4. 自定义分类 */}
          <div className="rounded-xl border border-slate-200/80 bg-white p-4">
            <StepHeader num={4} title="自定义分类与目标占比" />
            <ul className="space-y-1.5 pl-7 text-xs leading-relaxed text-slate-600">
              <li>
                <strong className="font-medium text-slate-800">全局修改</strong>
                ：点击右上角{' '}
                <strong className="font-medium text-slate-800">
                  「分类与目标」
                </strong>
                ，可增删一/二级分类、设置是否参与再平衡、调整目标占比与偏离阈值。
              </li>
              <li>
                <strong className="font-medium text-slate-800">局部快改</strong>
                ：点击资产配置卡片右上角的{' '}
                <strong className="font-medium text-slate-800">
                  「编辑分类」
                </strong>
                ，可直接在表格内改名、调比例或增删分类。
              </li>
            </ul>
          </div>

          {/* 独立可选功能：收益与快照 */}
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-4">
            <div className="mb-2 flex items-center gap-2">
              <span className="inline-flex shrink-0 items-center rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                可选
              </span>
              <h3 className="text-sm font-semibold text-slate-900">
                收益与快照：追踪长期复利
              </h3>
            </div>
            <p className="mb-2 text-xs leading-relaxed text-slate-500">
              如果你只关心资产配比与再平衡建议，可完全跳过此功能，不影响核心使用。
            </p>
            <ul className="space-y-1.5 text-xs leading-relaxed text-slate-600">
              <li>
                每月更新完持仓与行情后，点击总资产旁的{' '}
                <strong className="font-medium text-slate-800">
                  「保存快照」
                </strong>
                ：首期可选填建档前累计盈亏（把支付宝累计/持有收益与券商参考盈亏相加填入即可，留空从 0 起算）；之后每月只填{' '}
                <strong className="font-medium text-slate-800">
                  「本月新投入投资池的总额」
                </strong>
                （不含活钱，内部调仓与红利再投填 0）。
              </li>
              <li>
                点击{' '}
                <strong className="font-medium text-slate-800">
                  「收益与快照」
                </strong>{' '}
                即可查看{' '}
                <strong className="font-medium text-slate-800">
                  累计本金 vs 市值曲线、累计收益率、个人组合净值
                </strong>{' '}
                与{' '}
                <strong className="font-medium text-slate-800">
                  真实年化收益率（XIRR）
                </strong>
                。
              </li>
            </ul>
          </div>
        </div>
      </Modal>

      {preview && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/75 p-6 backdrop-blur-sm"
          onClick={() => setPreview(null)}
        >
          <div
            className="relative max-h-[90vh] max-w-4xl overflow-hidden rounded-xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
              <span className="text-xs font-medium text-slate-700">
                {preview.caption}
              </span>
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X size={16} />
              </button>
            </div>
            <div className="flex max-h-[calc(90vh-44px)] items-center justify-center bg-slate-50 p-3">
              <img
                src={preview.src}
                alt={preview.caption}
                className="max-h-[calc(90vh-70px)] w-auto max-w-full rounded object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
