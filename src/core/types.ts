/** DCA Compass 数据模型 —— 全部数据存于本地单个 JSON 文件 */

/**
 * 一级分类 ID。默认为三笔钱 flexible / stable / long_term，
 * 用户可自由增删，因此类型为开放的 string（向后兼容已有 JSON 数据）。
 */
export type BucketId = string;

export interface Bucket {
  id: BucketId;
  name: string;
  /** 是否参与再平衡（灵活取用默认不参与） */
  includeInRebalance: boolean;
  order: number;
}

/** 二级分类（如 红利低波 / 标普500），挂在一级分类下 */
export interface SubCategory {
  id: string;
  bucketId: BucketId;
  name: string;
  /** 目标占比（0~1），相对参与再平衡的总市值 */
  targetRatio: number;
  order: number;
}

/**
 * 持仓来源：
 * - e_account：E 账户导出的场外基金（官方份额为准，全量导入可清仓移除）
 * - manual_fund：手动新增的场外基金（E 账户导入不覆盖；同代码出现时自动升级合并为 e_account）
 * - exchange：场内 ETF / 股票
 * - cash：现金项
 */
export type HoldingSource = 'e_account' | 'manual_fund' | 'exchange' | 'cash';

export interface HoldingMarketMetrics {
  /** 指标截止日期 YYYY-MM-DD（同日缓存判定） */
  asOfDate: string;
  /** 近 1 月涨跌幅（%） */
  ret1mPct?: number;
  /** 近 3 月涨跌幅（%） */
  ret3mPct?: number;
  /** 距近 1 年高点回撤（%，<= 0） */
  drawdown1yPct?: number;
  /** 历史跨度是否满约 1 年（>= 300 自然日） */
  isFullYear: boolean;
}

export interface Holding {
  id: string;
  source: HoldingSource;
  /** 基金/股票代码（现金项可空） */
  code?: string;
  name: string;
  subCategoryId: string;
  /** 份额 / 股数 */
  shares: number;
  /** 最新净值 / 最新价 */
  latestPrice: number;
  /** 净值/行情日期 YYYY-MM-DD */
  priceDate?: string;
  /** live=实时拉取成功；fallback=拉取失败沿用旧值；manual=手动维护 */
  quoteStatus?: 'live' | 'fallback' | 'manual';
  /** 最近一次行情拉取失败原因（成功时清空） */
  quoteError?: string;
  /** 日涨跌幅（%） */
  dailyChangePct?: number;
  /** 现金项余额（source=cash 时使用） */
  amount?: number;
  /** E 账户待对账增量：当月手工记的新增金额，下次导入官方表格后清零 */
  pendingDeltaAmount?: number;
  /** 选填成本（用于粗略参考） */
  costBasis?: number;
  /** 可选子标签，用于类内细分统计（如 标普500 / 纳斯达克）；留空时按名称自动识别 */
  tag?: string;
  /** 市场温度计（近 1 月 / 近 3 月 / 距近 1 年高点回撤） */
  marketMetrics?: HoldingMarketMetrics;
  /** 最近一次 E 账户导入的官方净值/日期/资产 */
  eAccountNav?: number;
  eAccountNavDate?: string;
  eAccountValue?: number;
  updatedAt: string;
}

export type TransactionType = 'buy' | 'sell' | 'calibrate';

export interface Transaction {
  id: string;
  /** 发生日期 YYYY-MM-DD */
  date: string;
  holdingId: string;
  holdingName: string;
  type: TransactionType;
  /** 资金变动：buy 为正、sell 为负；calibrate 不计入净投入 */
  amountDelta: number;
  sharesDelta?: number;
  note?: string;
}

export interface MonthlySnapshot {
  id: string;
  /** 快照日期 YYYY-MM-DD */
  date: string;
  totalValue: number;
  /** 参与再平衡部分的市值 */
  rebalanceTotalValue: number;
  /** 距上一期快照之间，外部净转入「参与再平衡投资池」的金额（存入为正、取出为负；首期不使用） */
  netInflow?: number;
  /** 仅首期选填：建档前已有持仓的历史累计投入本金（留空默认以首期市值起算） */
  initialPrincipal?: number;
  /** 选填备注 */
  note?: string;
  /** 距上次快照的净投入（buy - sell）——已废弃，仅为向后兼容旧 JSON 保留 */
  netInflowSincePrev?: number;
  /** 估算投资收益 ——已废弃，仅为向后兼容旧 JSON 保留 */
  estimatedProfit?: number;
  /** 各二级分类市值快照 */
  bySubCategory: Record<string, number>;
}

export interface RebalanceConfig {
  /** 绝对偏离阈值（如 0.10 = 目标 ±10 个百分点） */
  absThreshold: number;
  /** 相对偏离阈值（如 0.50 = 目标的 ±50%） */
  relThreshold: number;
}

export interface PortfolioData {
  version: 1;
  buckets: Bucket[];
  subCategories: SubCategory[];
  holdings: Holding[];
  /** E 账户基金代码 → 二级分类 id 的永久记忆 */
  codeCategoryMap: Record<string, string>;
  transactions: Transaction[];
  snapshots: MonthlySnapshot[];
  rebalanceConfig: RebalanceConfig;
  lastQuoteSyncAt?: string;
  lastEAccountImportAt?: string;
}
