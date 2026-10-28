import { withResourceAction, setResourceValue } from '../../game/resourceObservation'
import { DIPLOMACY, DIPLOMACY_SECT_MAP, RELATION_TIERS, RELATION_MAX_POINTS } from './data.js'
import { RESOURCE_MAP } from '@/data/resources'
import { isModuleEnabled } from '@/data/modules'
import { recountDisciples } from '@/data/disciples'
import { addResource, canAfford, payCost, pushLog, activeOf } from '@/game/systems/core'
import { eventResourceRate } from '@/game/systems/events'
import { MONEY_INFINITY, ZERO, money, moneyAvailable, moneyGt, moneyMax, moneyMin, moneySubtract } from '@/game/decimal'
import { atLeast } from '@/game/numbers'

/**
 * 宗门外交系统（五家宗门、关系收益 + 机缘骰）。
 *
 * 交易 = 玩家主动发起（在线），按固定汇率付出富余资源、另付信符（与猎杀共用同一池子）换回稀缺资源。
 * 机缘骰用独立随机序列（同猎杀），掉落按产能定价、有保底与仓储份额上限。
 * 规则见 docs/ROADMAP.md D6。
 */

export const DIPLOMACY_SCHEMA_VERSION = 1

/** 每回互市的信符单价（金额域）：静态表里的字面值是 Number，进入金额运算前构造为 Decimal。 */
const WARRANT_COST = money(DIPLOMACY.WARRANT_COST)

/** 派生仓容上限（金额）：无上限用金额哨兵，Number 的 Infinity 不跨域套用。 */
function capacityOf(derived, res) {
  return money(derived?.max?.[res] ?? MONEY_INFINITY)
}

/** 初始外交状态（进存档） */
export function createDiplomacyState() {
  return {
    schemaVersion: DIPLOMACY_SCHEMA_VERSION,
    randomSeed: 1,
    statistics: { trades: 0, fortunes: 0 },
    relations: {},
    fortuneRemainders: {},
    settings: { auto: false, sectId: 'starCliff', elapsed: 0, warrantReserve: 100, batch: 1 },
  }
}

/** 存档归一：只保留合法统计、随机序列与关系积分。 */
export function normalizeDiplomacyState(raw, fresh = createDiplomacyState()) {
  const out = { ...fresh, ...(raw && typeof raw === 'object' ? raw : {}) }
  out.schemaVersion = DIPLOMACY_SCHEMA_VERSION
  out.randomSeed = Number.isSafeInteger(out.randomSeed) && out.randomSeed >= 0 ? out.randomSeed >>> 0 : 1
  out.statistics = {
    trades: Number.isFinite(out.statistics?.trades) && out.statistics.trades >= 0 ? Math.floor(out.statistics.trades) : 0,
    fortunes: Number.isFinite(out.statistics?.fortunes) && out.statistics.fortunes >= 0 ? Math.floor(out.statistics.fortunes) : 0,
  }
  // 关系积分：只认已知宗门 id，非负整数，超出上限截断；缺失回空对象。
  out.relations = {}
  out.fortuneRemainders = {}
  for (const [sectId, points] of Object.entries(raw?.relations || {})) {
    if (!Object.hasOwn(DIPLOMACY_SECT_MAP, sectId)) continue
    const value = Number.isFinite(points) ? Math.max(0, Math.min(RELATION_MAX_POINTS, Math.floor(points))) : 0
    out.relations[sectId] = value
  }
  for (const [sectId, value] of Object.entries(raw?.fortuneRemainders || {})) {
    if (Object.hasOwn(DIPLOMACY_SECT_MAP, sectId) && Number.isFinite(value) && value >= 0 && value < 1) {
      out.fortuneRemainders[sectId] = value
    }
  }
  const settings = out.settings || fresh.settings
  out.settings = { auto: settings.auto === true, sectId: Object.hasOwn(DIPLOMACY_SECT_MAP, settings.sectId) ? settings.sectId : 'starCliff',
    elapsed: Number.isFinite(settings.elapsed) ? Math.max(0, Math.min(60, settings.elapsed)) : 0,
    warrantReserve: Number.isFinite(settings.warrantReserve) ? Math.max(0, Math.min(100000, settings.warrantReserve)) : 100,
    batch: [1, 10, 100].includes(settings.batch) ? settings.batch : 1 }
  return out
}

