import * as XLSX from 'xlsx';
import {
  configure,
  ERR_ENCRYPTED,
  ERR_INVALID_PASSWORD,
  Uint8ArrayReader,
  Uint8ArrayWriter,
  ZipReader,
} from '@zip.js/zip.js';

configure({ useWebWorkers: false });

/**
 * E 账户持有信息表解析。
 * - 输入 ArrayBuffer + 文件名：.zip 先解压取内含 .xlsx（支持密码解密），.xlsx 直接读取。
 * - 优先读取「持有信息」sheet，否则取第一个 sheet。
 * - 前 15 行内动态定位表头行（同时包含「基金代码」与「持有份额」）。
 * - 真实表数值为字符串（含千分位逗号），列名「资产情况\n（结算币种）」含换行，
 *   因此全部用 includes 匹配。
 * - 只保留基金代码为 6 位数字且持有份额 > 0 的行，过滤表尾汇总/免责声明。
 * - 同一基金代码跨销售机构自动合并：份额与资产累加，保留最新净值。
 */

export class ZipPasswordError extends Error {
  readonly reason: 'required' | 'wrong';

  constructor(reason: 'required' | 'wrong') {
    super(
      reason === 'required'
        ? '该 .zip 压缩包已加密，请输入解压密码（通常为证件号后 6 位）'
        : '解压密码不正确，请检查后重试',
    );
    this.name = 'ZipPasswordError';
    this.reason = reason;
  }
}

export interface EAccountRow {
  code: string;
  name: string;
  shares: number;
  sharesDate?: string;
  nav?: number;
  navDate?: string;
  value: number;
  currency?: string;
  agency?: string;
}

export interface EAccountParseResult {
  rows: EAccountRow[];
  sheetName: string;
  /** 被过滤掉的非持仓行数（汇总/免责声明等） */
  skippedRows: number;
}

const HEADER_SCAN_ROWS = 15;

const COLS = {
  code: '基金代码',
  name: '基金名称',
  shares: '持有份额',
  sharesDate: '份额日期',
  nav: '基金净值',
  navDate: '净值日期',
  value: '资产情况',
  currency: '结算币种',
  agency: '销售机构',
} as const;

