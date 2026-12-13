import { PROCESSING_STATION_MAP, RECIPE_STATIONS, PROCESSING_MODES, PROCESSING_MODE_ORDER, processingModeUnlocked } from '@/data/industry'
import { CRAFTS, craftCost, CRAFT_MAP, autoCraftTime, craftTime } from '@/data/crafts'
import { atLeast } from '../numbers'
import { MONEY_INFINITY, ONE, ZERO, money, moneyAvailable, moneyMax, moneyMin, moneySum, moneyToCount, moneyToNumber } from '../decimal'
import { isCraftUnlocked, canAfford, clamp, countOf } from './core'
import { resourceName } from '@/data/resources'
import { BUILDING_MAP } from '@/data/buildings'
import { CONFIG } from '@/data/config'

export const EPS = 1e-9

/** 制作增产随设施和专业技艺叠加，不对加工品设置统一上限。产出数量是金额。 */
export function craftYield(derived, recipe) {
  const amount = money(recipe.amount)
  if (recipe.fixedYield) return amount
  const bonus = (derived.craftBonus || 0) + (derived.craftBonusByResource?.[recipe.out] || 0)
  return amount.times(ONE.plus(bonus))
}

/**
 * 按当前材料还能做几份（金额域，Decimal，向下取整）。
 * 这是无界的经济数量：材料够就被材料封顶，不能用安全整数截断。
 */
export function materialCopiesMoney(state, derived, recipe) {
  let byMaterial = null
  for (const [res, cost] of Object.entries(craftCost(derived, recipe))) {
    const need = money(cost)
    const have = state.resources[res] ?? ZERO
    if (need.isNegative() || !need.isFinite() || !have.isFinite()) return ZERO
    if (need.gt(0)) {
      const copies = have.div(need).floor()
      byMaterial = byMaterial === null ? copies : moneyMin(byMaterial, copies)
    }
  }
  return byMaterial === null ? ZERO : moneyMax(ZERO, byMaterial)
}

/** 材料可做份数（Number 计数）：只给循环上限、订单与界面展示；公式份数请用 materialCopiesMoney。 */
export function materialCopies(state, derived, recipe) {
  return moneyToCount(materialCopiesMoney(state, derived, recipe))
}

/**
 * 按当前材料与仓储余量，这个配方最多还能做几份（金额域，Decimal）。
 * 手动「¼料 / ½料 / 全部」与批量结算都从这里取完整份数。
 */
export function maxCraftableMoney(state, derived, recipeId) {
  const recipe = CRAFT_MAP[recipeId]
  if (!recipe || !isCraftUnlocked(state, recipe)) return ZERO
  const amount = money(recipe.amount)
  if (!amount.gt(0) || !amount.isFinite()) return ZERO
  const cap = derived.max[recipe.out] ?? MONEY_INFINITY
  const have = state.resources[recipe.out] ?? ZERO
  if (!cap.gt(have)) return ZERO
  const room = cap.minus(have).div(amount).floor()
  return moneyMax(ZERO, moneyMin(materialCopiesMoney(state, derived, recipe), room))
}

/** 最多还能做几份（Number 计数）：界面与循环使用，超出安全整数只影响展示。 */
export function maxCraftable(state, derived, recipeId) {
  return moneyToCount(maxCraftableMoney(state, derived, recipeId))
}

export function hasCraftOrder(state, derived, recipeId) {
  const order = state.craftOrders?.[recipeId]
  return !!(derived.industrial && RECIPE_STATIONS[recipeId] && order?.remaining > 0 && !order.paused && isCraftUnlocked(state, CRAFT_MAP[recipeId]))
}

export function isProcessingCraft(state, derived, recipeId) {
  return hasCraftOrder(state, derived, recipeId) || isAutoCrafting(state, derived, recipeId)
}

/** 这个配方现在是否在自动制作（常驻：每 time 秒一份） */
export function isAutoCrafting(state, derived, recipeId) {
  return !!(
    derived.autoCraftUnlocked &&
    state.settings.autoCraftOn &&
    state.autoCraft[recipeId] &&
    CRAFT_MAP[recipeId] &&
    !CRAFT_MAP[recipeId].manualOnly
    && isCraftUnlocked(state, CRAFT_MAP[recipeId])
  )
}

