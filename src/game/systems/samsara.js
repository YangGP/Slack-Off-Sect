import { planWorlds, finishWorldPlan, worldSegment } from './worldRules'
import { schoolActive, schoolCapacity, WORLD_FACILITY_MAP } from '@/data/worldFacilities'
import { SAMSARA, DAO_PERK_MAP, WORLD_MAP, FINAL_PREPARATION_COST, loyaltyCost, daoLevel, daoReward, loyaltyGrowthSpeed, rememberDisciple } from '@/data/samsara'
import { karmaShopBonuses, perkLevel, rebuildUnlocked } from './karmaShop'
import { newDisciple, recountDisciples } from '@/data/disciples'
import { JOBS } from '@/data/jobs'
import { ZERO, money } from '../decimal'
import { gameRandom } from '../context'
import { setResourceValue, withResourceAction } from '../resourceObservation'
import { addResource, canAfford, payCost, pushLog, checkNeeds, realmCost, isUpgradeUnlocked, researchCost } from './core'
import { recompute } from './economy'
import { resetForRebirth } from '../state'
import { settleKarma, research, refineTreasure } from './progression'
import { buyBuilding } from './buildings'
import { FAITH_UPGRADE_MAP } from '@/data/faith'
import { BUILDING_MAP } from '@/data/buildings'
import { UPGRADE_MAP } from '@/data/upgrades'
import { daoTreeDepth, worldNeedsMet } from '@/data/samsara'
import { BOOK_MAX_LEVEL, BOOK_NAMES, bookLevelCost, HERITAGE_TIERS } from '@/data/discipleProgression'
export { marrowWashPreview, washMarrow, cultivationItemValue, discipleCultivationPreview, discipleCultivationAutoPreview, feedDisciples, feedDisciplesAuto, useCultivationItem } from './discipleCultivation'

export function daoPerkCost(state, id) {
  if (!Object.hasOwn(DAO_PERK_MAP, id)) return ZERO
  const p = DAO_PERK_MAP[id]
  return p ? money(p.cost).times(money(p.growth).pow(daoLevel(state, id))) : ZERO
}
export function buyDaoPerk(state, derived, id) {
  if (!Object.hasOwn(DAO_PERK_MAP, id)) return false
  const p = DAO_PERK_MAP[id]
  if (!p || !state.samsara.shopOpen || daoLevel(state, id) >= p.max) return false
  if (p.previous && !daoLevel(state, p.previous)) return false
  const cost = daoPerkCost(state, id)
  if (!money(state.dao).gte(cost)) return false
  return withResourceAction(state, { type: 'buyDaoPerk', id }, () => {
    if (money(state.dao).gte(1)) state.samsara.automation = true
    state.dao = money(state.dao).minus(cost)
    setResourceValue(state, 'dao', state.dao, { source: 'samsara:buyDaoPerk' })
    state.samsara.spent = money(state.samsara.spent).plus(cost)
    state.samsara.levels[id] = daoLevel(state, id) + 1
    recompute(state, derived)
    return true
  })
}
export function openDaoShop(state, derived) {
  if (state.samsara.shopOpen || !state.samsara.automation || !canAfford(state, { daoHeart: 1 })) return false
  payCost(state, { daoHeart: 1 })
  state.samsara.shopOpen = true
  pushLog(state, '发愿开启仙途，道果修持永久开放。', 'good')
  recompute(state, derived)
  return true
}

/**
 * C.2 传承典籍：永久、每境独立 1~3 级。购买须道果区已开且有该境真实突破史；
 * 价格按“该境该级首价 ×1/2/4”，与道果等级退款无关。
 */
export function bookPurchaseInfo(state, realm) {
  const r = Number.isInteger(realm) ? realm : 0
  const level = Math.max(0, Math.min(BOOK_MAX_LEVEL, Math.floor(state.samsara?.books?.[r] || 0)))
  const unlocked = r >= 1 && r <= 10 && !!state.samsara?.shopOpen && !!state.samsara?.heritage?.first?.[r]
  const maxed = level >= BOOK_MAX_LEVEL
  const cost = maxed ? ZERO : bookLevelCost(r, level + 1)
  return { realm: r, name: BOOK_NAMES[r] || '', level, maxed, unlocked, cost, owned: money(state.dao).gte(cost) && unlocked && !maxed }
}
export function buyHeritageBook(state, derived, realm) {
  const info = bookPurchaseInfo(state, realm)
  if (!info.unlocked || info.maxed || !money(state.dao).gte(info.cost)) return false
  return withResourceAction(state, { type: 'buyHeritageBook', id: realm }, () => {
    if (money(state.dao).gte(1)) state.samsara.automation = true
    state.dao = money(state.dao).minus(info.cost)
    setResourceValue(state, 'dao', state.dao, { source: 'samsara:buyHeritageBook' })
    state.samsara.spent = money(state.samsara.spent).plus(info.cost)
    state.samsara.books = { ...(state.samsara.books || {}), [realm]: info.level + 1 }
    recompute(state, derived)
    pushLog(state, `道果区购入传承典籍《${BOOK_NAMES[realm]}》Lv.${info.level + 1}，${HERITAGE_TIERS[info.level + 1].count}人档传承永久生效。`, 'good')
    return true
  })
}

