import type { PortfolioData } from './types';
import type {
  ExchangeQuoteResult,
  FundQuoteResult,
  HistoryMetricsResult,
  QuoteProgressEvent,
} from '../../electron/quotes';

/**
 * 统一前端访问层：
 * - Electron 环境：走 IPC（本地 JSON 文件读写、系统对话框、直连行情接口）
 * - 纯浏览器 vite dev：降级到 localStorage + /api/quotes/* dev middleware
 */

export interface ElectronAPI {
  loadData(): Promise<string | null>;
  saveData(json: string): Promise<boolean>;
  getDataPath(): Promise<string>;
  chooseDataDir(): Promise<string | null>;
  exportJson(json: string, suggestedName?: string): Promise<boolean>;
  importJson(): Promise<{ fileName: string; content: string } | null>;
  openEAccountFile(): Promise<{ fileName: string; data: Uint8Array } | null>;
  fetchFunds(codes: string[]): Promise<FundQuoteResult[]>;
  fetchExchange(codes: string[]): Promise<ExchangeQuoteResult[]>;
  fetchFundHistory?: (codes: string[]) => Promise<HistoryMetricsResult[]>;
  fetchExchangeHistory?: (codes: string[]) => Promise<HistoryMetricsResult[]>;
  onQuoteProgress?: (cb: (ev: QuoteProgressEvent) => void) => () => void;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

const LS_KEY = 'dca-compass:data';
const LEGACY_LS_KEY = 'lazy-investment:data';

export function isElectron(): boolean {
  return typeof window !== 'undefined' && !!window.electronAPI;
}

/* ------------------------------ 数据读写 ------------------------------ */

export async function loadData(): Promise<PortfolioData | null> {
  if (window.electronAPI) {
    const json = await window.electronAPI.loadData();
    return json ? (JSON.parse(json) as PortfolioData) : null;
  }
  const json = localStorage.getItem(LS_KEY) ?? localStorage.getItem(LEGACY_LS_KEY);
  return json ? (JSON.parse(json) as PortfolioData) : null;
}

export async function saveData(data: PortfolioData): Promise<void> {
  const json = JSON.stringify(data, null, 2);
  if (window.electronAPI) {
    await window.electronAPI.saveData(json);
  } else {
    localStorage.setItem(LS_KEY, json);
  }
}

export async function getDataPathLabel(): Promise<string> {
  if (window.electronAPI) return window.electronAPI.getDataPath();
  return '浏览器 localStorage（开发预览模式）';
}

export async function chooseDataDir(): Promise<string | null> {
  if (window.electronAPI) return window.electronAPI.chooseDataDir();
  return null;
}

/* ----------------------------- 导入 / 导出 ----------------------------- */

export async function exportJsonBackup(data: PortfolioData): Promise<boolean> {
  const name = `dca-compass-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const json = JSON.stringify(data, null, 2);
  if (window.electronAPI) {
    return window.electronAPI.exportJson(json, name);
  }
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
  return true;
}

function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    // 部分浏览器取消选择不触发事件，这里用 window focus 兜底
    const onFocus = () => {
      setTimeout(() => {
        if (!input.files || input.files.length === 0) resolve(null);
        window.removeEventListener('focus', onFocus);
      }, 300);
    };
    window.addEventListener('focus', onFocus);
    input.click();
  });
}

export async function importJsonBackup(): Promise<{
  fileName: string;
  data: PortfolioData;
} | null> {
  if (window.electronAPI) {
    const res = await window.electronAPI.importJson();
    if (!res) return null;
    return { fileName: res.fileName, data: JSON.parse(res.content) as PortfolioData };
  }
  const file = await pickFile('.json,application/json');
  if (!file) return null;
  const text = await file.text();
  return { fileName: file.name, data: JSON.parse(text) as PortfolioData };
}

export async function openEAccountFile(): Promise<{
  fileName: string;
  buffer: ArrayBuffer;
} | null> {
  if (window.electronAPI) {
    const res = await window.electronAPI.openEAccountFile();
    if (!res) return null;
    const data = res.data;
    const buffer =
      data instanceof Uint8Array
        ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
        : new Uint8Array(data).buffer;
    return { fileName: res.fileName, buffer: buffer as ArrayBuffer };
  }
  const file = await pickFile('.xlsx,.zip');
  if (!file) return null;
  return { fileName: file.name, buffer: await file.arrayBuffer() };
}

/* -------------------------------- 行情 --------------------------------- */

export function subscribeQuoteProgress(
  cb: (ev: QuoteProgressEvent) => void,
): () => void {
  if (typeof window !== 'undefined' && typeof window.electronAPI?.onQuoteProgress === 'function') {
    return window.electronAPI.onQuoteProgress(cb);
  }
  return () => {};
}

export async function fetchFunds(codes: string[]): Promise<FundQuoteResult[]> {
  if (codes.length === 0) return [];
  if (window.electronAPI) return window.electronAPI.fetchFunds(codes);
  const res = await fetch(`/api/quotes/funds?codes=${encodeURIComponent(codes.join(','))}`);
  if (!res.ok) throw new Error(`行情接口异常 HTTP ${res.status}`);
  return res.json() as Promise<FundQuoteResult[]>;
}

export async function fetchExchange(
  codes: string[],
): Promise<ExchangeQuoteResult[]> {
  if (codes.length === 0) return [];
  if (window.electronAPI) return window.electronAPI.fetchExchange(codes);
  const res = await fetch(`/api/quotes/exchange?codes=${encodeURIComponent(codes.join(','))}`);
  if (!res.ok) throw new Error(`行情接口异常 HTTP ${res.status}`);
  return res.json() as Promise<ExchangeQuoteResult[]>;
}

export async function fetchFundHistory(
  codes: string[],
): Promise<HistoryMetricsResult[]> {
  if (codes.length === 0) return [];
  if (typeof window.electronAPI?.fetchFundHistory === 'function') {
    return window.electronAPI.fetchFundHistory(codes);
  }
  const res = await fetch(
    `/api/quotes/history/funds?codes=${encodeURIComponent(codes.join(','))}`,
  );
  if (!res.ok) throw new Error(`历史净值接口异常 HTTP ${res.status}`);
  return res.json() as Promise<HistoryMetricsResult[]>;
}

export async function fetchExchangeHistory(
  codes: string[],
): Promise<HistoryMetricsResult[]> {
  if (codes.length === 0) return [];
  if (typeof window.electronAPI?.fetchExchangeHistory === 'function') {
    return window.electronAPI.fetchExchangeHistory(codes);
  }
  const res = await fetch(
    `/api/quotes/history/exchange?codes=${encodeURIComponent(codes.join(','))}`,
  );
  if (!res.ok) throw new Error(`历史行情接口异常 HTTP ${res.status}`);
  return res.json() as Promise<HistoryMetricsResult[]>;
}
