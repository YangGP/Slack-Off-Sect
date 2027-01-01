/**
 * 弟子成长与本世传承的无副作用配置（供 data/disciples、data/samsara 共用，避免互相导入）。
 * 下列数值为首轮试调值，未经整局校准；对照测量见 docs/DISCIPLE-PROGRESSION.md。
 */
import { ZERO, money } from '../game/decimal.js'

/** 轮回规则常量；原在 data/samsara.js，现移到纯配置层供成长模块复用。 */
export const SAMSARA = {
  version: 1, daoCoefficient: 0.20, loyaltyFloor: 0.5, loyaltyDays: 30,
  invitationSeconds: 21600, invitationMax: 3, minimumParty: 10,
  failedDaoRatio: 0.25, injurySeconds: 180, qiDecayFloor: 0.0005,
}

/** A.1 目标境界索引 → 本段贡献 W；W[0]=0。 */
export const CONTRIBUTION_W = [0, 1, 2, 4, 8, 15, 30, 60, 120, 240, 520]
/** A.1 从凡体累计 S；S[0]=0。 */
export const CONTRIBUTION_S = [0, 1, 3, 7, 15, 30, 60, 120, 240, 480, 1000]
/** 旧版弟子修炼基准时长（小时，按境界索引），用于旧档入宗境界一次性估算。 */
export const LEGACY_GROWTH_HOURS = [1, 3, 8, 16, 24, 36, 48, 72, 96, 120]
/** A.2 / D.2 连续失败保底：默认第 N 次必成，百折不挠每级 N−1，最低 7。 */
export const PITY_BASE = 10
export const PITY_MIN = 7
/** 每层连续失败额外成功率（百分点换算成小数）。 */
export const FAILURE_BONUS_PER_TRY = 0.02

/** B 本世传承档位：按目标境界成功人数分段，取最高已达档，不逐档相加。 */
export const HERITAGE_TIERS = [
  { count: 0, speed: 0, breakthrough: 0 },
  { count: 1, speed: 0.2, breakthrough: 0.02 },
  { count: 5, speed: 0.4, breakthrough: 0.04 },
  { count: 20, speed: 0.6, breakthrough: 0.06 },
  { count: 50, speed: 0.8, breakthrough: 0.08 },
  { count: 100, speed: 1, breakthrough: 0.1 },
]
export const HERITAGE_TIER_COUNTS = HERITAGE_TIERS.map(tier => tier.count)

export function heritageTierIndex(people) {
  const n = Number.isFinite(people) ? Math.max(0, Math.floor(people)) : 0
  let tier = 0
  for (let i = 1; i < HERITAGE_TIERS.length; i++) if (n >= HERITAGE_TIERS[i].count) tier = i
  return tier
}

/** C.2 十篇永久典籍：按目标境界 1..10 的首价；二级 ×2、三级 ×4。 */
export const BOOK_PRICES = [0, 1, 2, 3, 5, 8, 12, 18, 25, 40, 60]
export const BOOK_NAMES = ['', '引气篇', '炼气篇', '筑基篇', '金丹篇', '元婴篇', '化神篇', '炼虚篇', '合体篇', '大乘篇', '渡劫篇']
export const BOOK_MAX_LEVEL = 3
/** 一级、二级、三级分别相当于 1/5/20 人档（HERITAGE_TIERS 下标 1/2/3）。 */
export const BOOK_FLOOR_TIERS = [0, 1, 2, 3]
export const BOOK_LEVEL_PRICE = [1, 2, 4]

export function bookLevelCost(realm, level) {
  if (!Number.isInteger(realm) || realm < 1 || realm > 10) return ZERO
  if (!Number.isInteger(level) || level < 1 || level > BOOK_MAX_LEVEL) return ZERO
  return money(BOOK_PRICES[realm]).times(BOOK_LEVEL_PRICE[level - 1])
}

/** E.1 洗髓：五→四→三→双→异→天，每步原价（清灵髓），折扣见 D.2 洗髓易筋。 */
export const MARROW_PATH = ['five', 'quad', 'triple', 'dual', 'variant', 'heaven']
export const MARROW_STEP_COST = { five: 2, quad: 5, triple: 15, dual: 50, variant: 150 }

