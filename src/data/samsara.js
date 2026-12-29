import { ZERO, money, moneyNonNegative } from '../game/decimal.js'
import { CONFIG } from './config.js'
import { normalizeWorldFacilities } from './worldFacilities.js'
import { SAMSARA, BOOK_MAX_LEVEL, BOOK_FLOOR_TIERS, HERITAGE_TIERS, RETIRED_PERK_REFUNDS, retiredPerkRefund, contributionBase, effectiveContribution, clampUnit, currentLifeNumber } from './discipleProgression.js'

/** 轮回规则常量移入纯配置层 discipleProgression.js，这里继续对外导出以兼容旧引用。 */
export { SAMSARA }

export const DAO_TREE = [
  {
    id: 'daoTree1', name: '尘根', cost: 3, growth: 1, max: 1, previous: null,
    desc: '道果初种：仙缘余额的产出与仓储加成每重+5%。',
  },
  {
    id: 'daoTree2', name: '灵苗', cost: 5, growth: 1, max: 1, previous: 'daoTree1',
    desc: '灵苗破土：仙缘余额的产出与仓储加成每重+5%。',
  },
  {
    id: 'daoTree3', name: '玄枝', cost: 8, growth: 1, max: 1, previous: 'daoTree2',
    desc: '玄枝分叉：仙缘余额的产出与仓储加成每重+5%，并额外开放重建方案保存槽。',
  },
  {
    id: 'daoTree4', name: '青叶', cost: 12, growth: 1, max: 1, previous: 'daoTree3',
    desc: '青叶成荫：仙缘余额的产出与仓储加成每重+5%。',
  },
  {
    id: 'daoTree5', name: '琼花', cost: 18, growth: 1, max: 1, previous: 'daoTree4',
    desc: '琼花绽放：仙缘余额的产出与仓储加成每重+5%。',
  },
  {
    id: 'daoTree6', name: '瑶实', cost: 27, growth: 1, max: 1, previous: 'daoTree5',
    desc: '瑶实初结：仙缘余额的产出与仓储加成每重+5%，并额外开放重建分项开关。',
  },
  {
    id: 'daoTree7', name: '神髓', cost: 40, growth: 1, max: 1, previous: 'daoTree6',
    desc: '神髓凝练：仙缘余额的产出与仓储加成每重+5%。',
  },
  {
    id: 'daoTree8', name: '魂灯', cost: 60, growth: 1, max: 1, previous: 'daoTree7',
    desc: '魂灯长明：仙缘余额的产出与仓储加成每重+5%。',
  },
  {
    id: 'daoTree9', name: '源池', cost: 90, growth: 1, max: 1, previous: 'daoTree8',
    desc: '源池充盈：仙缘余额的产出与仓储加成每重+5%。',
  },
  {
    id: 'daoTree10', name: '证道', cost: 135, growth: 1, max: 1, previous: 'daoTree9',
    desc: '证道之果：仙缘余额的产出与仓储加成每重+5%，并解锁「十世长青」纪念。',
  },
]

export function daoTreeDepth(state) {
  let depth = 0
  for (const node of DAO_TREE) {
    if (daoLevel(state, node.id) > 0) depth += 1
    else break
  }
  return depth
}