/** 同刻先处理优先配方，其余沿用配方表顺序。 */
export function activeAutoRecipes(state, derived) {
  const recipes = CRAFTS.filter(recipe => isProcessingCraft(state, derived, recipe.id))
  const priority = recipes.findIndex(recipe => recipe.id === state.settings.autoCraftPriority)
  if (priority > 0) recipes.unshift(...recipes.splice(priority, 1))
  return recipes
}

export function craftCoolingBudget(derived) {
  return { remaining: derived.processingCoolingCapacity || 0, used: {} }
}

/** 报价与实际扣料共用。长离线只允许在整段预算内合并已到期的批次。 */
export function timedCraftQuote(state, derived, recipe, cooling, periods = 1) {
  const station = RECIPE_STATIONS[recipe.id]
  const selected = state.settings.processingModes?.[station]
  const requested = processingModeUnlocked(state, selected) ? selected : 'normal'
  const order = hasCraftOrder(state, derived, recipe.id) ? state.craftOrders[recipe.id] : null
  const target = order ? ZERO : craftTarget(state, derived, recipe.id)
  const unit = craftCost(derived, recipe)
  const yieldPerCopy = craftYield(derived, recipe)
  const have = state.resources[recipe.out] ?? ZERO
  const max = derived.max[recipe.out] ?? MONEY_INFINITY
  const cap = target.gt(0) ? moneyMin(target, max) : max
  const available = res => moneyMax(ZERO, (state.resources[res] ?? ZERO).minus(autoCraftReserve(state, derived, res)))
  let limit = yieldPerCopy.gt(0) ? cap.minus(have).div(yieldPerCopy).floor() : ZERO
  if (order) limit = moneyMin(limit, order.remaining)
  let reason = target.gt(0) && target.lte(max)
    ? have.gte(target) ? '目标已达 · 暂停' : '库存目标余量不足一份'
    : '成品仓位不足一份'
  for (const [res, cost] of Object.entries(unit)) {
    if (!cost.gt(0)) continue
    const copies = available(res).div(cost).floor()
    if (copies.lt(limit)) {
      limit = copies
      reason = (state.resources[res] ?? ZERO).lt(cost) ? '缺' + resourceName(res) : '保留' + resourceName(res)
    }
  }

  const common = { station, name: PROCESSING_STATION_MAP[station]?.name, requested, target, order, yieldPerCopy }
  if (limit.lt(1)) return { ...common, mode: 'normal', batch: 1, copies: ZERO, materials: {}, fuelCost: ZERO, reason }
  const freeCooling = cooling.used[station] || 0
  const discount = Math.min(1, Math.max(0, derived.processingFuelDiscount?.[station] || 0))
  const coolingDiscount = station === 'condensation' ? derived.condensationCoolingDiscount || 0 : 0
  const modes = PROCESSING_MODE_ORDER.slice(PROCESSING_MODE_ORDER.indexOf(requested))
  reason = ''
  for (const mode of modes) {
    if (!processingModeUnlocked(state, mode)) continue
    const { batch, fuel, rate, cooling: points } = PROCESSING_MODES[mode]
    let copies = moneyMin(limit, periods * batch)
    let triggered = moneyToCount(copies.div(batch).ceil())
    let boosted = batch > 1 ? triggered - Number(copies.mod(batch).eq(1)) : 0
    let fuelCost = ZERO
    const coolingNeeded = points * (1 - coolingDiscount)
    const extra = Math.max(0, coolingNeeded - freeCooling)
    const needsDiscount = points > freeCooling + cooling.remaining + EPS
    if (boosted > 0) {
      if (extra > cooling.remaining + EPS) {
        reason ||= '冷却不足'
        continue
      }

      const power = money(rate).times(craftTime(recipe, derived)).times(ONE.minus(discount))
      const baseFuel = unit[fuel] ?? ZERO
      fuelCost = copies.minus(triggered).times(power)
      const stock = available(fuel)
      if (fuelCost.plus(baseFuel.times(copies)).gt(stock)) {
        reason ||= '动力不足'
        if (periods === 1) continue
        // 长离线先结算可支付的完整加速批，再用剩余触发和库存按 1× 补货。
        const fullCost = baseFuel.times(batch).plus(power.times(batch - 1))
        boosted = moneyToCount(moneyMin(copies.div(batch).floor(), stock.div(fullCost).floor()))
        if (!boosted) continue
        const boostedCopies = money(boosted * batch)
        fuelCost = power.times(boosted * (batch - 1))
        let normal = moneyMin(limit.minus(boostedCopies), periods - boosted)
        if (baseFuel.gt(0)) {
          normal = moneyMin(normal, stock.minus(fuelCost).div(baseFuel).floor().minus(boostedCopies))
        }
        copies = boostedCopies.plus(normal)
        triggered = boosted + moneyToCount(normal)
      }
      cooling.remaining = Math.max(0, cooling.remaining - extra)
      cooling.used[station] = Math.max(freeCooling, coolingNeeded)
    }
    const materials = Object.fromEntries(Object.entries(unit).map(([res, cost]) => [res, cost.times(copies)]))
    return { ...common, mode, batch, copies, materials, fuel, fuelCost, triggered, cooling: boosted ? coolingNeeded : 0,
      coolingBatches: needsDiscount ? boosted : 0, reason }
  }
}