export function nextMarrowRoot(root) {
  const index = MARROW_PATH.indexOf(root)
  return index >= 0 && index < MARROW_PATH.length - 1 ? MARROW_PATH[index + 1] : null
}
export function marrowPathTo(fromRoot, targetRoot) {
  const from = MARROW_PATH.indexOf(fromRoot), to = MARROW_PATH.indexOf(targetRoot)
  if (from < 0 || to < 0 || to <= from) return []
  return MARROW_PATH.slice(from + 1, to + 1)
}
export function marrowStepCost(state, fromRoot, discountFor) {
  const raw = MARROW_STEP_COST[fromRoot]
  if (!raw) return ZERO
  return money(raw).times(1 - Math.min(0.9, 0.05 * (discountFor || 0)))
}

export function clampUnit(value) {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0
}

/** A.1 基础贡献（不乘同心度）：S[r]−S[e] + (r<10 时 W[r+1]×p)。 */
export function contributionBase(member) {
  const r = Math.max(0, Math.min(10, Math.floor(member?.realm ?? 0)))
  const e = Math.max(0, Math.min(r, Math.floor(member?.entryRealm ?? 0)))
  const p = Math.min(1, Math.max(0, Number.isFinite(member?.peakProgress) ? member.peakProgress : 0))
  return CONTRIBUTION_S[r] - CONTRIBUTION_S[e] + (r < 10 ? CONTRIBUTION_W[r + 1] * p : 0)
}

/** A.1 当前在册弟子的个人有效贡献 = 基础贡献 × 当前同心度。 */
export function effectiveContribution(member) {
  return contributionBase(member) * clampUnit(member?.loyalty ?? 1)
}

/** B/C 当前目标境界的有效传承：本世实际档与永久典籍下限取高。 */
export function effectiveHeritage(state, targetRealm) {
  const r = Math.max(1, Math.min(10, Math.floor(targetRealm || 1)))
  const actualCount = Math.max(0, Math.floor(Number(state?.disciples?.heritage?.counts?.[r]) || 0))
  const actualTier = heritageTierIndex(actualCount)
  const bookLevel = Math.max(0, Math.min(BOOK_MAX_LEVEL, Math.floor(Number(state?.samsara?.books?.[r]) || 0)))
  const bookTier = BOOK_FLOOR_TIERS[bookLevel] ?? 0
  const tier = Math.max(actualTier, bookTier)
  return {
    target: r, actualCount, actualTier, bookLevel, bookTier, tier,
    members: HERITAGE_TIERS[tier].count, speed: HERITAGE_TIERS[tier].speed,
    breakthrough: HERITAGE_TIERS[tier].breakthrough,
    nextTier: tier < HERITAGE_TIERS.length - 1 ? tier + 1 : null,
  }
}

/** 名录等沿用的“世数”：沿用 rememberDisciple 的统计口径。 */
export function currentLifeNumber(state) {
  const stats = state?.stats || {}
  return (stats.reincarnations || 0) + (stats.ascensions || 0) + (stats.breakthroughDeaths || 0) + 1
}

/** 商品定义（id/name/cost/growth/max）由 data/samsara 提供；这里只放效果数学。 */
export function accumulationLoss(level) {
  return Math.max(0, 0.20 - 0.02 * Math.max(0, level || 0))
}
export function persistencePity(level) {
  return Math.max(PITY_MIN, PITY_BASE - Math.max(0, level || 0))
}
export function breakthroughFailureMultiplier(level) {
  return Math.max(0.05, 1 - 0.03 * Math.max(0, level || 0))
}

/**
 * D.1 退款冻结旧价目：即使今后再改现价/折扣，也按这里的历史数值退还已支付道果。
 * 只对带此标记的旧等级生效；未知/非法等级夹到旧上限，不借此多退。
 */
export const RETIRED_PERK_REFUNDS = [
  { id: 'cultivation', cost: 1, growth: 1.35, max: 20 },
  { id: 'breakthrough', cost: 2, growth: 1.6, max: 10 },
  { id: 'loyalty', cost: 1, growth: 1.5, max: 10 },
  { id: 'efficientMentoring', cost: 1, growth: 1.6, max: 5 },
  { id: 'pillAssimilation', cost: 2, growth: 1.8, max: 5 },
]

export function retiredPerkRefund(id, level) {
  const table = RETIRED_PERK_REFUNDS.find(p => p.id === id)
  if (!table) return ZERO
  const n = Number.isFinite(level) ? Math.max(0, Math.min(table.max, Math.floor(level))) : 0
  let total = ZERO
  const growth = money(table.growth)
  for (let i = 0; i < n; i++) total = total.plus(money(table.cost).times(growth.pow(i)))
  return total
}
