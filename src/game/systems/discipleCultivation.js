/** 弟子修炼物品（服丹、自动选丹）与洗髓：只依赖数据表和基础系统，供 samsara 与 disciples 共用。 */
import { CULTIVATION_ITEMS, cultivationRequired, updatePeakProgress, SPIRITUAL_ROOT_MAP } from '@/data/disciples'
import { ZERO, money, moneyMax } from '../decimal'
import { fmtAmount } from '../format'
import { withResourceAction } from '../resourceObservation'
import { payCost, pushLog, realmCost } from './core'
import { recompute } from './economy'
import { daoLevel } from '@/data/samsara'
import { MARROW_PATH, marrowPathTo, marrowStepCost } from '@/data/discipleProgression'

/**
 * E.1 洗髓预览：从现有灵根沿五→四→三→双→异→天逐档前进，每步必成、按洗髓易筋减耗。
 * 手动按 ID 稳定次序，自动传入 ordered 时保留方针顺序；逐个处理，预算不足就停在该档，
 * 不跳档/不降级/不借未来材料，后续更便宜的成员仍可继续。
 */
export function marrowWashPreview(state, ids, targetRoot = 'heaven', keep = ZERO, options = {}) {
  const unlocked = (state.worlds?.marrow?.level || 0) > 0
  const targetIdx = MARROW_PATH.indexOf(targetRoot)
  const keepAmount = moneyMax(ZERO, money(keep ?? ZERO))
  const stockBefore = moneyMax(ZERO, money(state.resources?.clearMarrow ?? ZERO))
  let available = moneyMax(ZERO, stockBefore.minus(keepAmount))
  const discount = daoLevel(state, 'marrowRefine')
  const result = { unlocked, targetRoot, keep: keepAmount, discount, available, unspent: available, remaining: stockBefore, entries: [], total: ZERO,
    skipped: 0, done: 0, insufficient: 0, reason: '', quote: '',
    targetName: SPIRITUAL_ROOT_MAP[targetRoot]?.name || targetRoot }
  if (!unlocked) { result.reason = '需先开辟洗髓小界'; return result }
  if (targetIdx < 0) { result.reason = '无效的目标灵根'; return result }
  const rawIds = Array.isArray(ids) ? ids : []
  let ordered
  if (options?.ordered === true) {
    // 自动目录已按方针筛好顺序；去重但不再按 ID 改写优先级。
    const members = new Map(state.disciples.members.map(member => [member.id, member]))
    const seen = new Set()
    ordered = []
    for (const id of rawIds) {
      if (seen.has(id)) continue
      seen.add(id)
      const member = members.get(id)
      if (member) ordered.push(member)
    }
  } else {
    const selected = new Set(rawIds)
    ordered = state.disciples.members.filter(m => selected.has(m.id)).sort((a, b) => a.id - b.id)
  }
  for (const member of ordered) {
    const path = marrowPathTo(member.spiritualRoot, targetRoot)
    if (!path.length) { result.skipped++; result.done++; continue }
    let from = member.spiritualRoot
    const steps = []
    let cost = ZERO
    for (const to of path) {
      const stepCost = marrowStepCost(state, from, discount)
      if (available.lt(stepCost)) break
      available = available.minus(stepCost)
      cost = cost.plus(stepCost)
      steps.push({ from, to, cost: stepCost })
      from = to
    }
    if (!steps.length) { result.skipped++; result.insufficient++; continue }
    result.entries.push({ id: member.id, name: member.name, from: member.spiritualRoot, to: from, complete: from === targetRoot, steps, cost })
    result.total = result.total.plus(cost)
  }
  result.unspent = available
  result.remaining = moneyMax(ZERO, stockBefore.minus(result.total))
  if (!result.entries.length) result.reason = result.done
    ? result.insufficient ? '部分弟子已达标，其余弟子清灵髓不足，无法开始洗髓' : '所选弟子已达标，无需洗髓'
    : result.insufficient ? '清灵髓不足，无法开始洗髓' : '所选弟子无法向更高灵根洗炼'
  // 完整预览快照：执行时逐项核对，不只比较容易被抵消的总价。
  result.quote = JSON.stringify({
    targetRoot,
    keep: keepAmount.toString(),
    selected: ordered.map(member => member.id),
    entries: result.entries.map(entry => ({ id: entry.id, from: entry.from, to: entry.to,
      cost: entry.cost.toString(), steps: entry.steps.map(step => [step.from, step.to, step.cost.toString()]) })),
  })
  return result
}