export function cultivateLoyalty(state, derived, id) {
  const member = state.disciples.members.find(m => m.id === id)
  if (!member) return false
  const cost = loyaltyCost(member)
  if (member.loyalty >= 1 || !canAfford(state, cost)) return false
  payCost(state, cost)
  // D.1 同道相契：主动培养与自然成长同一乘区，每级 +20%（原 +25%）。
  member.loyalty = Math.min(1, member.loyalty + 0.05 * loyaltyGrowthSpeed(state) / (1 + member.realm * 0.1))
  recompute(state, derived)
  return true
}

export function worldUnlocked(state, id) {
  return worldNeedsMet(state, id)
}
export function worldCost(state, id, capacity = false) {
  const w = WORLD_MAP[id], entry = state.worlds[id]
  if (!w || !entry) return {}
  const scale = money(1.35).pow(capacity ? entry.capacity : entry.level).times(capacity ? 0.5 : 1).times(1 - karmaShopBonuses(state).worldBuildingDiscount)
  return Object.fromEntries(Object.entries(w.cost).map(([r, n]) => [r, scale.times(n)]))
}
export function buildWorld(state, derived, id, capacity = false) {
  if (!worldUnlocked(state, id)) return false
  const cost = worldCost(state, id, capacity)
  if (!canAfford(state, cost)) return false
  payCost(state, cost)
  state.worlds[id][capacity ? 'capacity' : 'level']++
  state.samsara.blueprints[id] = true
  recompute(state, derived)
  return true
}
export function canStudy(state, id, member) {
  const entry = state.worlds[id]
  return !!(entry?.memberId && worldUnlocked(state, id) && schoolActive(state, id) &&
    member && !member.onMission && !(member.injury > 0) && member.realm < 10 &&
    entry.pupils.length < schoolCapacity(entry))
}

function releasePupils(state, entry, ids = null) {
  entry.pupils = entry.pupils.filter(p => {
    if (ids && !ids.has(p.id)) return true
    const m = state.disciples.members.find(m => m.id === p.id)
    if (m) {
      m.onMission = false
      m.roleId = JOBS.some(j => j.id === p.returnJob) ? p.returnJob : null
    }
    return false
  })
}

export function changePupils(state, derived, id, ids, recall = false) {
  if (typeof recall !== 'boolean' || !Object.hasOwn(WORLD_MAP, id) || !Array.isArray(ids) || !ids.length) return false
  const entry = state.worlds[id], selected = new Set(ids)
  if (recall) {
    if (![...selected].every(key => entry.pupils.some(p => p.id === key))) return false
    releasePupils(state, entry, selected)
  } else {
    const members = state.disciples.members.filter(m => selected.has(m.id))
    if (members.length !== selected.size || members.length + entry.pupils.length > schoolCapacity(entry) ||
      !members.every(m => canStudy(state, id, m))) return false
    for (const m of members) {
      entry.pupils.push({ id:m.id, returnJob:m.roleId })
      m.roleId = null
      m.onMission = true
    }
  }
  recountDisciples(state.disciples)
  recompute(state, derived)
  return true
}

export function stationDisciple(state, derived, id, memberId) {
  if (!Object.hasOwn(WORLD_MAP, id)) return false
  const entry = state.worlds[id]
  if (!entry) return false
  const current = state.disciples.members.find(m => m.id === entry.memberId)
  const member = memberId == null ? null : state.disciples.members.find(m => m.id === memberId)
  if (memberId == null && !current) return false
  if (memberId != null && (!member || member.onMission || !entry.level || !worldUnlocked(state, id))) return false
  if (current) {
    releasePupils(state, entry)
    current.onMission = false
    current.roleId = JOBS.some(j => j.id === entry.returnJob) ? entry.returnJob : null
  }
  entry.memberId = member?.id ?? null
  entry.returnJob = member?.roleId ?? null
  entry.exposure = 0
  if (member) {
    member.roleId = null; member.onMission = true
    state.samsara.worldSeed = (Math.imul(state.samsara.worldSeed, 1664525) + 1013904223) >>> 0
    entry.riskBudget = -Math.log(1 - state.samsara.worldSeed / 4294967296)
  }
  recountDisciples(state.disciples)
  recompute(state, derived)
  return true
}

