import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchFundQuotes,
  parseFundSearchName,
  parseLsjzJson,
  parseTencentQuotes,
  prefixExchangeCode,
  type QuoteProgressEvent,
} from '../../../electron/quotes';

/** 构造腾讯行情行：v_xxx="51~名称~代码~最新~昨收~...~时间戳~...~涨跌~涨跌幅~..." */
function tencentLine(
  prefixed: string,
  fields: { name?: string; code?: string; price?: string; prevClose?: string; ts?: string; changePct?: string },
): string {
  const parts = new Array(46).fill('0');
  parts[0] = '51';
  parts[1] = fields.name ?? '测试标的';
  parts[2] = fields.code ?? prefixed.slice(2);
  parts[3] = fields.price ?? '4.021';
  parts[4] = fields.prevClose ?? '4.010';
  parts[30] = fields.ts ?? '20240102150000';
  parts[32] = fields.changePct ?? '0.27';
  return `v_${prefixed}="${parts.join('~')}";`;
}

describe('东方财富 lsjz 解析（场外基金净值）', () => {
  it('普通基金：解析净值、日期与日涨跌幅', () => {
    const json = {
      ErrCode: 0,
      Data: {
        LSJZList: [
          {
            FSRQ: '2024-01-02',
            DWJZ: '1.2345',
            NAVTYPE: '1',
            JZZZL: '0.52',
          },
        ],
      },
    };
    const r = parseLsjzJson('110011', json);
    expect(r.ok).toBe(true);
    expect(r.nav).toBeCloseTo(1.2345);
    expect(r.navDate).toBe('2024-01-02');
    expect(r.dailyChangePct).toBeCloseTo(0.52);
    expect(r.isMoneyFund).toBe(false);
  });

  it('货币基金 NAVTYPE=2：单位净值固定 1.0', () => {
    const json = {
      Data: {
        LSJZList: [
          { FSRQ: '2024-01-02', DWJZ: '', NAVTYPE: '2', JZZZL: '' },
        ],
      },
    };
    const r = parseLsjzJson('000198', json);
    expect(r.ok).toBe(true);
    expect(r.nav).toBe(1);
    expect(r.isMoneyFund).toBe(true);
  });

  it('空数据返回失败状态', () => {
    expect(parseLsjzJson('999999', { Data: { LSJZList: [] } }).ok).toBe(false);
    expect(parseLsjzJson('999999', {}).ok).toBe(false);
  });
});

describe('腾讯行情解析（场内 ETF / A股）', () => {
  it('交易所前缀规则', () => {
    expect(prefixExchangeCode('510300')).toBe('sh510300');
    expect(prefixExchangeCode('600519')).toBe('sh600519');
    expect(prefixExchangeCode('000001')).toBe('sz000001');
    expect(prefixExchangeCode('159915')).toBe('sz159915');
    expect(prefixExchangeCode('300750')).toBe('sz300750');
    expect(prefixExchangeCode('430047')).toBe('bj430047');
    expect(prefixExchangeCode('830799')).toBe('bj830799');
    expect(prefixExchangeCode('920001')).toBe('bj920001');
    expect(prefixExchangeCode('sh510300')).toBe('sh510300');
    expect(prefixExchangeCode('SZ159915')).toBe('sz159915');
    expect(prefixExchangeCode('hk00700')).toBe('hk00700');
  });

  it('批量行情：按行解析名称、代码、最新价、日期与涨跌幅', () => {
    const text = [
      tencentLine('sh510300', { name: '沪深300ETF', code: '510300', price: '4.021', ts: '20240102150000', changePct: '0.27' }),
      tencentLine('sz159915', { name: '创业板ETF', code: '159915', price: '1.952', ts: '20240102150000', changePct: '-1.03' }),
    ].join('\n');
    const rows = parseTencentQuotes(text);
    expect(rows).toHaveLength(2);
    const etf = rows.find((r) => r.code === '510300')!;
    expect(etf.ok).toBe(true);
    expect(etf.name).toBe('沪深300ETF');
    expect(etf.price).toBeCloseTo(4.021);
    expect(etf.date).toBe('2024-01-02');
    expect(etf.changePct).toBeCloseTo(0.27);
    const cyb = rows.find((r) => r.code === '159915')!;
    expect(cyb.changePct).toBeCloseTo(-1.03);
    expect(cyb.prefixed).toBe('sz159915');
  });

  it('最新价为 0 时回退昨收价', () => {
    const text = tencentLine('sh510300', {
      name: '沪深300ETF',
      code: '510300',
      price: '0',
      prevClose: '4.010',
    });
    const [r] = parseTencentQuotes(text);
    expect(r.price).toBeCloseTo(4.01);
    expect(r.ok).toBe(true);
  });

  it('GBK 解码可用（Node 内置 TextDecoder）', () => {
    // “中” GBK = 0xD6 0xD0
    const decoded = new TextDecoder('gbk').decode(new Uint8Array([0xd6, 0xd0]));
    expect(decoded).toBe('中');
  });
});