/**
 * 宗门关系（2026-10-28）：长期互市积累好感，收益按宗独立。
 * 积分：每回成功互市 +1，触发机缘再 +1；随转世/飞升/身死重置（模块切片换新）。
 */
export function relationPoints(state, sectId) {
  const points = state.diplomacy?.relations?.[sectId]
  return Number.isFinite(points) ? Math.max(0, Math.floor(points)) : 0
}

/** 关系等级：0 初识 / 1 相熟 / 2 友好 / 3 深交（含对应收益表）。 */
export function relationTier(state, sectId) {
  const points = relationPoints(state, sectId)
  let tier = RELATION_TIERS[0]
  for (const candidate of RELATION_TIERS) if (points >= candidate.min) tier = candidate
  return tier
}

/** 是否深交（解锁该宗专属机缘第三档）。 */
function isDeepBond(state, sectId) {
  return relationTier(state, sectId).id >= 3
}

/** 互市可用的机缘选项：深交解锁 deepBondOnly 项，其余隐藏。 */
function availableFortuneOptions(state, sect) {
  const deep = isDeepBond(state, sect.id)
  return (sect.fortune || []).filter((option) => !option.deepBondOnly || deep)
}

/** 累加关系积分（不越过 sanitize 上限）。 */
function addRelationPoints(state, sectId, amount) {
  if (!state.diplomacy) return
  state.diplomacy.relations ||= {}
  const current = relationPoints(state, sectId)
  state.diplomacy.relations[sectId] = Math.min(RELATION_MAX_POINTS, current + Math.max(0, Math.floor(amount)))
}

/** 独立线性同余随机（与猎杀/事件/收徒互不干扰），序列存于 state.diplomacy.randomSeed。 */
function diplomacyRandom(diplomacy) {
  diplomacy.randomSeed = (Math.imul(diplomacy.randomSeed >>> 0, 1664525) + 1013904223) >>> 0
  return diplomacy.randomSeed / 4294967296
}

export function isDiplomacyUnlocked(state) {
  if (!isModuleEnabled(state, 'diplomacy')) return false
  if (!state.upgrades?.neighborContacts) return false
  return state.realm >= DIPLOMACY.MIN_REALM
}

/** 机缘概率：基础 8%，每座启用中的山门 +1%，法宝等来源的机缘加成，合计封顶 35%。 */
export function fortuneChance(state, derived) {
  const gates = activeOf(state, 'gate')
  return Math.min(DIPLOMACY.FORTUNE_CAP, DIPLOMACY.FORTUNE_BASE + DIPLOMACY.FORTUNE_PER_GATE * gates + (derived?.fortuneBonus || 0))
}

/** 单宗固定回报与机缘概率：预览、在线、离线共用报价。 */
function tradeGains(state, sect) {
  const factor = money(1).plus(relationTier(state, sect.id).gainBonus)
  return Object.fromEntries(Object.entries(sect.gains).map(([res, amount]) => [res, money(amount).times(factor)]))
}

function sectFortuneChance(state, derived, sectId) {
  return Math.min(DIPLOMACY.FORTUNE_CAP, fortuneChance(state, derived) + relationTier(state, sectId).fortuneBonus)
}

/**
 * 单个机缘选项的掉落（预览与结算共用同一算法）：
 *   - { loot }          固定数量；
 *   - { lootRate, floor } 按产能秒数定价，保底不低于 floor，且单次不超过仓储的份额上限。
 * 保底优先于份额上限：仓储很小时 floor 仍成立，实际入库再由 addResource 按仓容截断。
 * 预览与结算均保留完整小数。
 */
export function fortuneOptionRewards(state, derived, option) {
  const out = {}
  if (option.loot) {
    for (const [res, amount] of Object.entries(option.loot)) {
      if (RESOURCE_MAP[res]) out[res] = (out[res] ?? ZERO).plus(money(amount))
    }
    return out
  }
  for (const [res, seconds] of Object.entries(option.lootRate || {})) {
    if (!RESOURCE_MAP[res]) continue
    // rate 是每秒产量（金额），seconds 是定价秒数（Number）：乘法在 Decimal 域完成。
    const rate = money(eventResourceRate(state, derived, res))
    const floor = money(option.floor?.[res] ?? ZERO)
    // 份额上限按「有仓容才算份额」：缺失仓容按 0 处理（沿用旧口径），无上限哨兵则是真无上限。
    const share = moneyMax(ZERO, derived?.max?.[res] ?? ZERO).times(DIPLOMACY.FORTUNE_STORAGE_SHARE)
    const bounded = moneyMax(floor, moneyMin(rate.times(seconds), moneyMax(floor, share)))
    out[res] = bounded
  }
  return out
}