/** 世界维护已进入地面结算段的expense，只提交对应主产物和持久风险。 */
export function advanceWorlds(state, derived, seconds) {
  const frame = worldSegment(state)
  let plan = frame?.plan
  if (frame?.paid) return false
  if (!plan) {
    const actual = { ...derived, rates: {}, expense: {} }
    const preview = planWorlds(state, actual, seconds)
    plan = finishWorldPlan(state, actual, preview)
    if (!canAfford(state, plan.cost)) return false
    payCost(state, plan.cost)
  }
  if (frame) frame.paid = true
  for (const row of plan.rows) {
    const w = row.world, entry = state.worlds[w.id]
    const member = state.disciples.members.find(m => m.id === row.memberId)
    if (!member) continue
    entry.riskBudget = Math.max(0, entry.riskBudget - row.hazard * seconds)
    entry.exposure += seconds
    // 单独调用世界推进没有加工结算，未使用的工业分流直接回到主库存。
    let gain = row.net
    if (!frame) for (const id of ['spiritHub', 'marrowFurnace']) gain = gain.plus(row.branches[id] || ZERO)
    for (const [id, amount] of Object.entries(row.products)) addResource(state, id, amount, derived.max[id])
    addResource(state, w.out, gain, derived.max[w.out])
    if (row.hazard > 0 && entry.riskBudget <= 0) {
      releasePupils(state, entry)
      rememberDisciple(state, member, '殒命·驻守')
      state.disciples.members = state.disciples.members.filter(m => m.id !== member.id)
      entry.memberId = null; entry.returnJob = null
      pushLog(state, member.name + '在' + w.name + '冒险驻守中殒命。', 'bad')
    }
  }
  if (plan.rows.length) recountDisciples(state.disciples)
  return plan.rows.length > 0
}

export function worldFacilityCost(state, id) {
  if (!Object.hasOwn(WORLD_FACILITY_MAP, id)) return {}
  const f = WORLD_FACILITY_MAP[id]
  if (!f) return {}
  const factor = money(1).minus(karmaShopBonuses(state).worldBuildingDiscount)
  return Object.fromEntries(Object.entries(f.cost).map(([r, n]) => [r, money(n).times(factor)]))
}
export function worldFacilityUnlocked(state, id) {
  if (!Object.hasOwn(WORLD_FACILITY_MAP, id)) return false
  const f = WORLD_FACILITY_MAP[id]
  return !!f && worldUnlocked(state, f.world) && state.worlds[f.world].level > 0 && state.upgrades[f.research] === true &&
    (!f.requires || f.requires.some(key => state.worlds[f.world].facilities[key]?.built))
}
export function buildWorldFacility(state, derived, id) {
  const f = WORLD_FACILITY_MAP[id]
  if (!worldFacilityUnlocked(state, id)) return false
  const e = state.worlds[f.world].facilities[id], cost = worldFacilityCost(state, id)
  if (e.built || !canAfford(state, cost)) return false
  return withResourceAction(state, { type: 'buildWorldFacility', id }, () => {
    payCost(state, cost); e.built = true; e.on = false; e.share = 0
    recompute(state, derived); return true
  })
}
export function configureWorldFacility(state, derived, id, value) {
  const f = WORLD_FACILITY_MAP[id]
  if (!worldFacilityUnlocked(state, id)) return false
  const facilities = state.worlds[f.world].facilities, e = facilities[id]
  if (!e.built || f.workshop) return false
  if (f.id === 'marrowFurnace' && (value === null || ['condensePill', 'refineNineTurnPill'].includes(value))) e.recipe = value
  else if (f.branch) {
    if (![0, 0.25, 0.5].includes(value)) return false
    const others = Object.entries(facilities).reduce((sum, [key, r]) => sum + (key === id ? 0 : r.share || 0), 0)
    if (others + value > 0.5) { pushLog(state, '本界总分流预算不能超过50%。', 'bad'); return false }
    e.share = value
  } else {
    if (typeof value !== 'boolean') return false
    if (!value && f.school) releasePupils(state, state.worlds[f.world])
    e.on = value
  }
  recompute(state, derived); return true
}

