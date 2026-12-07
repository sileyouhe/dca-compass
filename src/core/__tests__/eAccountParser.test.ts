import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import {
  configure,
  TextReader,
  Uint8ArrayReader,
  Uint8ArrayWriter,
  ZipWriter,
} from '@zip.js/zip.js';
import {
  parseEAccountFile,
  parseNum,
  ZipPasswordError,
} from '../eAccountParser';

configure({ useWebWorkers: false });

async function buildZipBuffer(
  entries: Array<{ name: string; content: ArrayBuffer | string }>,
  opts?: { password?: string; zipCrypto?: boolean },
): Promise<ArrayBuffer> {
  const writer = new ZipWriter(new Uint8ArrayWriter(), {
    password: opts?.password,
    zipCrypto: opts?.zipCrypto,
  });
  for (const item of entries) {
    const reader =
      typeof item.content === 'string'
        ? new TextReader(item.content)
        : new Uint8ArrayReader(new Uint8Array(item.content));
    await writer.add(item.name, reader);
  }
  const bytes = await writer.close();
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
}

/** 构造合成的脱敏 E 账户表格行 */
function makeSheetRows(): unknown[][] {
  return [
    ['XX-E账户 持有信息表', '', '', '', '', '', '', '', ''],
    ['导出日期：2024-01-02', '', '', '', '', '', '', '', ''],
    [
      '基金代码',
      '基金名称',
      '持有份额',
      '份额日期',
      '基金净值',
      '净值日期',
      '资产情况\n（结算币种）',
      '结算币种',
      '销售机构',
    ],
    [
      '110011',
      '示例成长混合A',
      '10,000.00',
      '2024-01-01',
      '1.2345',
      '2024-01-02',
      '12,345.00',
      '人民币',
      '平台甲',
    ],
    // 同一代码、不同销售机构 → 应合并
    [
      '110011',
      '示例成长混合A',
      '5,000.00',
      '2024-01-01',
      '1.2400',
      '2024-01-02',
      '6,200.00',
      '人民币',
      '平台乙',
    ],
    [
      '020002',
      '示例债券C',
      '1,234.56',
      '2024-01-01',
      '1.0100',
      '2024-01-01',
      '1,246.91',
      '人民币',
      '平台甲',
    ],
    // 份额为 0 → 应过滤
    [
      '000001',
      '示例混合D',
      '0',
      '',
      '1.0000',
      '2024-01-01',
      '0.00',
      '人民币',
      '平台甲',
    ],
    // 表尾汇总行 → 应过滤
    ['合计', '', '', '', '', '', '19,791.91', '', ''],
    // 免责声明行 → 应过滤
    ['免责声明：本表数据仅供参考，不作为交易依据', '', '', '', '', '', '', '', ''],
  ];
}