/**
 * 机缘掉落估价（预览用）：把各选项的掉落按资源聚合，取每项最大值。
 * 只读，不消耗随机数。
 */
export function fortuneRewards(state, derived, sect) {
  const out = {}
  for (const option of availableFortuneOptions(state, sect)) {
    const picked = fortuneOptionRewards(state, derived, option)
    for (const [res, amount] of Object.entries(picked)) {
      out[res] = moneyMax(out[res] ?? ZERO, amount)
    }
  }
  return out
}

/**
 * 固定回报能否入库：只要有一项能实际收到正数即视为可交易，部分仓容也允许。
 * 按实际入库量判断，允许接收不足一个单位的资源。
 * 机缘是随机项，不计入「保证可收」。
 */
export function hasRoomForGains(state, derived, gains) {
  for (const [res, amount] of Object.entries(gains || {})) {
    if (!RESOURCE_MAP[res]) continue
    const cap = capacityOf(derived, res)
    const have = state.resources[res] ?? ZERO
    const want = money(amount)
    // 无上限仓容时按「能全收」处理，与 addResource 的口径一致。
    const room = cap.isFinite() ? moneyMax(ZERO, moneySubtract(cap, have)) : want
    const actual = moneyMin(want, room)
    if (actual.gt(0)) return true
  }
  return false
}

/** 交易预览：汇率、信符余额、机缘概率与期望掉落（不消耗随机数）。 */
export function tradePreview(state, derived, sectId) {
  const sect = DIPLOMACY_SECT_MAP[sectId]
  if (!sect) return null
  const warrant = money(state.resources.warrant ?? ZERO)
  const gains = tradeGains(state, sect)
  const hasRoom = hasRoomForGains(state, derived, gains)
  let overflow = false
  if (hasRoom) {
    for (const [res, amount] of Object.entries(gains)) {
      if (!RESOURCE_MAP[res]) continue
      const want = money(amount)
      const cap = capacityOf(derived, res)
      const have = state.resources[res] ?? ZERO
      if (cap.isFinite() && moneyGt(have.plus(want), cap)) { overflow = true; break }
    }
  }
  return {
    sect,
    gains,
    unlocked: isDiplomacyUnlocked(state) && state.realm >= (sect.realm || 3),
    warrantCost: WARRANT_COST,
    warrant,
    warrantEnough: atLeast(warrant, WARRANT_COST),
    affordable: canAfford(state, sect.pays),
    hasRoom,
    overflow,
    // 该宗机缘概率：全局（基础+山门+法宝）与宗门关系加成合计，仍受总上限约束。
    fortuneChance: sectFortuneChance(state, derived, sectId),
    fortuneOptions: fortuneRewards(state, derived, sect),
    relation: { points: relationPoints(state, sectId), tier: relationTier(state, sectId) },
  }
}

/**
 * 发起交易：校验解锁/材料/信符 → 扣信符与材料、给回报、骰机缘、记统计。
 * 连续点击不会重复结算（先扣资源再入账，原子性由调用顺序保证）。
 */
