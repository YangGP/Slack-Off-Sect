/**
 * 仙缘修持：跨轮回保留的永久特权商店，仙缘计价。
 *
 * 纯数据层：只放常量、元数据与归一化，不引入引擎、Vue 或网络依赖；
 * 报价与结算在 `src/game/systems/karmaShop.js`，效果由 economy / progression / state 读取。
 *
 * 关键口径：**已修持花掉的仙缘不再计入产出乘区**（karmaMultipliers 只吃余额），
 * 「囤加成 vs 买特权」是本系统的核心决策。
 *
 * 定价采用首价×增长率^已购等级，保留小数。
 * 买满所需轮数取决于经营策略，尚未完成长期校准。
 */

import { ZERO, moneyNonNegative } from '../game/decimal.js'

export const KARMA_PROGRESSION_VERSION = 1
export const REBUILD_PERK_ID = 'rebuildPact'

/**
 * 永久修持条目。effect 为每级数值，规则层按等级线性求和：
 *   buildingDiscount 建筑固定造价折扣（与知识持有折扣分别乘算；涨价率另计）
 *   researchInsightDiscount 普通研究直接灵机费用折扣
 *   offlineHours     离线收益上限（小时，与龟息功/定息法同层相加）
 *   storageRatio     有限容量加成（乘在仙缘仓储乘区之上）
 *   startKit         转世开局携带物资 { qi, insight, wood, stone }（每级固定数额）
 *   insightBonus     转世/飞升仙缘结算的独立加成（乘算）
 *   ascendBonus      转世/飞升仙缘加成（与因果池/因果通感同层相加）
 *   deathKeepBonus   身死保留仙缘比例加成（在 0.5 基础上加百分点）
 */