export function processingPlan(state, derived) {
  const cooling = craftCoolingBudget(derived)
  return Object.fromEntries(activeAutoRecipes(state, derived)
    .map(recipe => [recipe.id, timedCraftQuote(state, derived, recipe, cooling)]))
}

/** 自动加工界面展示下一批等待时间、可成交份数和估算流量。 */
export function autoCraftStatus(state, derived, recipeId, plan = processingPlan(state, derived)) {
  const recipe = CRAFT_MAP[recipeId]
  const timer = state.craftTimers?.[recipeId]
  const step = autoCraftTime(recipe, derived)
  const quote = plan[recipeId]
  const on = !!quote
  const perMinute = on ? 60 / step * moneyToCount(quote.copies) : 0
  const cost = recipe ? craftCost(derived, recipe) : {}
  const protectedInputs = quote?.reason.startsWith('保留') ? Object.entries(cost).map(([res, needed]) => {
    const have = state.resources[res] ?? ZERO
    const reserve = autoCraftReserve(state, derived, res)
    return { res, have, cost: needed, reserve, available: moneyMax(ZERO, have.minus(reserve)),
      deficit: moneyMax(ZERO, needed.plus(reserve).minus(have)) }
  }).filter(input => input.deficit.gt(0) && input.have.gte(input.cost)) : []
  return {
    on, step, wait: on ? Math.min(step, timer?.wait ?? step) : 0,
    made: timer?.made || 0,
    orderRemaining: state.craftOrders?.[recipeId]?.remaining || 0,
    orderPaused: state.craftOrders?.[recipeId]?.paused === true,
    canMake: maxCraftable(state, derived, recipeId),
    ready: quote?.copies.gt(0) ?? false,
    target: craftTarget(state, derived, recipeId),
    cost,
    perMinute,
    outputPerMinute: quote ? quote.yieldPerCopy.times(perMinute) : ZERO,
    protectedInputs,
    line: quote?.station ? quote : null,
    reason: quote?.reason || '可运行',
  }
}

export function canAutoCraft(state, derived, recipe) {
  if (!isCraftUnlocked(state, recipe)) return false
  const target = craftTarget(state, derived, recipe.id)
  if (target.gt(0) && (state.resources[recipe.out] ?? ZERO).gte(target)) return false
  if (!canAfford(state, craftCost(derived, recipe))) return false
  if (!derived.autoCraftUnlocked) return true
  return Object.entries(craftCost(derived, recipe)).every(([res, cost]) =>
    atLeast(moneyAvailable(state.resources[res] ?? ZERO, cost), autoCraftReserve(state, derived, res)),
  )
}

/**
 * 材料 / 成品的保留量（金额）：比例保留按仓容折算，另有逐项定额保留。
 * 自动制作与凝灵诀都未解锁时没有保留量。
 */
