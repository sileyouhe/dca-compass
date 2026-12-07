import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Holding, PortfolioData, Transaction } from './core/types';
import type { ExchangeQuoteResult, FundQuoteResult } from '../electron/quotes';
import { createDefaultData, newId, todayStr } from './core/defaults';
import {
  planRebalance,
  rebalanceTotalValue,
  subCategoryValueMap,
  totalValue,
  type SubCategoryPlan,
} from './core/rebalance';
import {
  parseEAccountFile,
  ZipPasswordError,
  type EAccountRow,
} from './core/eAccountParser';
import { applyEAccountImport } from './core/importService';
import * as store from './core/storageBridge';
import TopBar from './components/TopBar';
import OverviewCard from './components/OverviewCard';
import AllocationTable from './components/AllocationTable';
import MonthlyPlanCard from './components/MonthlyPlanCard';
import QuoteSyncBanner, {
  type QuoteFailureItem,
  type QuoteSyncProgress,
} from './components/QuoteSyncBanner';
import ClassifyModal from './components/modals/ClassifyModal';
import RecordModal, { type RecordPayload } from './components/modals/RecordModal';
import CategoriesModal from './components/modals/CategoriesModal';
import DataModal from './components/modals/DataModal';
import SnapshotsModal from './components/modals/SnapshotsModal';
import SaveSnapshotModal from './components/modals/SaveSnapshotModal';
import GuideModal from './components/modals/GuideModal';
import ZipPasswordModal from './components/modals/ZipPasswordModal';