export function finalPreparation(state, derived, id) {
  const ids = new Set(Array.isArray(id) ? id : [id])
  let prepared = 0
  for (const member of state.disciples.members) {
    if (!ids.has(member.id) || member.realm < 10 || member.finalReady) continue
    if (!canAfford(state, FINAL_PREPARATION_COST)) break
    payCost(state, FINAL_PREPARATION_COST); member.finalReady = true; prepared++
  }
  if (!prepared) return false
  recompute(state, derived)
  return true
}
export function beginChallenge(state, derived) {
  if (state.realm < 10 || state.challenge.active || state.challenge.completed) return false
  state.challenge.active = true
  state.challenge.target = Math.max(SAMSARA.minimumParty, state.disciples.peak || 0, state.disciples.members.length)
  replenishChallenge(state, derived)
  recompute(state, derived)
  return true
}
export function replenishChallenge(state, derived) {
  if (!state.challenge.active) return 0
  const count = Math.max(0, Math.min(state.challenge.target, Math.floor(derived.maxDisciples)) - state.disciples.members.length)
  for (let i = 0; i < count; i++) {
    const member = newDisciple(state.disciples, 'triple', { legacy: true })
    member.loyalty = 0.7
    state.disciples.members.push(member)
    state.stats.recruits++
  }
  if (count) recountDisciples(state.disciples)
  return count
}
export function challengeQuote(state) {
  const c = state.challenge, next = c.protection + 1
  const cost = { worldSand: money(5).times(c.target).times(next), daoHeart: money(0.1).times(next) }
  const ready = c.active && state.realm >= 10 && state.disciples.members.length === c.target && state.disciples.members.every(m => m.realm >= 10 && m.finalReady)
  return { ready, cost, chance: Math.min(1, 0.5 + c.protection * 0.05), blockedHousing: state.disciples.members.length < c.target }
}
export function prepareChallenge(state, derived) {
  const q = challengeQuote(state)
  if (!state.challenge.active || state.challenge.protection >= 10 || !canAfford(state, q.cost)) return false
  payCost(state, q.cost); state.challenge.protection++
  recompute(state, derived)
  return true
}
export function resolveChallenge(state, derived, reset = false) {
  if (!state.challenge.active) return false
  const q = challengeQuote(state)
  if (!reset && (!q.ready || state.challenge.protection < 1)) return false
  if (!reset && gameRandom(state) < q.chance) {
    state.challenge.active = false; state.challenge.completed = true
    for (const member of state.disciples.members) member.collectiveAscended = true
    state.samsara.completions++
    state.samsara.lastVictory = { target: state.challenge.target, life: (state.stats.ascensions || 0) + (state.stats.reincarnations || 0) + (state.stats.breakthroughDeaths || 0) + 1 }
    pushLog(state, `全宗${state.challenge.target}名弟子共渡天劫，飞升圆满。当年许下的同行之愿，今日终于走到天门前。`, 'good')
    return { success: true }
  }
  const karma = settleKarma(state, derived)
  const dao = reset ? ZERO : daoReward(state).times(SAMSARA.failedDaoRatio)
  resetForRebirth(state, karma, reset ? 'challengeReset' : 'challengeFailure', { daoGain: dao })
  recompute(state, derived)
  return { success: false, reset, karma, dao }
}

/** 每步各建造、参悟、祭炼至多一次。实际扣款由各自的动作处理。 */
export function advanceRebuild(state, derived) {
  if (!state?.rebuild?.active || !rebuildUnlocked(state) || state?.challenge?.active) {
    return false
  }

  const plan = state.rebuild
  const deep = daoTreeDepth(state) >= 6
  const skip = (key) => deep && state.rebuildOptions?.[key] === false
  let changed = false

  if (!skip('buildings') && plan.buildings) {
    for (const [id, target] of Object.entries(plan.buildings)) {
      const have = state.buildings?.[id]?.count ?? 0
      if (have >= target || !checkNeeds(state, BUILDING_MAP[id]?.needs)) continue
      if (buyBuilding(state, derived, id, 1)) {
        changed = true
        break
      }
    }
  }

  if (!skip('upgrades') && Array.isArray(plan.upgrades)) {
    for (const id of plan.upgrades) {
      const up = UPGRADE_MAP[id]
      if (state.upgrades[id] || !up || FAITH_UPGRADE_MAP[id] || !isUpgradeUnlocked(state, up) ||
          !canAfford(state, researchCost(state, up))) continue
      if (research(state, derived, id)) {
        changed = true
        break
      }
    }
  }

  if (!skip('treasures') && plan.treasures && perkLevel(state, 'rebuildArts') > 0) {
    for (const [id, target] of Object.entries(plan.treasures)) {
      const have = state.treasureLevels?.[id] ?? 0
      if (have >= target || !state.upgrades[id]) continue
      if (refineTreasure(state, derived, id)) {
        changed = true
        break
      }
    }
  }

  if (!skip('crafts') && plan.crafts) {
    for (const [id, enabled] of Object.entries(plan.crafts)) {
      if (enabled !== true) continue
      if (state.autoCraft?.[id] !== true) {
        state.autoCraft ??= {}
        state.autoCraft[id] = true
        changed = true
      }
    }
  }

  return changed
}