export function autoCraftReserve(state, derived, res) {
  if (!derived.autoCraftUnlocked && !derived.autoCondenseLiquidUnlocked) return ZERO
  const reserve = clamp(Number(state.settings.craftReservePercent) || 0, 0, 90) / 100
  const cap = derived.max[res] ?? ZERO
  const byPercent = derived.daoAutomation && cap.isFinite() ? cap.times(reserve) : ZERO
  return moneyMax(byPercent, state.settings.craftReserves?.[res] ?? ZERO)
}

/** 库存目标是成品数量（金额，允许小数）：0 表示不限，消费成品后自动补回。 */
export function craftTarget(state, derived, recipeId) {
  if (!derived.craftTargetsUnlocked) return ZERO
  const value = money(state.craftTargets?.[recipeId] ?? ZERO)
  return moneyMax(ZERO, value)
}

/** 界面统一使用此收支快照；不改变 tick 的实际扣料与口粮判断。 */
export function resourceFlow(derived, resId) {
  const expenseItems = [
    ...(derived.expenseSources[resId] || []),
    ...(derived.autoCraftDrain?.[resId] || []),
  ]
  const income = (derived.rates[resId] ?? ZERO).plus(derived.worldFlow?.rates?.[resId] || ZERO)
  // 减耗是正向抵扣项，先合并所有出项再取负，不能逐项截掉抵扣。
  const expense = moneyMax(ZERO, moneySum(expenseItems.map(item => item.value)).negated())
  return { income, expense, net: income.minus(expense), expenseItems }
}

/** 当前节拍下的投入缺口与库存缓冲；不是未来产能承诺。缺口是金额，缓冲时长转 Number。 */
export function processingBottleneck(state, derived, recipeId, plan = processingPlan(state, derived), status = autoCraftStatus(state, derived, recipeId, plan)) {
  const recipe = CRAFT_MAP[recipeId]
  if (!recipe) return { reason: '', inputs: [] }
  const inputs = Object.keys(craftCost(derived, recipe)).map(res => {
    const flow = resourceFlow(derived, res)
    const deficit = moneyMax(ZERO, flow.net.negated())
    const usable = moneyMax(ZERO, moneyAvailable(state.resources[res] ?? ZERO, autoCraftReserve(state, derived, res)))
    return { res, deficit, seconds: deficit.gt(0) ? moneyToNumber(usable.div(deficit)) : Infinity }
  }).filter(input => input.deficit.gt(EPS))
  const reason = !status.on ? '待启用自动' : !status.ready || status.line?.reason ? status.reason
    : inputs.length ? '上游供料不足，正在消耗库存' : '按当前批量运行'
  return { reason, inputs }
}

/**
 * 当前可运行的自动配方按节拍估算耗料，暂停配方不计入。
 * 供界面净额和趋势展示，不并入 expense，避免按份制作与持续费用双扣。
 */
export function computeAutoCraftDrain(state, derived) {
  const drain = {}
  const plan = processingPlan(state, derived)
  for (const [id, quote] of Object.entries(plan)) {
    if (!quote.copies.gt(0)) continue
    const recipe = CRAFT_MAP[id]
    const interval = autoCraftTime(recipe, derived)
    for (const [res, amount] of Object.entries(quote.materials)) {
      drain[res] ||= []
      drain[res].push({ kind: 'autoCraft', id, label: '加工·' + recipe.name, count: 0, value: amount.div(interval).negated() })
    }
    if (quote.fuelCost.gt(0)) {
      drain[quote.fuel] ||= []
      drain[quote.fuel].push({ kind: 'autoCraft', id, label: '动力·' + recipe.name, count: 0, value: quote.fuelCost.div(interval).negated() })
    }
  }
  return drain
}

/**
 * 手动「吸取天地灵气」：开局什么都没有时唯一的灵气来源。
 * 基础值之上，每座已建聚灵阵按其每秒基础产出（与建筑数据同源）线性叠加点击收益；
 * 不乘全局倍率。金额为 Decimal。
 */
export function clickGain(state, derived) {
  void derived
  const fields = countOf(state, 'spiritField')
  const perField = BUILDING_MAP.spiritField.effects.prod.qi
  return money(CONFIG.CLICK_QI_BASE).plus(money(perField).times(fields))
}