/** E.1 洗髓执行：预览与实付同一计划；quote 为预览的完整快照，变化则拒绝不扣款。 */
export function washMarrow(state, derived, ids, targetRoot = 'heaven', keep = ZERO, quote = null, options = {}) {
  return withResourceAction(state, { type: 'washMarrow', id: targetRoot }, () => {
    const plan = marrowWashPreview(state, ids, targetRoot, keep, options)
    if (quote != null && String(quote) !== plan.quote) return { ...plan, applied: 0, changed: true, reason: '洗髓计划已变化，请按最新预览重新确认' }
    if (!plan.entries.length) return { ...plan, applied: 0 }
    payCost(state, { clearMarrow: plan.total })
    const members = new Map(state.disciples.members.map(member => [member.id, member]))
    for (const entry of plan.entries) {
      const member = members.get(entry.id)
      if (member) member.spiritualRoot = entry.to
    }
    const highest = plan.entries.reduce((best, entry) => MARROW_PATH.indexOf(entry.to) > MARROW_PATH.indexOf(best) ? entry.to : best, MARROW_PATH[0])
    const highestName = SPIRITUAL_ROOT_MAP[highest]?.name || highest
    pushLog(state, `为 ${plan.entries.length} 名弟子洗髓，消耗清灵髓 ${fmtAmount(plan.total)}，最高洗净至${highestName}。`, 'good')
    recompute(state, derived)
    return { ...plan, applied: plan.entries.length }
  })
}

/** E.2 丸药有效药力：仅丹华入脉 ×(1+0.10L)，原“传功有方”乘区已退场。 */
export function cultivationItemValue(state, item) {
  return item.cultivation * (1 + 0.10 * daoLevel(state, 'pillAssimilation'))
}

/**
 * E.2 单颗/批量/补满共用分配计划；预览和实付使用同一规则。
 * 每人本境只留一笔 pendingPill：末份溢出 ×(0.10×药力留存L)，与旧值取 max，不累加、不再乘倍率。
 */
export function discipleCultivationPreview(state, derived, ids, resource = 'pill', amount = 1) {
  const result = { resource, value: 0, retentionRatio: 0, retained: 0, carryBlocked: false, quantity: 0, applied: 0, gain: 0, overflow: 0, allocations: [], reserve: ZERO, limited: false, reason: '' }
  const item = CULTIVATION_ITEMS.find(item => item.id === resource)
  if (!item || !Array.isArray(ids) || (amount !== 'fill' && (!Number.isSafeInteger(amount) || amount <= 0))) {
    result.reason = '无效的物品或数量'
    return result
  }
  if (!derived.discipleTrainingUnlocked && item.requiresTraining !== false) {
    result.reason = '需先参悟《丹道育养》'
    return result
  }
  result.value = cultivationItemValue(state, item)
  result.retentionRatio = 0.10 * daoLevel(state, 'pillRetention')
  if (derived.discipleTrainingUnlocked && state.settings.sectBreakthroughReserve !== false) {
    result.reserve = money(realmCost(state, derived, state.realm + 1)?.[resource])
  }
  let available = moneyMax(ZERO, money(state.resources[resource]).minus(result.reserve)).floor()
  const selected = new Set(ids)
  const candidates = state.disciples.members.filter(member => selected.has(member.id))
    .sort((a, b) => Number(b.focus === true) - Number(a.focus === true) || a.id - b.id)
  for (const member of candidates) {
    const remaining = cultivationRequired(member.realm) - member.cultivation
    if (member.realm > state.realm || remaining <= 0) continue
    const needed = Math.ceil(remaining / result.value)
    // “补足”按规则读到最近整颗；固定数量时超过缺口的部分同样形成末份溢出。
    const wanted = amount === 'fill' ? needed : Math.min(amount, needed)
    // 先按本境缺口夹取，巨额库存不会转成 Number；只转换有界的实际颗数。
    const quantity = Math.min(wanted, available.gte(wanted) ? wanted : available.toNumber())
    if (quantity < wanted) result.limited = true
    if (!quantity) continue
    const totalValue = quantity * result.value
    const gain = Math.min(remaining, totalValue)
    const overflow = Math.max(0, totalValue - remaining)
    const newRetained = member.realm < 9 ? overflow * result.retentionRatio : 0
    const oldPending = Number.isFinite(member.pendingPill) ? Math.max(0, member.pendingPill) : 0
    const pending = Math.max(oldPending, newRetained)
    result.allocations.push({ id: member.id, quantity, gain, overflow, oldPending, pending, addedRetention: Math.max(0, pending - oldPending) })
    result.quantity += quantity
    result.gain += gain
    result.overflow += overflow
    result.retained += Math.max(0, pending - oldPending)
    // 大乘冲渡劫后没有下一境，溢出量只提示，不计入待结转药力。
    if (overflow > 0 && member.realm === 9 && result.retentionRatio > 0) result.carryBlocked = true
    available = available.minus(quantity)
  }
  result.applied = result.allocations.length
  if (!result.applied) result.reason = result.limited
    ? result.reserve.gt(0) ? '可用物品不足，已保留宗门破境材料' : '物品不足'
    : '弟子已修满、超过宗门境界或未选择可培养弟子'
  else if (result.carryBlocked) result.reason = '大乘弟子突破后已至渡劫，溢出药力无法留存'
  return result
}