export function tradeWithSect(state, derived, sectId) {
  return withResourceAction(state, { type: 'tradeWithSect', id: sectId }, () => {
    const sect = DIPLOMACY_SECT_MAP[sectId]
    if (!sect) return { ok: false, reason: '未知宗门' }
    if (!isDiplomacyUnlocked(state)) return { ok: false, reason: '尚未与邻宗建立往来' }
    if (state.realm < (sect.realm || 3)) return { ok: false, reason: '尚未达到该宗互市境界' }
    if (!atLeast(state.resources.warrant ?? ZERO, WARRANT_COST)) return { ok: false, reason: `信符不足 ${DIPLOMACY.WARRANT_COST}` }
    if (!canAfford(state, sect.pays)) return { ok: false, reason: '材料不足' }
    if (!hasRoomForGains(state, derived, sect.gains)) return { ok: false, reason: '仓储已满' }

    setResourceValue(state, "warrant", moneyAvailable(state.resources.warrant ?? ZERO, WARRANT_COST), { source: 'diplomacy/system.js:tradeWithSect' })
    payCost(state, sect.pays)
    // 关系等级收益：兑换所得 ×(1+gainBonus)（只加所得不降支付），机缘概率加宗门加成。
    const gains = {}
    for (const [res, amount] of Object.entries(tradeGains(state, sect))) {
      gains[res] = addResource(state, res, amount, capacityOf(derived, res))
    }

    // 机缘骰：命中则在候选里随机选一档（独立随机序列）；深交解锁专属第三档。
    let fortune = null
    const options = availableFortuneOptions(state, sect)
    const chance = sectFortuneChance(state, derived, sect.id)
    const fortuneTriggered = options.length > 0 && diplomacyRandom(state.diplomacy) < chance
    if (fortuneTriggered) {
      const option = options[Math.floor(diplomacyRandom(state.diplomacy) * options.length) % options.length]
      const picked = fortuneOptionRewards(state, derived, option)
      for (const [res, amount] of Object.entries(picked)) {
        const added = addResource(state, res, amount, capacityOf(derived, res))
        if (added.gt(0)) {
          fortune = fortune || {}
          fortune[res] = (fortune[res] ?? ZERO).plus(added)
        }
      }
    }

    state.diplomacy.statistics.trades += 1
    if (fortuneTriggered) state.diplomacy.statistics.fortunes += 1
    // 关系积分：每回成功互市 +1，触发机缘再 +1（合计 +2）。
    addRelationPoints(state, sect.id, fortuneTriggered ? 2 : 1)

    const gainText = Object.entries(gains)
      .filter(([, amount]) => amount.gt(0))
      .map(([res, amount]) => `${RESOURCE_MAP[res]?.name || res} ×${amount}`)
      .join('、')
    const fortuneText = fortune
      ? Object.entries(fortune).map(([res, amount]) => `${RESOURCE_MAP[res]?.name || res} ×${amount}`).join('、')
      : ''
    pushLog(state, `与${sect.name}互市：付出${Object.keys(sect.pays).map(r => RESOURCE_MAP[r]?.name || r).join('、')}与信符 ${DIPLOMACY.WARRANT_COST} 枚，得 ${gainText}${fortuneText ? `；机缘得 ${fortuneText}` : ''}`, 'good')

    return { ok: true, gains, fortune, fortuneTriggered }

  })
}

/**
 * 模块停用钩子：外交关闭时，若猎杀仍启用则保留猎杀规划者；
 * 否则仅清除 huntPlanner 岗位的成员并重算弟子。
 */
export function deactivateDiplomacy(state) {
  if (isModuleEnabled(state, 'hunting')) return
  const members = state.disciples?.members
  if (Array.isArray(members)) {
    for (const member of members) {
      if (member?.roleId === 'huntPlanner') member.roleId = null
    }
  }
  recountDisciples(state.disciples)
}

/** 界面提示：信符充足、材料齐全且固定回报有仓容时返回该宗名（供角标）。 */
export function tradeAvailable(state, derived) {
  if (!isDiplomacyUnlocked(state)) return null
  if (!atLeast(state.resources.warrant ?? ZERO, WARRANT_COST)) return null
  return Object.keys(DIPLOMACY_SECT_MAP).find(id => {
    const sect = DIPLOMACY_SECT_MAP[id]
    if (state.realm < (sect.realm || 3)) return false
    if (!canAfford(state, sect.pays)) return false
    return hasRoomForGains(state, derived, sect.gains)
  }) || null
}

/** 批量互市逐回使用既有原子结算，每次最多100回；材料与信符不足立即停。 */
export function tradeBatch(state, derived, sectId, count = 1, automated = false) {
  const sect = DIPLOMACY_SECT_MAP[sectId]
  if (!sect || !isDiplomacyUnlocked(state)) return { ok: false, trades: 0 }
  const limit = count === 'max' ? 100 : Math.max(1, Math.min(100, Math.floor(Number(count) || 1)))
  let done = 0
  const reserve = automated ? state.settings.craftReserves || {} : {}
  for (let i = 0; i < limit; i++) {
    if (automated && money(state.resources.warrant || ZERO).minus(DIPLOMACY.WARRANT_COST).lt(state.diplomacy.settings.warrantReserve)) break
    if (automated && Object.entries(sect.pays).some(([r, n]) => money(state.resources[r] || ZERO).minus(n).lt(reserve[r] || ZERO))) break
    const result = tradeWithSect(state, derived, sectId)
    if (!result.ok) break
    done++
  }
  return { ok: done > 0, trades: done }
}