/** 数值字段可能是数字或「1,234.56」字符串，统一转浮点 */
export function parseNum(raw: unknown): number {
  if (raw === null || raw === undefined) return 0;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  const n = parseFloat(String(raw).replace(/[,\s]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

function cellStr(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  return String(raw).trim();
}

/** 清洗基金代码：去空白与非数字字符，须为 6 位数字 */
function cleanCode(raw: unknown): string | null {
  const s = cellStr(raw).replace(/\D/g, '');
  return /^\d{6}$/.test(s) ? s : null;
}

function findColIndex(headerRow: unknown[], keyword: string): number {
  return headerRow.findIndex((c) => cellStr(c).includes(keyword));
}

async function extractXlsxBuffer(
  data: ArrayBuffer,
  fileName: string,
  password?: string,
): Promise<ArrayBuffer> {
  if (/\.zip$/i.test(fileName)) {
    const reader = new ZipReader(new Uint8ArrayReader(new Uint8Array(data)));
    try {
      const entries = await reader.getEntries();
      const entry = entries.find(
        (e) => !e.directory && /\.xlsx$/i.test(e.filename),
      );
      if (!entry || entry.directory) {
        throw new Error('压缩包中未找到 .xlsx 文件');
      }
      if (entry.encrypted && !password) {
        throw new ZipPasswordError('required');
      }
      const bytes = await entry.getData(
        new Uint8ArrayWriter(),
        password ? { password } : undefined,
      );
      return bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer;
    } catch (e) {
      if (e instanceof ZipPasswordError) throw e;
      const msg = e instanceof Error ? e.message : String(e);
      if (msg === '压缩包中未找到 .xlsx 文件') throw e;
      if (
        msg === ERR_INVALID_PASSWORD ||
        /invalid password/i.test(msg)
      ) {
        throw new ZipPasswordError('wrong');
      }
      if (msg === ERR_ENCRYPTED || /encrypted/i.test(msg)) {
        throw new ZipPasswordError(password ? 'wrong' : 'required');
      }
      throw new Error(`无法读取 .zip 文件：${msg}`);
    } finally {
      await reader.close().catch(() => {});
    }
  }
  if (/\.xlsx$/i.test(fileName)) return data;
  throw new Error(`不支持的文件类型：${fileName}（仅支持 .xlsx / .zip）`);
}

export async function parseEAccountFile(
  data: ArrayBuffer,
  fileName: string,
  options?: { password?: string },
): Promise<EAccountParseResult> {
  const xlsxBuf = await extractXlsxBuffer(data, fileName, options?.password);
  const wb = XLSX.read(xlsxBuf, { type: 'array' });
  const sheetName = wb.SheetNames.includes('持有信息')
    ? '持有信息'
    : wb.SheetNames[0];
  if (!sheetName) throw new Error('文件中没有可用的工作表');
  const sheet = wb.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    raw: false,
  });

  // 定位表头行：同一行内同时包含「基金代码」与「持有份额」
  let headerIdx = -1;
  for (let i = 0; i < Math.min(HEADER_SCAN_ROWS, rows.length); i++) {
    const row = rows[i] ?? [];
    const hasCode = row.some((c) => cellStr(c).includes(COLS.code));
    const hasShares = row.some((c) => cellStr(c).includes(COLS.shares));
    if (hasCode && hasShares) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx < 0) {
    throw new Error('未在前 15 行中找到表头（需要包含「基金代码」「持有份额」）');
  }

  const header = rows[headerIdx] ?? [];
  const idx = {
    code: findColIndex(header, COLS.code),
    name: findColIndex(header, COLS.name),
    shares: findColIndex(header, COLS.shares),
    sharesDate: findColIndex(header, COLS.sharesDate),
    nav: findColIndex(header, COLS.nav),
    navDate: findColIndex(header, COLS.navDate),
    value: findColIndex(header, COLS.value),
    currency: findColIndex(header, COLS.currency),
    agency: findColIndex(header, COLS.agency),
  };
  const get = (row: unknown[], i: number) => (i >= 0 ? row[i] : '');

  const merged = new Map<string, EAccountRow>();
  let skippedRows = 0;
  for (let r = headerIdx + 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const code = cleanCode(get(row, idx.code));
    const shares = parseNum(get(row, idx.shares));
    if (!code || shares <= 0) {
      // 非空行才计为被跳过的脏数据（完全空行忽略）
      if (row.some((c) => cellStr(c) !== '')) skippedRows++;
      continue;
    }
    const name = cellStr(get(row, idx.name)) || code;
    const navDate = cellStr(get(row, idx.navDate)) || undefined;
    const navRaw = get(row, idx.nav);
    const nav = parseNum(navRaw) > 0 ? parseNum(navRaw) : undefined;
    const value = parseNum(get(row, idx.value));
    const sharesDate = cellStr(get(row, idx.sharesDate)) || undefined;
    const currency = cellStr(get(row, idx.currency)) || undefined;
    const agency = cellStr(get(row, idx.agency)) || undefined;

    const prev = merged.get(code);
    if (!prev) {
      merged.set(code, {
        code,
        name,
        shares,
        sharesDate,
        nav,
        navDate,
        value,
        currency,
        agency,
      });
    } else {
      // 同一基金代码跨销售机构合并：份额与资产累加，保留最新净值
      prev.shares += shares;
      prev.value += value;
      if (nav !== undefined && (!prev.navDate || !navDate || navDate >= prev.navDate)) {
        prev.nav = nav;
        prev.navDate = navDate ?? prev.navDate;
      }
      if (!prev.name && name) prev.name = name;
      if (!prev.agency && agency) prev.agency = agency;
    }
  }

  return { rows: [...merged.values()], sheetName, skippedRows };
}