export function feedDisciples(state, derived, ids, resource = 'pill', amount = 1) {
  return withResourceAction(state, { type: 'feedDisciples', id: resource }, () => {
    let plan = discipleCultivationPreview(state, derived, ids, resource, amount)
    if (!plan.applied) return plan
    // 预览与实付读取同一份当次分配计划，不再重复报价造成前后不一致。
    payCost(state, { [resource]: money(plan.quantity) })
    const members = new Map(state.disciples.members.map(member => [member.id, member]))
    for (const entry of plan.allocations) {
      const member = members.get(entry.id)
      const before = member.cultivation
      member.cultivation = Math.min(cultivationRequired(member.realm), before + entry.gain)
      member.lifetimeCultivation = Math.min(Number.MAX_SAFE_INTEGER, (member.lifetimeCultivation || 0) + member.cultivation - before)
      // 与预览同一公式；只更新实际获得药力者，last/future 不叠加。
      if (entry.pending > (Number(member.pendingPill) || 0)) member.pendingPill = entry.pending
      updatePeakProgress(member)
    }
    recompute(state, derived)
    return plan
  })
}

/**
 * “自动选丹”（需循序渐进）：手动批量与自动服丹共用同一确定性选丹规则，
 * 按重点优先、ID 次序逐人补满；允许清单与可用库存（份数，不是药效值）受丹道前置约束。
 * 传入 options.floors（自动消费预算底线）时按完整底线扣留；未传时沿用手动服用的宗门破境预留。
 */