/** 道果区商品分组（C.2 的十篇典籍由独立规则与面板承载，不在本表内）。 */
export const DAO_GROUPS = [
  { id: 'root', name: '修行根基' },
  { id: 'alchemy', name: '丹道育养' },
  { id: 'recruit', name: '招贤育才' },
  { id: 'books', name: '传承典籍' },
  { id: 'other', name: '其他传承' },
]
export const DAO_PERKS = [
  { id: 'energyRetention', group: 'root', name: '藏灵', max: 10, cost: 2, growth: 1.7, desc: '每级相对减少灵能自然逸散15%，不减少设施耗能。' },
  { id: 'cultivation', group: 'root', name: '修行沃土', max: 20, cost: 1, growth: 1.35, desc: '自然修炼速度每级增加基础速度的20%，20级达到基础速度的5倍。' },
  { id: 'breakthrough', group: 'root', name: '明心破障', max: 10, cost: 2, growth: 1.6, desc: '普通突破成功率 p 调整为 1−(1−p)×(1−0.03L)：每级相对减少失败率3%，10级30%；不降低猎场和驻守死亡率。' },
  { id: 'loyalty', group: 'root', name: '同道相契', max: 10, cost: 1, growth: 1.5, desc: '同心自然成长与主动培养均 ×(1+0.20L)，10级 ×3。' },
  { id: 'accumulation', group: 'root', name: '厚积薄发', max: 5, cost: 2, growth: 1.6, desc: '个人突破失败损失降为(20−2L)%本境需求；5级损失10%。不改变逐出赔付。' },
  { id: 'persistence', group: 'root', name: '百折不挠', max: 3, cost: 5, growth: 2, desc: '弟子连续突破保底次数 N=10−L；3级第7次尝试必成。只影响弟子。' },
  { id: 'marrowRefine', group: 'root', name: '洗髓易筋', max: 5, cost: 4, growth: 1.8, desc: '洗髓每级减少5%清灵髓消耗，小数照付；5级减25%。' },
  { id: 'peacefulRecovery', group: 'root', name: '静养复元', max: 5, cost: 1, growth: 1.6, desc: '新发生猎杀伤病时长每级减少5%；不改变现有倒计时。' },
  { id: 'personalAidThrift', group: 'root', name: '护道节用', max: 5, cost: 1, growth: 1.6, desc: '个人护道材料每级减少5%，5级减少25%；不提高护道效果，不含终极准备。' },
  { id: 'measuredNurture', group: 'alchemy', name: '育养有度', max: 5, cost: 1.5, growth: 1.6, desc: '弟子持续灵气口粮每级减少4%，5级最多20%；不改变逐出赔付。' },
  { id: 'pillAssimilation', group: 'alchemy', name: '丹华入脉', max: 5, cost: 2, growth: 1.8, desc: '丹药、凝元丹、九转丹、兽元丹与灵髓丹可补修为统一每级+10%，5级 ×1.5。' },
  { id: 'pillRetention', group: 'alchemy', name: '药力留存', max: 5, cost: 2, growth: 1.8, desc: '保留末份溢出药力的10%×L，5级保留50%；每人本境只留一笔，不累加，突破后只向下一境转入一次。' },
  { id: 'gradualPills', group: 'alchemy', name: '循序渐进', max: 1, cost: 3, growth: 1, desc: '开放自动选丹，手动批量也可选；在允许清单与库存内按确定性规则补入。' },
  { id: 'pillHall', group: 'alchemy', name: '丹堂授药', max: 1, cost: 5, growth: 1, desc: '开放自动服丹与相应培养预算；需另行开启自动服丹，不会自动开启。' },
  { id: 'recruitment', group: 'recruit', name: '高士来归', max: 4, cost: 3, growth: 2, desc: '每级提高稀有来客境界上限一境，最高低宗门一境；最高档概率不超过0.8%。' },
  { id: 'invitationReserve', group: 'recruit', name: '礼聘余裕', max: 2, cost: 2, growth: 2, desc: '礼聘机会容量每级+1；不补次数，不加快恢复。' },
  { id: 'insightRecruit', group: 'recruit', name: '慧眼识才', max: 5, cost: 2, growth: 1.6, desc: '入宗天赋地、天权重各乘1+0.1L后归一，不增条数；5级×1.5。不改变旧档已有弟子。' },
  { id: 'rootGrace', group: 'recruit', name: '灵根蕴秀', max: 5, cost: 3, growth: 1.8, desc: '入宗天灵根、异灵根、双灵根权重各乘1+0.1L后归一；5级×1.5。只作用于新入宗。' },
  { id: 'hunt4', group: 'other', name: '灵兽苑图', max: 1, cost: 2, growth: 1, desc: '永久取得灵兽苑出征资格，本世仍需达到境界。' },
  { id: 'hunt5', group: 'other', name: '玄灵谷图', max: 1, cost: 4, growth: 1, desc: '永久取得玄灵谷出征资格，本世仍需达到境界。' },
  { id: 'hunt6', group: 'other', name: '荒古境图', max: 1, cost: 8, growth: 1, desc: '永久取得荒古境出征资格，本世仍需达到境界。' },
  ...DAO_TREE.map(node => ({ ...node, group: 'other' })),
]
export const DAO_PERK_MAP = Object.fromEntries(DAO_PERKS.map(p => [p.id, p]))
export const WORLD_DEFS = [
  { id: 'spirit', name: '聚灵小界', realm: 8, safe: 6, out: 'immortalForce', rate: 0.003, energy: 0.02,
    cost: { heavenBrick: 20, arrayBase: 20 }, maintenance: 0.00001 },
  { id: 'marrow', name: '洗髓小界', realm: 9, safe: 8, out: 'clearMarrow', rate: 0.0006, energy: 0.04,
    cost: { heavenBrick: 50, worldBeam: 10 }, maintenance: 0.00002 },
  { id: 'guard', name: '护道小界', realm: 9, safe: 9, out: 'worldSand', rate: 0.001, energy: 0.06,
    cost: { heavenBrick: 80, worldBeam: 20, worldCore: 5 }, maintenance: 0.00003 },
]
export const WORLD_MAP = Object.fromEntries(WORLD_DEFS.map(w => [w.id, w]))
export const FINAL_PREPARATION_COST = { clearMarrow: 30, spiritTreasure: 2, nineTurnPill: 5 }
export function loyaltyCost(member) { return { pill: 2 * (1 + member.realm), faith: 50 * (1 + member.realm) } }
export function worldNeedsMet(state, id) {
  const world = WORLD_MAP[id]
  return !!world && state.realm >= world.realm && state.buildings.heavenWorkshop?.count > 0 &&
    (id === 'spirit' || state.worlds.spirit.level > 0) && (id !== 'guard' || state.worlds.marrow.level > 0)
}

