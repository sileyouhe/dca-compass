import { useCallback, useEffect, useRef, useState } from 'react';
import type { Holding, PortfolioData, Transaction } from './core/types';
import { createDefaultData, newId, todayStr } from './core/defaults';
import {
  rebalanceTotalValue,
  subCategoryValueMap,
  totalValue,
} from './core/rebalance';
import { parseEAccountFile, type EAccountRow } from './core/eAccountParser';
import { applyEAccountImport } from './core/importService';
import * as store from './core/storageBridge';
import TopBar from './components/TopBar';
import OverviewCard from './components/OverviewCard';
import AllocationTable from './components/AllocationTable';
import MonthlyPlanCard from './components/MonthlyPlanCard';
import ClassifyModal from './components/modals/ClassifyModal';
import RecordModal, { type RecordPayload } from './components/modals/RecordModal';
import CategoriesModal from './components/modals/CategoriesModal';
import DataModal from './components/modals/DataModal';
import SnapshotsModal from './components/modals/SnapshotsModal';

type ModalKind =
  | null
  | 'record'
  | 'categories'
  | 'data'
  | 'snapshots'
  | 'classify';

interface Toast {
  text: string;
  tone: 'ok' | 'warn' | 'err';
}

export default function App() {
  const [data, setData] = useState<PortfolioData | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [modal, setModal] = useState<ModalKind>(null);
  const [recordInit, setRecordInit] = useState<{
    holdingId?: string;
    tab?: 'delta' | 'calibrate' | 'new';
    subCategoryId?: string;
  }>({});
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<Toast | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [importLoading, setImportLoading] = useState(false);
  const [pendingImport, setPendingImport] = useState<{
    rows: EAccountRow[];
    fileName: string;
  } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>();

  const showToast = useCallback((text: string, tone: Toast['tone'] = 'ok') => {
    clearTimeout(toastTimer.current);
    setToast({ text, tone });
    toastTimer.current = setTimeout(() => setToast(null), 5000);
  }, []);

  useEffect(() => {
    store
      .loadData()
      .then((d) => setData(d ?? createDefaultData()))
      .catch(() => setData(createDefaultData()))
      .finally(() => setLoaded(true));
  }, []);

  const commit = useCallback(
    (next: PortfolioData) => {
      setData(next);
      store
        .saveData(next)
        .catch((e) => showToast(`保存失败：${String(e)}`, 'err'));
    },
    [showToast],
  );

  /* ----------------------------- E 账户导入 ----------------------------- */

  const importSummaryText = (r: {
    added: number;
    updated: number;
    removed: number;
  }) =>
    `E 账户导入完成：更新 ${r.updated} 只、新增 ${r.added} 只基金` +
    (r.removed > 0 ? `、清仓移除 ${r.removed} 只` : '') +
    '，待对账增量已清零';

  const handleImportBuffer = useCallback(
    async (fileName: string, buffer: ArrayBuffer) => {
      if (!data) return;
      setImportLoading(true);
      try {
        const parsed = await parseEAccountFile(buffer, fileName);
        const unknown = parsed.rows.filter(
          (r) => !data.codeCategoryMap[r.code],
        );
        if (unknown.length > 0) {
          setPendingImport({ rows: parsed.rows, fileName });
          setModal('classify');
        } else {
          const result = applyEAccountImport(data, parsed.rows, {});
          commit(result.next);
          showToast(importSummaryText(result));
        }
      } catch (e) {
        showToast(`导入失败：${e instanceof Error ? e.message : String(e)}`, 'err');
      } finally {
        setImportLoading(false);
      }
    },
    [data, commit, showToast],
  );

  const handleImportClick = useCallback(async () => {
    const res = await store.openEAccountFile();
    if (res) await handleImportBuffer(res.fileName, res.buffer);
  }, [handleImportBuffer]);

  const handleClassifyConfirm = useCallback(
    (assignments: Record<string, string>) => {
      if (!data || pendingImport == null) return;
      const result = applyEAccountImport(
        data,
        pendingImport.rows,
        assignments,
      );
      commit(result.next);
      setPendingImport(null);
      setModal(null);
      showToast(importSummaryText(result) + '，归类已永久记住');
    },
    [data, pendingImport, commit, showToast],
  );

  /* ------------------------------- 更新行情 ------------------------------ */

  const handleUpdateQuotes = useCallback(async () => {
    if (!data || quoteLoading) return;
    setQuoteLoading(true);
    try {
      const fundCodes = data.holdings
        .filter(
          (h) =>
            (h.source === 'e_account' || h.source === 'manual_fund') && h.code,
        )
        .map((h) => h.code!) as string[];
      const exCodes = data.holdings
        .filter((h) => h.source === 'exchange' && h.code)
        .map((h) => h.code!) as string[];
      const [funds, exs] = await Promise.all([
        store.fetchFunds(fundCodes).catch(() => []),
        store.fetchExchange(exCodes).catch(() => []),
      ]);
      const fundMap = new Map(funds.map((r) => [r.code, r]));
      const exMap = new Map(exs.map((r) => [r.code, r]));
      let ok = 0;
      let fail = 0;
      const holdings = data.holdings.map((h) => {
        if (h.source === 'cash' || !h.code) return h;
        if (h.source === 'e_account' || h.source === 'manual_fund') {
          const r = fundMap.get(h.code);
          if (!r) return h;
          if (!r.ok || r.nav === undefined) {
            fail++;
            // 拉取失败时，若本地净值为 0，回退到上次导入的官方净值
            let fallbackPrice = h.latestPrice;
            let fallbackDate = h.priceDate;
            if (h.latestPrice <= 0) {
              fallbackPrice =
                h.eAccountNav ??
                (h.eAccountValue && h.shares > 0
                  ? h.eAccountValue / h.shares
                  : 0);
              fallbackDate = h.eAccountNavDate ?? h.priceDate;
            }
            return {
              ...h,
              latestPrice: fallbackPrice,
              priceDate: fallbackDate,
              quoteStatus: 'fallback' as const,
            };
          }
          ok++;
          return {
            ...h,
            name: r.name ?? h.name,
            latestPrice: r.nav,
            priceDate: r.navDate ?? h.priceDate,
            dailyChangePct: r.dailyChangePct,
            quoteStatus: 'live' as const,
          };
        }
        const r = exMap.get(h.code);
        if (!r) return h;
        if (!r.ok || r.price === undefined) {
          fail++;
          return { ...h, quoteStatus: 'fallback' as const };
        }
        ok++;
        return {
          ...h,
          name: r.name ?? h.name,
          latestPrice: r.price,
          priceDate: r.date ?? h.priceDate,
          dailyChangePct: r.changePct,
          quoteStatus: 'live' as const,
        };
      });
      commit({ ...data, holdings, lastQuoteSyncAt: new Date().toISOString() });
      showToast(
        `行情已更新：成功 ${ok} 只` +
          (fail > 0 ? `，${fail} 只降级沿用旧净值` : ''),
        fail > 0 ? 'warn' : 'ok',
      );
    } catch (e) {
      showToast(`行情更新失败：${e instanceof Error ? e.message : String(e)}`, 'err');
    } finally {
      setQuoteLoading(false);
    }
  }, [data, quoteLoading, commit, showToast]);

  /* ------------------------------- 保存快照 ------------------------------ */

  const handleSaveSnapshot = useCallback(() => {
    if (!data) return;
    const date = todayStr();
    const scValues = subCategoryValueMap(data);
    const bySubCategory: Record<string, number> = {};
    for (const [k, v] of scValues) bySubCategory[k] = v;
    const snapshot = {
      id: newId('snap'),
      date,
      totalValue: totalValue(data),
      rebalanceTotalValue: rebalanceTotalValue(data),
      bySubCategory,
    };
    const snapshots = [
      ...data.snapshots.filter((s) => s.date !== date),
      snapshot,
    ].sort((a, b) => (a.date < b.date ? -1 : 1));
    commit({ ...data, snapshots });
    showToast('本月快照已保存');
  }, [data, commit, showToast]);

  /* ------------------------------- 记一笔 -------------------------------- */

  const handleRecord = useCallback(
    (payload: RecordPayload) => {
      if (!data) return;
      const now = new Date().toISOString();
      const date = todayStr();
      let holdings = data.holdings;
      const transactions = [...data.transactions];
      let codeCategoryMap = data.codeCategoryMap;

      const findH = (id: string) => holdings.find((h) => h.id === id);
      const mutateH = (id: string, fn: (h: Holding) => Holding) => {
        holdings = holdings.map((h) => (h.id === id ? fn(h) : h));
      };
      const pushTx = (t: Omit<Transaction, 'id' | 'date'>) =>
        transactions.push({ ...t, id: newId('tx'), date });

      if (payload.kind === 'delta') {
        const h = findH(payload.holdingId);
        if (!h) return;
        const sign = payload.direction === 'buy' ? 1 : -1;
        if (h.source === 'cash') {
          mutateH(h.id, (x) => ({
            ...x,
            amount: (x.amount ?? 0) + sign * payload.amount,
            updatedAt: now,
          }));
          pushTx({
            holdingId: h.id,
            holdingName: h.name,
            type: payload.direction,
            amountDelta: sign * payload.amount,
            note: payload.note,
          });
        } else if (h.source === 'exchange' || h.source === 'manual_fund') {
          const sharesDelta =
            payload.shares ??
            (h.latestPrice > 0 ? payload.amount / h.latestPrice : 0);
          // 优先采用用户输入的实际投入金额，未填金额时按股数×现价估算
          const amountDelta =
            sign *
            (payload.amount > 0 ? payload.amount : sharesDelta * h.latestPrice);
          mutateH(h.id, (x) => ({
            ...x,
            shares: x.shares + sign * sharesDelta,
            updatedAt: now,
          }));
          pushTx({
            holdingId: h.id,
            holdingName: h.name,
            type: payload.direction,
            amountDelta,
            sharesDelta: sign * sharesDelta,
            note: payload.note,
          });
        } else {
          mutateH(h.id, (x) => ({
            ...x,
            pendingDeltaAmount:
              (x.pendingDeltaAmount ?? 0) + sign * payload.amount,
            updatedAt: now,
          }));
          pushTx({
            holdingId: h.id,
            holdingName: h.name,
            type: payload.direction,
            amountDelta: sign * payload.amount,
            note: payload.note,
          });
        }
      } else if (payload.kind === 'calibrate') {
        const h = findH(payload.holdingId);
        if (!h) return;
        mutateH(h.id, (x) => ({
          ...x,
          shares: payload.shares !== undefined ? payload.shares : x.shares,
          amount: payload.amount !== undefined ? payload.amount : x.amount,
          costBasis:
            payload.costBasis !== undefined ? payload.costBasis : x.costBasis,
          latestPrice:
            payload.price !== undefined ? payload.price : x.latestPrice,
          updatedAt: now,
        }));
        pushTx({
          holdingId: h.id,
          holdingName: h.name,
          type: 'calibrate',
          amountDelta: 0,
          note: payload.note ?? '盘点校准',
        });
      } else if (payload.kind === 'newExchange') {
        holdings = [
          ...holdings,
          {
            id: newId('h'),
            source: 'exchange',
            code: payload.code,
            name: payload.name,
            subCategoryId: payload.subCategoryId,
            shares: payload.shares,
            latestPrice: payload.price,
            priceDate: payload.priceDate,
            quoteStatus: 'manual',
            updatedAt: now,
          },
        ];
      } else if (payload.kind === 'newManualFund') {
        holdings = [
          ...holdings,
          {
            id: newId('h'),
            source: 'manual_fund',
            code: payload.code,
            name: payload.name,
            subCategoryId: payload.subCategoryId,
            shares: payload.shares,
            latestPrice: payload.price,
            priceDate: payload.priceDate,
            quoteStatus: 'manual',
            updatedAt: now,
          },
        ];
        // 顺手记住归类，下次导入 E 账户同代码时自动升级合并
        if (!codeCategoryMap[payload.code]) {
          codeCategoryMap = {
            ...codeCategoryMap,
            [payload.code]: payload.subCategoryId,
          };
        }
      } else if (payload.kind === 'newCash') {
        holdings = [
          ...holdings,
          {
            id: newId('h'),
            source: 'cash',
            name: payload.name,
            subCategoryId: payload.subCategoryId,
            shares: 0,
            latestPrice: 1,
            amount: payload.amount,
            quoteStatus: 'manual',
            updatedAt: now,
          },
        ];
      } else if (payload.kind === 'delete') {
        holdings = holdings.filter((h) => h.id !== payload.holdingId);
      } else if (payload.kind === 'move') {
        const h = findH(payload.holdingId);
        if (h) {
          mutateH(h.id, (x) => ({
            ...x,
            subCategoryId: payload.subCategoryId,
            updatedAt: now,
          }));
          // e_account / manual_fund 标的同步更新永久归类，避免下次导入被旧映射弹回
          if (
            (h.source === 'e_account' || h.source === 'manual_fund') &&
            h.code
          ) {
            codeCategoryMap = {
              ...codeCategoryMap,
              [h.code]: payload.subCategoryId,
            };
          }
        }
      }
      commit({ ...data, holdings, codeCategoryMap, transactions });
      setModal(null);
      setRecordInit({});
      showToast('已记录');
    },
    [data, commit, showToast],
  );

  /* ------------------------------- 拖拽导入 ------------------------------ */

  const onDrop = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      const file = e.dataTransfer.files?.[0];
      if (!file) return;
      if (!/\.(xlsx|zip)$/i.test(file.name)) {
        showToast('仅支持拖拽 .xlsx 或 .zip 文件', 'warn');
        return;
      }
      await handleImportBuffer(file.name, await file.arrayBuffer());
    },
    [handleImportBuffer, showToast],
  );

  if (!loaded || !data) {
    return (
      <div className="flex min-h-screen items-center justify-center text-slate-400">
        加载中…
      </div>
    );
  }

  const unknownFunds = pendingImport
    ? pendingImport.rows.filter((r) => !data.codeCategoryMap[r.code])
    : [];

  return (
    <div
      className="min-h-screen"
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOver(false);
      }}
      onDrop={onDrop}
    >
      <TopBar
        onImport={handleImportClick}
        importLoading={importLoading}
        onQuotes={handleUpdateQuotes}
        quoteLoading={quoteLoading}
        onRecord={() => {
          setRecordInit({});
          setModal('record');
        }}
        onCategories={() => setModal('categories')}
        onData={() => setModal('data')}
      />

      <main className="mx-auto max-w-6xl space-y-5 px-5 pb-16 pt-5">
        <OverviewCard
          data={data}
          onSaveSnapshot={handleSaveSnapshot}
          onOpenSnapshots={() => setModal('snapshots')}
        />
        <MonthlyPlanCard data={data} />
        <AllocationTable
          data={data}
          expanded={expanded}
          onToggle={(id) =>
            setExpanded((prev) => {
              const next = new Set(prev);
              if (next.has(id)) next.delete(id);
              else next.add(id);
              return next;
            })
          }
          onRecordHolding={(id) => {
            setRecordInit({ holdingId: id });
            setModal('record');
          }}
          onDeleteHolding={(id) => handleRecord({ kind: 'delete', holdingId: id })}
          onMoveHolding={(id, subCategoryId) =>
            handleRecord({ kind: 'move', holdingId: id, subCategoryId })
          }
          onAddHolding={(subCategoryId) => {
            setRecordInit({ tab: 'new', subCategoryId });
            setModal('record');
          }}
          onChangeData={commit}
        />
      </main>

      {dragOver && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-sky-500/10 ring-4 ring-inset ring-sky-400">
          <div className="rounded-2xl bg-white px-8 py-5 text-lg font-medium text-sky-700 shadow-xl">
            松开以导入 E 账户文件（.xlsx / .zip）
          </div>
        </div>
      )}

      {toast && (
        <div
          className={`fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-xl px-5 py-3 text-sm font-medium text-white shadow-xl ${
            toast.tone === 'ok'
              ? 'bg-emerald-600'
              : toast.tone === 'warn'
                ? 'bg-amber-600'
                : 'bg-rose-600'
          }`}
        >
          {toast.text}
        </div>
      )}

      {modal === 'record' && (
        <RecordModal
          data={data}
          initialHoldingId={recordInit.holdingId}
          initialTab={recordInit.tab}
          initialSubCategoryId={recordInit.subCategoryId}
          onSubmit={handleRecord}
          onClose={() => {
            setModal(null);
            setRecordInit({});
          }}
        />
      )}
      {modal === 'categories' && (
        <CategoriesModal
          data={data}
          onChange={commit}
          onClose={() => setModal(null)}
        />
      )}
      {modal === 'data' && (
        <DataModal
          data={data}
          onImported={(d) => {
            commit(d);
            setModal(null);
            showToast('JSON 备份已导入');
          }}
          onClose={() => setModal(null)}
          showToast={showToast}
        />
      )}
      {modal === 'snapshots' && (
        <SnapshotsModal data={data} onClose={() => setModal(null)} />
      )}
      {modal === 'classify' && pendingImport && (
        <ClassifyModal
          data={data}
          unknownFunds={unknownFunds}
          fileName={pendingImport.fileName}
          onConfirm={handleClassifyConfirm}
          onClose={() => {
            setModal(null);
            setPendingImport(null);
          }}
        />
      )}
    </div>
  );
}