export function discipleCultivationAutoPreview(state, derived, ids, options = {}) {
  const requestedItem = typeof options?.itemId === 'string' && options.itemId !== 'auto' ? options.itemId : null
  const result = { resource: requestedItem || 'auto', auto: true, value: 0, retentionRatio: 0.10 * daoLevel(state, 'pillRetention'), retained: 0,
    carryBlocked: false, quantity: 0, applied: 0, gain: 0, overflow: 0, allocations: [], reserve: ZERO, limited: false, reason: '' }
  if (!Array.isArray(ids)) { result.reason = '无效的物品或数量'; return result }
  const training = derived.discipleTrainingUnlocked
  if (!requestedItem && daoLevel(state, 'gradualPills') <= 0) { result.reason = '需先参悟《循序渐进》以使用自动选丹'; return result }
  const fixedItem = requestedItem ? CULTIVATION_ITEMS.find(item => item.id === requestedItem) : null
  if (requestedItem && !fixedItem) { result.reason = '无效的丹药品种'; return result }
  if (fixedItem && fixedItem.requiresTraining !== false && !training) { result.reason = '需先参悟《丹道育养》'; return result }
  const items = requestedItem ? [fixedItem] : CULTIVATION_ITEMS.filter(item => item.requiresTraining === false || training)
  const values = new Map(items.map(item => [item.id, cultivationItemValue(state, item)]))
  const order = new Map(CULTIVATION_ITEMS.map((item, index) => [item.id, index]))
  result.value = Math.max(0, ...items.map(item => values.get(item.id)))
  const floors = options?.floors && typeof options.floors === 'object' ? options.floors : null
  const available = new Map()
  for (const item of items) {
    const sectReserve = training && state.settings.sectBreakthroughReserve !== false
      ? money(realmCost(state, derived, state.realm + 1)?.[item.id]) : ZERO
    const reserve = floors ? moneyMax(sectReserve, money(floors[item.id] ?? ZERO)) : sectReserve
    // 库存是“份数”；可用量 = (资源 − 底线).floor()，不是药效值。
    available.set(item.id, moneyMax(ZERO, money(state.resources[item.id]).minus(reserve)).floor())
    result.reserve = moneyMax(result.reserve, sectReserve)
  }
  if (!items.some(item => available.get(item.id).gte(money(1)))) {
    result.reason = '可用库存不足'
    return result
  }
  let candidates
  if (options?.ordered === true) {
    // 自动服丹沿用统一方针排序；去重后不再按重点/ID 重排。
    const members = new Map(state.disciples.members.map(member => [member.id, member]))
    const seen = new Set()
    candidates = []
    for (const id of ids) {
      if (seen.has(id)) continue
      seen.add(id)
      const member = members.get(id)
      if (member) candidates.push(member)
    }
  } else {
    const selected = new Set(ids)
    candidates = state.disciples.members.filter(member => selected.has(member.id))
      .sort((a, b) => Number(b.focus === true) - Number(a.focus === true) || a.id - b.id)
  }
  const byValueDesc = [...items].sort((a, b) => values.get(b.id) - values.get(a.id) || order.get(a.id) - order.get(b.id))
  const byValueAsc = [...items].sort((a, b) => values.get(a.id) - values.get(b.id) || order.get(a.id) - order.get(b.id))
  const fitEpsilon = Number.isFinite(options?.epsilon) && options.epsilon > 0 ? options.epsilon : 1e-9
  for (const member of candidates) {
    const required = cultivationRequired(member.realm)
    let remaining = required - member.cultivation
    if (member.realm > state.realm || remaining <= 0) continue
    const oldPending = Number.isFinite(member.pendingPill) ? Math.max(0, member.pendingPill) : 0
    let pending = oldPending, quantity = 0, gain = 0, overflow = 0, used = 0
    const consumed = new Map()
    for (let pass = 0; pass < 32 && remaining > 1e-9; pass++) {
      let chosen = null
      // 1) 从大到小：只要有可用库存，就按不溢出的完整份数尽量批量补入。
      for (const item of byValueDesc) {
        const value = values.get(item.id), usable = available.get(item.id)
        if (usable.lt(money(1)) || value > remaining + 1e-9) continue
        const fit = Math.floor(remaining / value + fitEpsilon)
        if (fit <= 0) continue
        const full = usable.gt(money(fit)) ? fit : usable.toNumber()
        if (full > 0) { chosen = { item, value, quantity: full }; break }
      }
      // 2) 剩余不足一份能补全：选能补足且溢出最小的一份；同效按配置顺序。
      if (!chosen) {
        const cover = byValueAsc.find(item => available.get(item.id).gte(money(1)) && values.get(item.id) >= remaining - 1e-9)
        if (cover) chosen = { item: cover, value: values.get(cover.id), quantity: 1 }
      }
      // 无可补足项时，步骤 1 已按完整份数把可用库存尽量部分补入（份数不足则有多少用多少）。
      if (!chosen) break
      const totalValue = chosen.quantity * chosen.value
      const addGain = Math.min(remaining, totalValue)
      const addOverflow = Math.max(0, totalValue - remaining)
      const newRetained = member.realm < 9 ? addOverflow * result.retentionRatio : 0
      pending = Math.max(pending, newRetained)
      remaining -= addGain
      quantity += chosen.quantity; gain += addGain; overflow += addOverflow; used++
      available.set(chosen.item.id, available.get(chosen.item.id).minus(chosen.quantity))
      consumed.set(chosen.item.id, (consumed.get(chosen.item.id) || 0) + chosen.quantity)
    }
    if (!used) continue
    result.allocations.push({ id: member.id, quantity, gain, overflow, oldPending, pending, addedRetention: Math.max(0, pending - oldPending),
      items: [...consumed].map(([itemId, count]) => ({ itemId, quantity: count })) })
    result.quantity += quantity; result.gain += gain; result.overflow += overflow
    result.retained += Math.max(0, pending - oldPending)
    if (overflow > 0 && member.realm === 9 && result.retentionRatio > 0) result.carryBlocked = true
  }
  result.applied = result.allocations.length
  if (!result.applied) result.reason = '所选弟子已修满、超过宗门境界或库存不足'
  else if (result.carryBlocked) result.reason = '大乘弟子突破后已至渡劫，溢出药力无法留存'
  return result
}

/** 自动选丹结算：预览与支付使用同一份分配计划（options 原样传入，保证预算口径一致）。 */
export function feedDisciplesAuto(state, derived, ids, options = {}) {
  return withResourceAction(state, { type: 'feedDisciplesAuto', id: null }, () => {
    const plan = discipleCultivationAutoPreview(state, derived, ids, options)
    if (!plan.applied) return plan
    const costs = {}
    for (const allocation of plan.allocations) for (const entry of allocation.items) {
      costs[entry.itemId] = money(costs[entry.itemId] ?? ZERO).plus(entry.quantity)
    }
    payCost(state, costs)
    const members = new Map(state.disciples.members.map(member => [member.id, member]))
    for (const entry of plan.allocations) {
      const member = members.get(entry.id)
      if (!member) continue
      const before = member.cultivation
      member.cultivation = Math.min(cultivationRequired(member.realm), before + entry.gain)
      member.lifetimeCultivation = Math.min(Number.MAX_SAFE_INTEGER, (member.lifetimeCultivation || 0) + member.cultivation - before)
      if (entry.pending > (Number(member.pendingPill) || 0)) member.pendingPill = entry.pending
      updatePeakProgress(member)
    }
    recompute(state, derived)
    return plan
  })
}

/** 单人服丹也使用同一套结算。 */
export function useCultivationItem(state, derived, id, resource = 'beastEssencePill') {
  return feedDisciples(state, derived, [id], resource, 1).applied > 0
}