function makeXlsxBuffer(
  rows: unknown[][],
  sheetName = '持有信息',
): ArrayBuffer {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

describe('eAccountParser', () => {
  it('解析 .xlsx：表头定位、千分位数值、跨机构合并、过滤汇总/免责行', async () => {
    const buf = makeXlsxBuffer(makeSheetRows());
    const result = await parseEAccountFile(buf, 'e账户导出.xlsx');

    expect(result.sheetName).toBe('持有信息');
    expect(result.rows).toHaveLength(2);
    // 110011 合并两个销售机构：份额与资产累加
    const merged = result.rows.find((r) => r.code === '110011')!;
    expect(merged.shares).toBeCloseTo(15000);
    expect(merged.value).toBeCloseTo(18545);
    expect(merged.nav).toBeCloseTo(1.24); // 保留最新净值
    expect(merged.navDate).toBe('2024-01-02');
    // 020002 千分位字符串转数值
    const bond = result.rows.find((r) => r.code === '020002')!;
    expect(bond.shares).toBeCloseTo(1234.56);
    expect(bond.value).toBeCloseTo(1246.91);
    // 过滤：份额为0 + 合计 + 免责声明 = 3 行
    expect(result.skippedRows).toBe(3);
  });

  it('支持 .zip 输入：自动提取内含的 .xlsx', async () => {
    const buf = makeXlsxBuffer(makeSheetRows());
    const zipBuf = await buildZipBuffer([
      { name: '内部文件/e账户持有.xlsx', content: buf },
      { name: '说明.txt', content: 'dummy' },
    ]);

    const result = await parseEAccountFile(zipBuf, 'e账户导出.zip');
    expect(result.rows).toHaveLength(2);
    expect(result.rows.map((r) => r.code).sort()).toEqual([
      '020002',
      '110011',
    ]);
  });

  it('优先读取「持有信息」sheet，否则取第一个 sheet', async () => {
    // 场景1：没有「持有信息」sheet → 用第一个
    const buf1 = makeXlsxBuffer(makeSheetRows(), 'Sheet1');
    const r1 = await parseEAccountFile(buf1, 'a.xlsx');
    expect(r1.sheetName).toBe('Sheet1');
    expect(r1.rows).toHaveLength(2);

    // 场景2：第一个 sheet 是垃圾、第二个是「持有信息」→ 用持有信息
    const junk = XLSX.utils.aoa_to_sheet([['nothing'], ['here']]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, junk, '首页');
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet(makeSheetRows()),
      '持有信息',
    );
    const buf2 = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    const r2 = await parseEAccountFile(buf2, 'b.xlsx');
    expect(r2.sheetName).toBe('持有信息');
    expect(r2.rows).toHaveLength(2);
  });

  it('表头不在第一行也能定位；找不到表头时报错', async () => {
    await expect(
      parseEAccountFile(makeXlsxBuffer([['a', 'b'], ['c', 'd']]), 'x.xlsx'),
    ).rejects.toThrow('表头');
  });

  it('不支持的文件类型报错', async () => {
    await expect(
      parseEAccountFile(new ArrayBuffer(8), 'data.csv'),
    ).rejects.toThrow('不支持');
  });

  it('zip 中没有 xlsx 时报错', async () => {
    const buf = await buildZipBuffer([{ name: 'readme.txt', content: 'x' }]);
    await expect(parseEAccountFile(buf, 'x.zip')).rejects.toThrow('xlsx');
  });

  it('加密 zip（AES / ZipCrypto）：无密码提示需要密码，错密码报错，正确密码成功解析', async () => {
    const xlsxBuf = makeXlsxBuffer(makeSheetRows());

    for (const zipCrypto of [false, true]) {
      const zipBuf = await buildZipBuffer(
        [{ name: 'e账户持有.xlsx', content: xlsxBuf }],
        { password: '123456', zipCrypto },
      );

      let caughtNoPwd: unknown;
      try {
        await parseEAccountFile(zipBuf, 'e账户导出.zip');
      } catch (e) {
        caughtNoPwd = e;
      }
      expect(caughtNoPwd).toBeInstanceOf(ZipPasswordError);
      expect((caughtNoPwd as ZipPasswordError).reason).toBe('required');

      let caughtWrongPwd: unknown;
      try {
        await parseEAccountFile(zipBuf, 'e账户导出.zip', {
          password: 'wrong-password',
        });
      } catch (e) {
        caughtWrongPwd = e;
      }
      expect(caughtWrongPwd).toBeInstanceOf(ZipPasswordError);
      expect((caughtWrongPwd as ZipPasswordError).reason).toBe('wrong');

      const result = await parseEAccountFile(zipBuf, 'e账户导出.zip', {
        password: '123456',
      });
      expect(result.rows).toHaveLength(2);
    }
  });

  it('损坏的 zip 文件给出明确错误', async () => {
    const broken = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer;
    await expect(parseEAccountFile(broken, 'broken.zip')).rejects.toThrow(
      '无法读取 .zip 文件',
    );
  });

  it('parseNum 处理数字、千分位字符串与脏值', () => {
    expect(parseNum(1234.5)).toBeCloseTo(1234.5);
    expect(parseNum('1,234.56')).toBeCloseTo(1234.56);
    expect(parseNum('  88.8 ')).toBeCloseTo(88.8);
    expect(parseNum('')).toBe(0);
    expect(parseNum('—')).toBe(0);
    expect(parseNum(undefined)).toBe(0);
  });
});