export const KARMA_PERKS = [
  {
    id: REBUILD_PERK_ID, name: '重建法契', glyph: '契', baseCost: 5, growth: 1, max: 1,
    effect: {},
    desc: '永久解锁重建方案。每次开启新一世后，可在仙途商店手动启用。',
    needs: {},
  },
  {
    id: 'foundationEcho', name: '道基共鸣', glyph: '基', baseCost: 8, growth: 1.5, max: 5,
    effect: { buildingDiscount: 0.03 },
    desc: '每级建筑造价 −3%，同层乘算（满级 −15%）。宗门营造与扩建永久减负。',
    needs: {},
  },
  {
    id: 'pastLifeWisdom', name: '宿慧', glyph: '慧', baseCost: 8, growth: 1.5, max: 5,
    effect: { researchInsightDiscount: 0.02 },
    desc: '修真与普通技艺的直接灵机费用每级减少2%，最多10%；不含法宝、香火、配方或破境。',
    needs: {},
  },
  {
    id: 'dreamBreath', name: '梦息', glyph: '息', baseCost: 8, growth: 1.5, max: 5,
    effect: { offlineHours: 2 },
    desc: '每级离线收益上限 +2 小时（满级 +10 小时），与龟息功、定息法同层相加。',
    needs: {},
  },
  {
    id: 'karmaField', name: '因果田', glyph: '田', baseCost: 8, growth: 1.5, max: 4,
    effect: { storageRatio: 0.05 },
    desc: '每级适用资源有限容量 +5%（满级 +20%），乘在仙缘仓储乘区之上。',
    needs: { rebirths: 1 },
  },
  {
    id: 'heirloomRelics', name: '随身遗物', glyph: '遗', baseCost: 8, growth: 1.5, max: 4,
    effect: { startKit: { qi: 40, insight: 15 } },
    desc: '每级转世/飞升/身死后开局携带灵气 40、灵机 15（满级 160/60），让重修第一步不必从零点击。',
    needs: { rebirths: 1 },
  },
  {
    id: 'insightLedger', name: '前世账簿', glyph: '账', baseCost: 12, growth: 1.5, max: 4,
    effect: { insightBonus: 0.08 },
    desc: '每级转世/飞升仙缘结算所得 +8%（满级 +32%），作为独立乘区计算。',
    needs: { rebirths: 1 },
  },
  {
    id: 'samsaraPact', name: '轮回契', glyph: '契', baseCost: 18, growth: 1.5, max: 4,
    effect: { ascendBonus: 0.10 },
    desc: '每级转世/飞升所得仙缘 +10%（满级 +40%），与因果池、因果通感同层相加。',
    needs: { rebirths: 2 },
  },
  {
    id: 'deathCharm', name: '安魂符', glyph: '魂', baseCost: 12, growth: 1.5, max: 3,
    effect: { deathKeepBonus: 0.04 },
    desc: '每级使冲关身死时本次仙缘的保留比例提高 4 个百分点，从 50% 至最高 62%。已有仙缘不受影响。',
    needs: {},
  },
  {"id":"constructionLineage","name":"营造法统","glyph":"营","baseCost":120,"growth":2,"max":5,"effect":{"buildingPriceReduction":0.002},"needs":{"ascensions":1},"desc":"地面建筑涨价率每级降低0.002，最低1.05；含灵能阶段，不含小界。"},
  {"id":"artisanLegacy","name":"百工传承","glyph":"百","baseCost":40,"growth":1.8,"max":5,"effect":{"stationFuelDiscount":0.02},"needs":{"bestRealm":4},"desc":"六类工位的自动加工动力费用每级降低2%。"},
  {"id":"powerCalibration","name":"灵枢调校","glyph":"灵","baseCost":60,"growth":1.8,"max":5,"effect":{"productionEnergyDiscount":0.02},"needs":{"bestRealm":7},"desc":"五类高阶生产设施灵能维护每级减少2%，最多10%。"},
  {"id":"worldMaterialThrift","name":"仙材节用","glyph":"仙","baseCost":80,"growth":1.8,"max":5,"effect":{"worldBuildingDiscount":0.02},"needs":{"worldBlueprint":true},"desc":"小界采集、承载及专属设施建设材料每级减少2%，不含维护和配方。"},
  {"id":"refinementInsight","name":"祭器心得","glyph":"祭","baseCost":30,"growth":1.8,"max":5,"effect":{"refineInsightDiscount":0.03},"needs":{"bestRealm":4},"desc":"法宝祭炼灵机费用每级减少3%，不减炼成或其他材料。"},
  {"id":"archiveWorkflow","name":"典藏工序","glyph":"典","baseCost":30,"growth":1.8,"max":5,"effect":{"knowledgeCraftSpeed":0.1},"needs":{"bestRealm":5},"desc":"道札、道论、阵图自动加工效率每级+10%，不改变每份用料与产出。"},
  {
    id: 'omenBell', name: '灵讯钟', glyph: '钟', baseCost: 60, growth: 1, max: 1,
    effect: { randomEventIntervalMul: 0.75 }, needs: { rebirths: 1 },
    desc: '后续在线随机事件间隔×0.75；事件池含负面事件，可随时关闭此效果。',
  },
  {
    id: 'openGates', name: '仙门声望', glyph: '门', baseCost: 80, growth: 1, max: 1,
    effect: { arrivalBonus: 0.25 }, needs: { rebirths: 1 },
    desc: '自动来人间隔缩短25%，各来源合计最多缩短80%。',
  },
  {
    id: 'travelPack', name: '行囊扩充', glyph: '囊', baseCost: 40, growth: 1, max: 1,
    effect: { startKit: { wood: 60, stone: 40 } }, needs: { rebirths: 1 },
    desc: '下世开局携带灵木60、灵石40。',
  },
  {
    id: 'rosterUnsealed', name: '名录初开', glyph: '录', baseCost: 10, growth: 1, max: 1,
    effect: {}, needs: { rebirths: 1 },
    desc: '提前查看门人名录（仅查看，不解锁其他权限）。',
  },
  {
    id: 'wardSeal', name: '护山结界', glyph: '界', baseCost: 100, growth: 1, max: 1,
    effect: { disasterGuard: 0.2 }, needs: { bestRealm: 5 },
    desc: '所有灾害减免20%，与其他减免合计最多80%。',
  },
  {
    id: 'rebuildAuto', name: '法契自启', glyph: '契', baseCost: 15, growth: 1, max: 1,
    effect: {}, needs: { perks: ['rebuildPact'] },
    desc: '下世自动启用重建法契，可手动暂停。',
  },
  {
    id: 'rebuildArts', name: '重建·百艺', glyph: '艺', baseCost: 120, growth: 1, max: 1,
    effect: {}, needs: { perks: ['rebuildPact'], bestRealm: 5 },
    desc: '重开时记录法宝祭炼等级。重建时先炼成，再按实际费用逐级祭炼。',
  },
]

export const KARMA_PERK_MAP = Object.fromEntries(KARMA_PERKS.map(entry => [entry.id, entry]))

export function createKarmaProgression() {
  return {
    version: KARMA_PROGRESSION_VERSION,
    levels: Object.fromEntries(KARMA_PERKS.map(entry => [entry.id, 0])),
    totalSpent: ZERO,
  }
}

function clampLevel(value, max) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 0
  return Math.max(0, Math.min(max, Math.floor(n)))
}

/** 读档归一化：等级夹到上限、未知 id 丢弃、累计投入按金额清洗。 */
export function normalizeKarmaProgression(raw) {
  const base = createKarmaProgression()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base
  const levels = raw.levels && typeof raw.levels === 'object' ? raw.levels : {}
  for (const entry of KARMA_PERKS) base.levels[entry.id] = clampLevel(levels[entry.id], entry.max)
  base.totalSpent = moneyNonNegative(raw.totalSpent)
  return base
}