describe('parseFundSearchName（东财 FundSearchAPI 名称解析）', () => {
  it('按 CODE 精确匹配取 NAME', () => {
    const json = {
      Datas: [
        { CODE: '000001', NAME: '华夏成长混合' },
        { CODE: '110011', NAME: '易方达中小盘混合' },
      ],
    };
    expect(parseFundSearchName('110011', json)).toBe('易方达中小盘混合');
  });

  it('无精确匹配时取首项', () => {
    const json = { Datas: [{ CODE: '110011', NAME: '易方达' }] };
    expect(parseFundSearchName('999999', json)).toBe('易方达');
  });

  it('NAME 缺失时回退 FundBaseInfo.SHORTNAME', () => {
    const json = {
      Datas: [{ CODE: '110011', FundBaseInfo: { SHORTNAME: '易方达中小盘' } }],
    };
    expect(parseFundSearchName('110011', json)).toBe('易方达中小盘');
  });

  it('Datas 缺失或为空返回 undefined', () => {
    expect(parseFundSearchName('110011', { Datas: [] })).toBeUndefined();
    expect(parseFundSearchName('110011', {})).toBeUndefined();
    expect(parseFundSearchName('110011', null)).toBeUndefined();
    expect(parseFundSearchName('110011', { Datas: 'x' })).toBeUndefined();
  });
});

describe('fetchFundQuotes 单只重试与名称补全', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const okJson = {
    Data: {
      LSJZList: [
        { FSRQ: '2024-01-02', DWJZ: '1.2345', NAVTYPE: '1', JZZZL: '0.5' },
      ],
    },
  };
  const navResponse = () =>
    new Response(JSON.stringify(okJson), { status: 200 });
  const nameResponse = () =>
    new Response(
      JSON.stringify({
        ErrCode: 0,
        Datas: [{ CODE: '110011', NAME: '易方达中小盘混合' }],
      }),
      { status: 200 },
    );

  /** 按 URL 路由 mock：FundSearch 名称接口与 lsjz 净值接口分别由 handler 控制 */
  const mockFetch = (handler: (url: string) => Promise<Response>) => {
    const m = vi.fn((url: unknown) => handler(String(url)));
    vi.stubGlobal('fetch', m);
    return m;
  };

  it('首次失败自动重试 1 次后成功，并并行补全基金名称', async () => {
    let fundCalls = 0;
    mockFetch(async (url) => {
      if (url.includes('FundSearch')) return nameResponse();
      fundCalls++;
      if (fundCalls === 1)
        throw new Error('The operation was aborted due to timeout');
      return navResponse();
    });
    const [r] = await fetchFundQuotes(['110011']);
    expect(fundCalls).toBe(2);
    expect(r.ok).toBe(true);
    expect(r.nav).toBeCloseTo(1.2345);
    expect(r.name).toBe('易方达中小盘混合');
  });

  it('两次都失败返回失败状态，不中断整体；名称仍可补全', async () => {
    let fundCalls = 0;
    mockFetch(async (url) => {
      if (url.includes('FundSearch')) return nameResponse();
      fundCalls++;
      throw new Error('timeout');
    });
    const [r] = await fetchFundQuotes(['110011']);
    expect(fundCalls).toBe(2);
    expect(r.ok).toBe(false);
    expect(r.error).toContain('timeout');
    expect(r.name).toBe('易方达中小盘混合');
  });

  it('首成功请求不重试；名称接口失败不影响净值结果', async () => {
    let fundCalls = 0;
    mockFetch(async (url) => {
      if (url.includes('FundSearch')) throw new Error('name api down');
      fundCalls++;
      return navResponse();
    });
    const [r] = await fetchFundQuotes(['110011']);
    expect(fundCalls).toBe(1);
    expect(r.ok).toBe(true);
    expect(r.name).toBeUndefined();
  });

  it('批量查询不调用名称补全接口', async () => {
    const m = mockFetch(async () => navResponse());
    const rs = await fetchFundQuotes(['110011', '220022']);
    expect(rs).toHaveLength(2);
    expect(
      m.mock.calls.every(([u]) => !String(u).includes('FundSearch')),
    ).toBe(true);
    expect(rs.every((r) => r.name === undefined)).toBe(true);
  });

  it('批量查询时按完成顺序触发 onProgress 回调', async () => {
    mockFetch(async () => navResponse());
    const events: QuoteProgressEvent[] = [];
    await fetchFundQuotes(['110011', '220022', '330033'], (ev) =>
      events.push(ev),
    );
    expect(events).toHaveLength(3);
    expect(events.map((e) => e.completed)).toEqual([1, 2, 3]);
    expect(events.every((e) => e.total === 3 && e.kind === 'fund' && e.ok)).toBe(
      true,
    );
  });
});