type ModalKind =
  | null
  | 'record'
  | 'categories'
  | 'data'
  | 'snapshots'
  | 'save_snapshot'
  | 'classify'
  | 'zip_password'
  | 'guide';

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
  const [quoteProgress, setQuoteProgress] = useState<QuoteSyncProgress | null>(
    null,
  );
  const [syncFailures, setSyncFailures] = useState<QuoteFailureItem[]>([]);
  const [retryingIds, setRetryingIds] = useState<Set<string>>(new Set());
  const [importLoading, setImportLoading] = useState(false);
  const [pendingImport, setPendingImport] = useState<{
    rows: EAccountRow[];
    fileName: string;
  } | null>(null);
  const [pendingZip, setPendingZip] = useState<{
    fileName: string;
    buffer: ArrayBuffer;
    error?: string;
  } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [budgetInput, setBudgetInput] = useState('');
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
    async (fileName: string, buffer: ArrayBuffer, password?: string) => {
      if (!data) return;
      setImportLoading(true);
      try {
        const parsed = await parseEAccountFile(buffer, fileName, { password });
        setPendingZip(null);
        const unknown = parsed.rows.filter(
          (r) => !data.codeCategoryMap[r.code],
        );
        if (unknown.length > 0) {
          setPendingImport({ rows: parsed.rows, fileName });
          setModal('classify');
        } else {
          const result = applyEAccountImport(data, parsed.rows, {});
          commit(result.next);
          setModal(null);
          showToast(importSummaryText(result));
        }
      } catch (e) {
        if (e instanceof ZipPasswordError) {
          setPendingZip({
            fileName,
            buffer,
            error: e.reason === 'wrong' ? e.message : undefined,
          });
          setModal('zip_password');
          return;
        }
        setPendingZip(null);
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

  const syncQuotesForHoldings = useCallback(
    async (
      current: PortfolioData,
      targetIds: Set<string> | null,
      onProgressUpdate: (p: QuoteSyncProgress) => void,
    ): Promise<{
      next: PortfolioData;
      okCount: number;
      failures: QuoteFailureItem[];
    }> => {
      const targets = current.holdings.filter(
        (h) =>
          h.source !== 'cash' &&
          Boolean(h.code) &&
          (!targetIds || targetIds.has(h.id)),
      );
      const fundCodes = [
        ...new Set(
          targets
            .filter(
              (h) => h.source === 'e_account' || h.source === 'manual_fund',
            )
            .map((h) => h.code!),
        ),
      ];
      const exCodes = [
        ...new Set(
          targets.filter((h) => h.source === 'exchange').map((h) => h.code!),
        ),
      ];
      const totalCodes = fundCodes.length + exCodes.length;
      if (totalCodes === 0) {
        return { next: current, okCount: 0, failures: [] };
      }

      const nameByCode = new Map<string, string>();
      for (const h of targets) {
        if (h.code && !nameByCode.has(h.code)) nameByCode.set(h.code, h.name);
      }

      onProgressUpdate({ completed: 0, total: totalCodes, phase: 'quote' });
      let fundCompleted = 0;
      let exCompleted = 0;
      let fundHistCompleted = 0;
      let exHistCompleted = 0;
      let histTotal = 0;

      const unsubscribe = store.subscribeQuoteProgress((ev) => {
        if (ev.kind === 'fund' || ev.kind === 'exchange') {
          if (ev.kind === 'fund') fundCompleted = ev.completed;
          else exCompleted = ev.completed;
          onProgressUpdate({
            phase: 'quote',
            completed: Math.min(totalCodes, fundCompleted + exCompleted),
            total: totalCodes,
            currentName: ev.code ? nameByCode.get(ev.code) : undefined,
          });
        } else {
          if (ev.kind === 'fund_history') fundHistCompleted = ev.completed;
          else exHistCompleted = ev.completed;
          if (histTotal > 0) {
            onProgressUpdate({
              phase: 'history',
              completed: Math.min(histTotal, fundHistCompleted + exHistCompleted),
              total: histTotal,
              currentName: ev.code ? nameByCode.get(ev.code) : undefined,
            });
          }
        }
      });

      try {
        const [funds, exs] = await Promise.all([
          store.fetchFunds(fundCodes).catch((err): FundQuoteResult[] => {
            const msg = err instanceof Error ? err.message : String(err);
            return fundCodes.map((code) => ({
              code,
              ok: false,
              error: msg,
            }));
          }),
          store.fetchExchange(exCodes).catch((err): ExchangeQuoteResult[] => {
            const msg = err instanceof Error ? err.message : String(err);
            return exCodes.map((code) => ({
              code,
              ok: false,
              error: msg,
            }));
          }),
        ]);

        const fundMap = new Map(funds.map((r) => [r.code, r]));
        const exMap = new Map(exs.map((r) => [r.code, r]));
        let okCount = 0;
        const failures: QuoteFailureItem[] = [];

        let holdings = current.holdings.map((h) => {
          if (h.source === 'cash' || !h.code) return h;
          if (targetIds && !targetIds.has(h.id)) return h;

          if (h.source === 'e_account' || h.source === 'manual_fund') {
            const r = fundMap.get(h.code);
            if (!r) return h;
            if (!r.ok || r.nav === undefined) {
              const errMsg = r.error ?? '净值拉取失败';
              failures.push({
                holdingId: h.id,
                code: h.code,
                name: r.name ?? h.name,
                source: h.source,
                error: errMsg,
              });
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
                quoteError: errMsg,
              };
            }
            okCount++;
            return {
              ...h,
              name: r.name ?? h.name,
              latestPrice: r.nav,
              priceDate: r.navDate ?? h.priceDate,
              dailyChangePct: r.dailyChangePct,
              quoteStatus: 'live' as const,
              quoteError: undefined,
            };
          }

          const r = exMap.get(h.code);
          if (!r) return h;
          if (!r.ok || r.price === undefined) {
            const errMsg = r.error ?? '行情拉取失败';
            failures.push({
              holdingId: h.id,
              code: h.code,
              name: r.name ?? h.name,
              source: h.source,
              error: errMsg,
            });
            return {
              ...h,
              quoteStatus: 'fallback' as const,
              quoteError: errMsg,
            };
          }
          okCount++;
          return {
            ...h,
            name: r.name ?? h.name,
            latestPrice: r.price,
            priceDate: r.date ?? h.priceDate,
            dailyChangePct: r.changePct,
            quoteStatus: 'live' as const,
            quoteError: undefined,
          };
        });

        // 第二阶段：拉取近 1 年历史计算市场温度计（跳过货币基金与当日已缓存最新指标）
        const needHistTargets = holdings.filter((h) => {
          if (h.source === 'cash' || !h.code) return false;
          if (targetIds && !targetIds.has(h.id)) return false;
          if (h.source === 'e_account' || h.source === 'manual_fund') {
            if (fundMap.get(h.code)?.isMoneyFund) return false;
          }
          if (h.marketMetrics && h.priceDate && h.marketMetrics.asOfDate === h.priceDate) {
            return false;
          }
          return true;
        });

        const histFundCodes = [
          ...new Set(
            needHistTargets
              .filter(
                (h) => h.source === 'e_account' || h.source === 'manual_fund',
              )
              .map((h) => h.code!),
          ),
        ];
        const histExCodes = [
          ...new Set(
            needHistTargets
              .filter((h) => h.source === 'exchange')
              .map((h) => h.code!),
          ),
        ];
        histTotal = histFundCodes.length + histExCodes.length;

        if (histTotal > 0) {
          onProgressUpdate({
            phase: 'history',
            completed: 0,
            total: histTotal,
          });
          const [fundHists, exHists] = await Promise.all([
            store.fetchFundHistory(histFundCodes).catch(() => []),
            store.fetchExchangeHistory(histExCodes).catch(() => []),
          ]);
          const fhMap = new Map(
            fundHists
              .filter((r) => r.ok && r.metrics)
              .map((r) => [r.code, r.metrics!]),
          );
          const ehMap = new Map(
            exHists
              .filter((r) => r.ok && r.metrics)
              .map((r) => [r.code, r.metrics!]),
          );
          holdings = holdings.map((h) => {
            if (h.source === 'cash' || !h.code) return h;
            const m =
              h.source === 'exchange' ? ehMap.get(h.code) : fhMap.get(h.code);
            return m ? { ...h, marketMetrics: m } : h;
          });
        }

        return {
          next: {
            ...current,
            holdings,
            lastQuoteSyncAt: new Date().toISOString(),
          },
          okCount,
          failures,
        };
      } finally {
        unsubscribe();
      }
    },
    [],
  );

  const handleUpdateQuotes = useCallback(async () => {
    if (!data || quoteLoading || retryingIds.size > 0) return;
    setQuoteLoading(true);
    setQuoteProgress(null);
    try {
      const { next, okCount, failures } = await syncQuotesForHoldings(
        data,
        null,
        setQuoteProgress,
      );
      if (okCount === 0 && failures.length === 0) {
        showToast('当前没有需要更新行情的资产项', 'warn');
        return;
      }
      commit(next);
      setSyncFailures(failures);
      if (failures.length === 0) {
        showToast(`行情已更新：全部 ${okCount} 项成功`);
      } else {
        showToast(
          `行情已更新：成功 ${okCount} 项，${failures.length} 项失败（详见下方清单）`,
          'warn',
        );
      }
    } catch (e) {
      showToast(
        `行情更新失败：${e instanceof Error ? e.message : String(e)}`,
        'err',
      );
    } finally {
      setQuoteLoading(false);
      setQuoteProgress(null);
    }
  }, [data, quoteLoading, retryingIds, syncQuotesForHoldings, commit, showToast]);

  const handleRetryQuotes = useCallback(
    async (targetIds?: string[]) => {
      if (!data || quoteLoading || retryingIds.size > 0) return;
      const ids = targetIds ?? syncFailures.map((f) => f.holdingId);
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      setRetryingIds(idSet);
      try {
        const { next, okCount, failures } = await syncQuotesForHoldings(
          data,
          idSet,
          () => {},
        );
        commit(next);
        const failMap = new Map(failures.map((f) => [f.holdingId, f]));
        setSyncFailures((prev) =>
          prev
            .filter((f) => !idSet.has(f.holdingId) || failMap.has(f.holdingId))
            .map((f) => failMap.get(f.holdingId) ?? f),
        );
        if (failures.length === 0) {
          showToast(`重试成功：${okCount} 项已更新`);
        } else {
          showToast(
            `重试完成：成功 ${okCount} 项，仍有 ${failures.length} 项失败`,
            'warn',
          );
        }
      } catch (e) {
        showToast(
          `重试失败：${e instanceof Error ? e.message : String(e)}`,
          'err',
        );
      } finally {
        setRetryingIds(new Set());
      }
    },
    [
      data,
      quoteLoading,
      retryingIds,
      syncFailures,
      syncQuotesForHoldings,
      commit,
      showToast,
    ],
  );

  /* ------------------------------- 保存快照 ------------------------------ */

  const handleSaveSnapshot = useCallback(
    (payload: {
      date: string;
      netInflow?: number;
      initialPrincipal?: number;
      note?: string;
    }) => {
      if (!data) return;
      const scValues = subCategoryValueMap(data);
      const bySubCategory: Record<string, number> = {};
      for (const [k, v] of scValues) bySubCategory[k] = v;
      const snapshot = {
        id: newId('snap'),
        date: payload.date,
        totalValue: totalValue(data),
        rebalanceTotalValue: rebalanceTotalValue(data),
        netInflow: payload.netInflow,
        initialPrincipal: payload.initialPrincipal,
        note: payload.note,
        bySubCategory,
      };
      const snapshots = [
        ...data.snapshots.filter((s) => s.date !== payload.date),
        snapshot,
      ].sort((a, b) => a.date.localeCompare(b.date));
      commit({ ...data, snapshots });
      setModal(null);
      showToast('快照已保存');
    },
    [data, commit, showToast],
  );

  const handleUpdateSnapshot = useCallback(
    (
      id: string,
      patch: { netInflow?: number; initialPrincipal?: number; note?: string },
    ) => {
      if (!data) return;
      const snapshots = data.snapshots.map((s) =>
        s.id === id ? { ...s, ...patch } : s,
      );
      commit({ ...data, snapshots });
      showToast('快照记录已更新');
    },
    [data, commit, showToast],
  );

  const handleDeleteSnapshot = useCallback(
    (id: string) => {
      if (!data) return;
      const snapshots = data.snapshots.filter((s) => s.id !== id);
      commit({ ...data, snapshots });
      showToast('快照已删除');
    },
    [data, commit, showToast],
  );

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
          tag:
            payload.tag !== undefined
              ? payload.tag.trim() || undefined
              : x.tag,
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

  const money = parseFloat(budgetInput.replace(/[,\s]/g, '')) || 0;
  const rebalancePlan = useMemo(
    () => (data ? planRebalance(data, money) : null),
    [data, money],
  );
  const planBySubId = useMemo(() => {
    if (!rebalancePlan || money <= 0) return undefined;
    const map = new Map<string, SubCategoryPlan>();
    for (const p of rebalancePlan.plans) map.set(p.subCategory.id, p);
    return map;
  }, [rebalancePlan, money]);

  if (!loaded || !data || !rebalancePlan) {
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
        lastQuoteSyncAt={data.lastQuoteSyncAt}
        onImport={handleImportClick}
        importLoading={importLoading}
        onQuotes={handleUpdateQuotes}
        quoteLoading={quoteLoading}
        quoteProgress={quoteProgress}
        onRecord={() => {
          setRecordInit({});
          setModal('record');
        }}
        onCategories={() => setModal('categories')}
        onData={() => setModal('data')}
        onGuide={() => setModal('guide')}
      />

      <main className="mx-auto max-w-[1120px] space-y-3.5 px-5 pb-12 pt-4">
        <OverviewCard
          data={data}
          onSaveSnapshot={() => setModal('save_snapshot')}
          onOpenSnapshots={() => setModal('snapshots')}
        />
        <MonthlyPlanCard
          budgetInput={budgetInput}
          onBudgetChange={setBudgetInput}
          money={money}
          plan={rebalancePlan}
        />
        <QuoteSyncBanner
          loading={quoteLoading}
          progress={quoteProgress}
          failures={syncFailures}
          retryingIds={retryingIds}
          onRetryOne={(id) => void handleRetryQuotes([id])}
          onRetryAll={() => void handleRetryQuotes()}
          onDismissFailures={() => setSyncFailures([])}
        />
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
          onSetExpanded={setExpanded}
          planBySubId={planBySubId}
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
      {modal === 'save_snapshot' && (
        <SaveSnapshotModal
          data={data}
          suggestedBudget={money > 0 ? money : undefined}
          onConfirm={handleSaveSnapshot}
          onClose={() => setModal(null)}
        />
      )}
      {modal === 'snapshots' && (
        <SnapshotsModal
          data={data}
          onUpdateSnapshot={handleUpdateSnapshot}
          onDeleteSnapshot={handleDeleteSnapshot}
          onOpenSave={() => setModal('save_snapshot')}
          onClose={() => setModal(null)}
        />
      )}
      {modal === 'guide' && <GuideModal onClose={() => setModal(null)} />}
      {modal === 'zip_password' && pendingZip && (
        <ZipPasswordModal
          fileName={pendingZip.fileName}
          error={pendingZip.error}
          busy={importLoading}
          onSubmit={(pwd) =>
            void handleImportBuffer(pendingZip.fileName, pendingZip.buffer, pwd)
          }
          onClose={() => {
            setModal(null);
            setPendingZip(null);
          }}
        />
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
