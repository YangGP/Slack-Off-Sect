import * as E from '../../src/game/engine.js'
import { CONFIG } from '../../src/data/config.js'

// 与建造页使用同一份建筑目录。已有旧房可见，但不一定满足再次购买的条件。
const homes = E.BUILDINGS.filter(meta => meta.effects?.maxDisciples > 0)
export const homeIds = homes.map(meta => meta.id)

export function homeQuotes(state, derived) {
  const rows = []
  for (const { id } of homes) {
    if (!derived.unlockedBuildings.includes(id)) continue
    const meta = E.buildingMeta(state, id)
    if (!E.checkNeeds(state, meta.needs)) continue
    const cost = E.buildingCost(state, id)
    const blocked = Object.keys(cost).filter(res => !E.atLeast(derived.max[res], cost[res]) && !E.atLeast(state.resources[res], cost[res]))
    rows.push({ id, cost, beds: meta.effects.maxDisciples, blocked })
  }
  return rows
}

// 仓容装不下的住宅不锁定原料。优先选可立即支付的住宅，其次按每个住额的备料时间比较。
export function nextHome(state, derived, planExpansion = false) {
  if (state.disciples.total < derived.maxDisciples) return null
  let best = null
  const quotes = homeQuotes(state, derived)
  for (const row of quotes) {
    if (row.blocked.length) continue
    const missing = Object.entries(row.cost).filter(([res, amount]) => !E.atLeast(state.resources[res], amount))
    // 无上限的加工品要先备齐，避免预留原料反过来堵住加工。
    if (missing.some(([res]) => !derived.max[res]?.isFinite())) continue
    const wait = Math.max(0, ...missing.map(([res, amount]) => E.timeToAfford(state, derived, res, amount)))
    if (!Number.isFinite(wait)) continue
    const score = wait / row.beds
    if (!best || score < best.score) best = { ...row, score }
  }
  if (best || !planExpansion) return best
  // 专门等人口转世时，也要主动制作建材。若所有住宅都卡仓容，先扩容缺口比例最小的一档。
  const pressure = row => Math.max(1, ...row.blocked.map(res =>
    E.moneyToNumber(E.money(row.cost[res]).div(E.moneyMax(1, derived.max[res])))))
  return quotes.sort((a, b) => pressure(a) - pressure(b))[0] ?? null
}

// 数量和时间是 Number。所有金额保留为十进制文本，历史记录不按新公式回填。
export function housingSnapshot(state, derived) {
  const population = state.disciples.total
  return {
    population, capacity: derived.maxDisciples, peak: state.disciples.peak,
    homes: Object.fromEntries(homeIds.map(id => [id, E.countOf(state, id)])),
    blocked: Object.fromEntries(homeQuotes(state, derived).filter(row => row.blocked.length)
      .map(row => [row.id, row.blocked])),
    threshold: CONFIG.KARMA_DISCIPLE_THRESHOLD,
    base: E.baseKarmaForPopulation(population).toString(),
    reincarnation: E.canReincarnate(state) ? E.reincarnationGain(state, derived).toString() : null,
    ascension: E.canAscend(state) ? E.ascensionGain(state, derived).toString() : null,
    balance: state.karma.toString(),
  }
}

/** 只读取已经记录的数值。结算行同时保留重置前的名册、预览和重置后余额。 */
export function housingRows(run) {
  const rows = []
  const append = (event, at, result) => {
    if (!at?.housing) return
    rows.push({ seconds: at.seconds, life: at.life, realm: at.realm, event, ...at.housing,
      gain: result?.gainExact ?? null, after: result?.after?.housing?.balance ?? result?.balanceAfter ?? null })
  }
  for (const [key, at] of Object.entries(run?.firstReach || {})) {
    const [life, realm] = key.split(':').map(Number)
    append('首次到达', { ...at, life, realm })
  }
  for (const row of run?.reincarnations || []) append('转世', row.before, row)
  for (const row of run?.ascensions || []) append('飞升', row.before, row)
  for (const row of run?.deaths || []) append('身死', row, row)
  append('期末', run?.final)
  return rows.sort((a, b) => a.seconds - b.seconds || a.life - b.life)
}