/** 在线、有效离线共用60秒节拍；缺料丢弃本次机会，不保存交易欠账。 */
export function advanceDiplomacy(state, derived, seconds, { approximate = false } = {}) {
  const settings = state.diplomacy.settings
  if (!settings.auto || !state.upgrades.tradeRoutes) return false
  settings.elapsed += seconds
  const periods = Math.floor(settings.elapsed / 60)
  settings.elapsed %= 60
  if (periods < 1) return false
  if (approximate) return offlineAutoTrade(state, derived, settings.sectId, settings.batch * periods)
  return tradeBatch(state, derived, settings.sectId, Math.min(100, settings.batch * periods), true).ok
}

/** 长离线合并支付与期望机缘，不按交易次数循环，也不人为截掉可支付的周期。 */
function offlineAutoTrade(state, derived, sectId, requested) {
  const sect = DIPLOMACY_SECT_MAP[sectId]
  if (!sect || !isDiplomacyUnlocked(state) || state.realm < (sect.realm || 3)) return false
  const settings = state.diplomacy.settings
  let remaining = Math.max(0, Math.floor(requested)), completed = 0
  // 每段停在下一关系档位，最多四段；不按离线交易次数逐趟循环。
  while (remaining > 0) {
    const tier = relationTier(state, sect.id)
    const gains = tradeGains(state, sect)
    const options = availableFortuneOptions(state, sect)
    const chance = money(options.length ? sectFortuneChance(state, derived, sect.id) : 0)
    const expectedFortune = {}
    for (const option of options) {
      for (const [res, amount] of Object.entries(fortuneOptionRewards(state, derived, option))) {
        expectedFortune[res] = (expectedFortune[res] ?? ZERO).plus(amount.times(chance).div(options.length))
      }
    }
    state.diplomacy.fortuneRemainders ||= {}
    const remainder = money(state.diplomacy.fortuneRemainders[sect.id] || 0)
    let count = Math.min(remaining, Math.floor(Math.max(0, money(state.resources.warrant || ZERO).minus(settings.warrantReserve).div(WARRANT_COST).toNumber())))
    for (const [res, n] of Object.entries(sect.pays)) {
      const free = moneyMax(ZERO, money(state.resources[res] || ZERO).minus(state.settings.craftReserves?.[res] || ZERO))
      count = Math.min(count, Math.floor(free.div(n).toNumber()))
    }
    let roomTrips = 0
    for (const [res, amount] of Object.entries(gains)) {
      const cap = capacityOf(derived, res)
      // 与固定所得重叠的期望机缘也占仓，避免仓满后仍整批扣费。
      const perTrip = amount.plus(expectedFortune[res] ?? ZERO)
      const room = moneyMax(ZERO, cap.minus(state.resources[res] || ZERO))
      roomTrips = Math.max(roomTrips, cap.isFinite() ? room.div(perTrip).ceil().toNumber() : remaining)
    }
    count = Math.min(count, roomTrips)
    const next = RELATION_TIERS[tier.id + 1]
    if (next) {
      const untilNext = money(next.min - relationPoints(state, sect.id)).minus(remainder).div(money(1).plus(chance)).ceil().toNumber()
      count = Math.min(count, Math.max(1, untilNext))
    }
    if (!(count > 0)) break
    payCost(state, Object.fromEntries(Object.entries(sect.pays).map(([res, n]) => [res, money(n).times(count)])))
    setResourceValue(state, 'warrant', money(state.resources.warrant).minus(WARRANT_COST.times(count)), { source: 'diplomacy:offline' })
    for (const [res, amount] of Object.entries(gains)) addResource(state, res, amount.times(count), capacityOf(derived, res))
    for (const [res, amount] of Object.entries(expectedFortune)) addResource(state, res, amount.times(count), capacityOf(derived, res))
    const expectedEvents = remainder.plus(chance.times(count))
    const fortunes = expectedEvents.floor().toNumber()
    state.diplomacy.fortuneRemainders[sect.id] = expectedEvents.minus(fortunes).toNumber()
    state.diplomacy.statistics.trades += count
    state.diplomacy.statistics.fortunes += fortunes
    addRelationPoints(state, sect.id, count + fortunes)
    completed += count
    remaining -= count
    // 未跨档说明已触及请求、支付或仓容边界；不在同段滚动回投机缘补料。
    if (!next || relationTier(state, sect.id).id === tier.id) break
  }
  return completed > 0
}