const count = (n, max = Number.MAX_SAFE_INTEGER) => Number.isFinite(n) ? Math.max(0, Math.min(max, Math.floor(n))) : 0
const finite = n => Number.isFinite(n) ? Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, n)) : 0

export function createSamsara() {
  return { version: 1, levels: {}, spent: ZERO, shopOpen: false, automation: false,
    blueprints: {}, records: [], nextRecordId: 1, completions: 0, lastVictory: null, worldSeed: 1,
    // C.2 永久典籍等级（目标境界 1..10 → 0..3）。
    books: {},
    // B/C 独立于位阶名额的永久传承史：首个真实突破者、单世最高、最高培养境界。
    heritage: { first: {}, maxSingleLife: {}, highestRealm: 0 },
    // D.1 旧道果退款已执行标记（本次为旧档补写一次，新档默认已完成）。
    perkMigration: 1 }
}
export function createWorlds() {
  return Object.fromEntries(WORLD_DEFS.map(w => [w.id, { level: 0, capacity: 0, pupils: [], memberId: null, returnJob: null, exposure: 0, riskBudget: 1, facilities: normalizeWorldFacilities(null, w.id) }]))
}
export function createChallenge() { return { active: false, target: 0, protection: 0, completed: false } }
export function daoLevel(state, id) { return count(state.samsara?.levels?.[id], DAO_PERK_MAP[id]?.max || 0) }
export function energyDecayAtLevel(level) {
  return Math.max(SAMSARA.qiDecayFloor, CONFIG.QI_ENERGY_DECAY * Math.pow(0.85, level))
}
export function energyDecay(state) { return energyDecayAtLevel(daoLevel(state, 'energyRetention')) }
export function invitationCapacity(state) { return SAMSARA.invitationMax + daoLevel(state, 'invitationReserve') }
export function huntInjurySeconds(state) { return SAMSARA.injurySeconds * (1 - 0.05 * daoLevel(state, 'peacefulRecovery')) }
/** D.1 修行沃土：每级增加 0.20 倍基础速度。 */
export function discipleSpeed(state) { return 1 + 0.20 * daoLevel(state, 'cultivation') }
/** D.1 同道相契：同心自然成长与主动培养共用 ×(1+0.20L)。 */
export function loyaltyGrowthSpeed(state) { return 1 + 0.20 * daoLevel(state, 'loyalty') }
export function loyaltyEfficiency(member) { return SAMSARA.loyaltyFloor + (1 - SAMSARA.loyaltyFloor) * (member.loyalty ?? 1) }
export function daoReward(state) {
  const sum = state.disciples.members.reduce((n, m) => n.plus(money(effectiveContribution(m))), ZERO)
  return money(1).plus(sum.sqrt().times(SAMSARA.daoCoefficient))
}
export function daoContributions(state) {
  const rows = state.disciples.members.map(m => {
    const base = contributionBase(m), effective = effectiveContribution(m)
    return { id: m.id, name: m.name, realm: m.realm, entryRealm: m.entryRealm ?? m.realm,
      lifetime: m.lifetimeCultivation || 0, loyalty: m.loyalty ?? 1, base, effective, weighted: money(effective) }
  })
  const total = rows.reduce((n, r) => n.plus(r.weighted), ZERO)
  const bonus = daoReward(state).minus(1)
  return rows.map(r => ({ ...r, share: total.gt(0) ? bonus.times(r.weighted).div(total) : ZERO }))
}
export function normalizeSamsara(raw, state) {
  const result = createSamsara()
  let refund = ZERO
  const legacyPerks = raw && typeof raw === 'object' && !Array.isArray(raw) && raw.perkMigration !== 1
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    if (legacyPerks) for (const table of RETIRED_PERK_REFUNDS) refund = refund.plus(retiredPerkRefund(table.id, raw.levels?.[table.id]))
    for (const p of DAO_PERKS) result.levels[p.id] = count(raw.levels?.[p.id], p.max)
    // D.1 五项改价/删除权益只退一次旧投入：清掉合法等级供玩家重选；efficientMentoring 已不在现表。
    if (legacyPerks) for (const table of RETIRED_PERK_REFUNDS) if (Object.hasOwn(result.levels, table.id)) result.levels[table.id] = 0
    for (const node of DAO_TREE) {
      if (node.previous && !result.levels[node.previous]) result.levels[node.id] = 0
    }
    result.spent = moneyNonNegative(raw.spent)
    result.shopOpen = raw.shopOpen === true
    result.automation = raw.automation === true
    result.blueprints = Object.fromEntries(WORLD_DEFS.filter(w => raw.blueprints?.[w.id] === true).map(w => [w.id, true]))
    const ids = new Set()
    result.records = (Array.isArray(raw.records) ? raw.records : []).filter(r => r && Number.isSafeInteger(r.id) && r.id > 0 && !ids.has(r.id) && ids.add(r.id))
      .map(r => ({ id: r.id, name: String(r.name || '无名弟子').slice(0, 40), life: count(r.life), realm: count(r.realm, 10),
        root: String(r.root || 'triple'), contribution: finite(r.contribution), loyalty: Math.min(1, finite(r.loyalty)),
        outcome: String(r.outcome || '随世而去').slice(0, 40), collectiveAscended: r.collectiveAscended === true }))
    result.nextRecordId = result.records.reduce((next, r) => Math.max(next, r.id + 1), Math.max(1, count(raw.nextRecordId)))
    result.completions = count(raw.completions)
    result.worldSeed = count(raw.worldSeed ?? 1, 4294967295)
    result.lastVictory = raw.lastVictory && typeof raw.lastVictory === 'object'
      ? { target: count(raw.lastVictory.target), life: count(raw.lastVictory.life) } : null
    for (let realm = 1; realm <= 10; realm++) {
      const level = raw.books?.[realm]
      if (level != null) { const n = count(level, BOOK_MAX_LEVEL); if (n) result.books[realm] = n }
      const first = raw.heritage?.first?.[realm]
      if (first && typeof first === 'object') result.heritage.first[realm] = {
        name: String(first.name || '无名弟子').slice(0, 40),
        memberId: Number.isSafeInteger(first.memberId) && first.memberId > 0 ? first.memberId : 0,
        life: Math.max(1, count(first.life)),
      }
      if (Number.isFinite(raw.heritage?.maxSingleLife?.[realm])) result.heritage.maxSingleLife[realm] = count(raw.heritage.maxSingleLife[realm])
    }
    result.heritage.highestRealm = count(raw.heritage?.highestRealm, 10)
  }
  result.automation ||= moneyNonNegative(state.dao).gte(1) || (state.stats?.ascensions || 0) > 0
  // D.1 旧档一次性重置五个改价/删除项：退款与 spent 减退款同轮完成，标记随归一结果写出。
  // validateState 之后会按 result.dao 重建 resources.dao 镜像，这里先改顶层与镜像即可。
  if (legacyPerks) {
    result.spent = moneyNonNegative(result.spent).minus(refund).gt(0) ? moneyNonNegative(result.spent).minus(refund) : ZERO
    if (refund.gt(0)) {
      state.dao = money(state.dao ?? ZERO).plus(refund)
      if (state.resources) state.resources.dao = state.dao
    }
  }
  return result
}
export function normalizeWorlds(raw, members) {
  const result = createWorlds(), used = new Set()
  for (const w of WORLD_DEFS) {
    const r = raw?.[w.id]
    if (!r || typeof r !== 'object') continue
    const memberId = members.some(m => m.id === r.memberId) && !used.has(r.memberId) ? r.memberId : null
    result[w.id] = { pupils: Array.isArray(r.pupils) ? r.pupils : [], level: count(r.level, 1000), capacity: count(r.capacity, 1000), memberId, facilities: normalizeWorldFacilities(r.facilities, w.id),
      returnJob: typeof r.returnJob === 'string' ? r.returnJob : null, exposure: finite(r.exposure), riskBudget: Number.isFinite(r.riskBudget) ? Math.max(0, r.riskBudget) : 1 }
    if (memberId) used.add(memberId)
  }
  return result
}
export function normalizeChallenge(raw) {
  const result = createChallenge()
  if (!raw || typeof raw !== 'object') return result
  result.active = raw.active === true
  result.target = count(raw.target, 100000)
  if (result.active) result.target = Math.max(SAMSARA.minimumParty, result.target)
  result.protection = count(raw.protection, 10)
  result.completed = raw.completed === true
  return result
}

/** 离册才定格；在宗记录直接从成员表读取，避免每秒复制名录。 */
export function rememberDisciple(state, member, outcome) {
  const history = state.samsara
  if (!history || !member) return
  history.records.push({ id: history.nextRecordId++, name: member.name, life: (state.stats.reincarnations || 0) + (state.stats.ascensions || 0) + (state.stats.breakthroughDeaths || 0) + 1,
    realm: member.realm, root: member.spiritualRoot, contribution: effectiveContribution(member), loyalty: member.loyalty ?? 1, collectiveAscended: member.collectiveAscended === true, outcome })
}
