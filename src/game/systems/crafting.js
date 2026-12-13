import { recordWorldBatchWork } from './worldRules'
import { withResourceAction } from '../resourceObservation'
import { atLeast } from '../numbers'
import { MONEY_INFINITY, ONE, ZERO, floorMoney, money, moneyAvailable, moneyMax, moneyMin, moneyToCount } from '../decimal'
import { maxCraftable, maxCraftableMoney, materialCopiesMoney, activeAutoRecipes, isProcessingCraft, EPS, autoCraftReserve, craftTarget, craftCoolingBudget, timedCraftQuote, clickGain, craftYield } from './craftingRules'
import { CRAFT_MAP, CRAFTS, autoCraftTime, craftCost } from '@/data/crafts'
import { RECIPE_STATIONS, PROCESSING_STATION_MAP, processingModeUnlocked } from '@/data/industry'
import { recompute } from './economy'
import { addResource, isCraftUnlocked, clamp, payCost, pushLog } from './core'
import { CONFIG } from '@/data/config'
import { termCrossings } from '@/data/calendar'
import { RESOURCE_MAP } from '@/data/resources'
import { fmtAmount } from '../format'

/**
 * 按比例立即制作一批，自动加工继续按工位与节拍结算。
 * 界面上的「¼料 / ½料 / 全部」就是它（全部 = frac 1）。份数与返回产量都是 Decimal。
 */
export function craftBatch(state, derived, recipeId, frac = 1) {
  if (!Number.isFinite(frac) || frac <= 0 || frac > 1) return ZERO
  // 份数是金额：按比例取整只在金额域做，不用安全整数封顶。
  const n = floorMoney(maxCraftableMoney(state, derived, recipeId).times(frac))
  if (!n.gt(0)) return ZERO
  return craft(state, derived, recipeId, { times: n })
}

/** 旧版订单兼容入口；当前玩家与模拟的手动制作通过 craft 即时结算。 */
export function requestCraft(state, derived, recipeId, times = 1) {
  if (!Number.isSafeInteger(times) || times <= 0 || !Object.hasOwn(CRAFT_MAP, recipeId)) return 0
  if (!derived.industrial || !RECIPE_STATIONS[recipeId]) return craft(state, derived, recipeId, { times })
  const available = maxCraftable(state, derived, recipeId)
  const current = state.craftOrders?.[recipeId]?.remaining || 0
  const count = Math.max(0, Math.min(times, available - current, CONFIG.CRAFT_ORDER_CAP - current))
  if (!count) return 0
  state.craftOrders ||= {}
  state.craftOrders[recipeId] = { remaining: current + count, paused: state.craftOrders[recipeId]?.paused === true }
  recompute(state, derived)
  return count
}

export function manageCraftOrder(state, derived, recipeId, action) {
  if (!Object.hasOwn(CRAFT_MAP, recipeId) || !state.craftOrders?.[recipeId]) return false
  if (action === 'cancel') delete state.craftOrders[recipeId]
  else if (action === 'pause' || action === 'resume') state.craftOrders[recipeId].paused = action === 'pause'
  else return false
  recompute(state, derived)
  return true
}

/**
 * 制作产出直接入库，小数不再留待凑整；兼容旧运行状态中尚未入库的余量。
 * 产出份数是金额，不在这里转安全整数；次数统计仍是 Number，单独按上限累加。
 */
export function addCraftGain(state, derived, recipe, gain, copies = ONE) {
  return withResourceAction(state, { type: 'addCraftGain', id: recipe.id, copies: copies.toString(), offered: gain.toString() }, () => {
    const acc = (state.craftProgress[recipe.id] ?? ZERO).plus(gain)
    delete state.craftProgress[recipe.id]
    let made = ZERO
    if (acc.gt(0)) {
      made = addResource(state, recipe.out, acc, derived.max[recipe.out] ?? MONEY_INFINITY)
      state.stats.crafted[recipe.out] = (state.stats.crafted[recipe.out] ?? ZERO).plus(acc)
    }
    state.stats.craftCount = Math.min(Number.MAX_SAFE_INTEGER,
      (state.stats.craftCount || 0) + moneyToCount(copies))
    return made

  })
}

export function setProcessingMode(state, derived, stationId, mode) {
  if (!Object.hasOwn(PROCESSING_STATION_MAP, stationId) || !processingModeUnlocked(state, mode)) return false
  state.settings.processingModes ||= {}
  state.settings.processingModes[stationId] = mode
  recompute(state, derived)
  return true
}

function settleTimedCraft(state, derived, lane, cooling, periods) {
  const { recipe, timer, step } = lane
  const quote = timedCraftQuote(state, derived, recipe, cooling, periods)
  if (!quote.copies.gt(0)) return false

  return withResourceAction(state, { type: 'timedCraft', id: recipe.id }, () => {
    if (quote.fuelCost.gt(0)) {
      quote.materials[quote.fuel] = (quote.materials[quote.fuel] ?? ZERO).plus(quote.fuelCost)
    }
    payCost(state, quote.materials)
    addCraftGain(state, derived, recipe, quote.yieldPerCopy.times(quote.copies), quote.copies)
    const copies = moneyToCount(quote.copies)
    timer.made = Math.min(Number.MAX_SAFE_INTEGER, timer.made + copies)
    if (quote.order) {
      quote.order.remaining -= copies
      if (quote.order.remaining <= 0) delete state.craftOrders[recipe.id]
    }
    recordWorldBatchWork(state, recipe.id, quote.triggered * step, quote.coolingBatches * step)
    return true
  })
}

/**
 * 自动配方保存下次执行前的剩余秒数，整批报价和扣款均发生在到期时。
 * 长离线沿用段首近似，将同配方本段触发合并为一次报价和结算。
 */
export function runAutoCraft(state, derived, dt, { aggregate = false, stats } = {}) {
  if (!Number.isFinite(dt) || dt <= 0) return false
  const lanes = activeAutoRecipes(state, derived).map(recipe => {
    const step = autoCraftTime(recipe, derived)
    const timer = state.craftTimers[recipe.id] ||= { wait: step, made: 0 }
    return { recipe, timer, step, due: Math.min(step, timer.wait ?? step) }
  })
  let made = false
  if (aggregate) {
    const cooling = craftCoolingBudget(derived)
    const dueLanes = lanes.filter(lane => lane.due <= dt + EPS).sort((a, b) => a.due - b.due)
    for (const lane of dueLanes) {
      const periods = Math.floor((dt - lane.due + EPS) / lane.step) + 1
      made = settleTimedCraft(state, derived, lane, cooling, periods) || made
      lane.due += periods * lane.step
    }
    if (stats && dueLanes.length) stats.industryRounds++
  } else {
    let due = Math.min(...lanes.map(lane => lane.due))
    while (due <= dt + EPS) {
      const cooling = craftCoolingBudget(derived)
      for (const lane of lanes) {
        if (lane.due > due + EPS) continue
        if (isProcessingCraft(state, derived, lane.recipe.id)) {
          made = settleTimedCraft(state, derived, lane, cooling, 1) || made
          lane.due += lane.step
        } else lane.due = Infinity
      }
      due = Math.min(...lanes.map(lane => lane.due))
    }
  }
  for (const lane of lanes) {
    lane.timer.wait = Number.isFinite(lane.due) ? Math.max(0, lane.due - dt) : lane.step
  }
  return made
}

/**
 * 《凝灵诀》：每逢节气，若灵气满仓，把仓内一定比例（AUTO_CONDENSE_RATIO）的灵气
 * 一次凝成灵液；需先掌握《凝气化液》，仓库没满时不动手，不要求整节气收支累计。
 * 由 tick 的历法推进在节气变化的那一刻调用（离线模拟同样逐步过 tick，所以离线也照做）。
 * 与《心有灵犀》的常驻自动制作互不冲突：那是照节奏一直做，这只在节气收盈余。
 */
export function runAutoCondense(state, derived) {
  return withResourceAction(state, { type: 'runAutoCondense', id: null }, () => {
    if (!derived.autoCondenseLiquidUnlocked || !state.settings.autoCraftOn) return false
    const qiMax = derived.max.qi ?? MONEY_INFINITY
    const qi = state.resources.qi ?? ZERO
    if (!atLeast(qi, qiMax)) return false
    const ratio = clamp(CONFIG.AUTO_CONDENSE_RATIO, 0, 1)
    const recipe = CRAFT_MAP.condenseLiquid
    if (!isCraftUnlocked(state, recipe)) return false
    const cost = craftCost(derived, recipe)
    const qiCost = cost.qi ?? ONE
    if (!qiCost.gt(0)) return false
    // 一次触发最多凝多少份：仓内比例 ÷ 单份灵气，金额域向下取整。
    // 纯公式结算，不逐份循环 —— 大额超仓库存不能把浏览器卡住。
    let copies = moneyMax(ZERO, qi.times(ratio).div(qiCost)).floor()
    if (!copies.gt(0)) return false
    // 每份的完整代价按可用库存（扣除保留量）封顶，与旧版逐份检查的口径一致。
    for (const [res, amount] of Object.entries(cost)) {
      if (!amount.gt(0)) continue
      copies = moneyMin(copies, moneyMax(ZERO, moneyAvailable(state.resources[res] ?? ZERO,
        autoCraftReserve(state, derived, res)).div(amount).floor()))
    }
    if (!copies.gt(0)) return false
    // 库存目标与成品仓容交给共享结算的 cap；count 是金额，用 Decimal 明确判断成功。
    const target = craftTarget(state, derived, recipe.id)
    const cap = target.gt(0) ? moneyMin(target, derived.max[recipe.out] ?? MONEY_INFINITY)
      : (derived.max[recipe.out] ?? MONEY_INFINITY)
    const { count } = settleCraftCopies(state, derived, recipe, copies, cap)
    if (!count.gt(0)) return false
    recompute(state, derived)
    return true

  })
}

/**
 * 《凝灵诀》的离线批量估算（有界近似）。
 *
 * 触发次数直接用历法差算出，不逐节气、更不逐份执行：每次触发都把仓内固定比例的灵气
 * 凝成灵液，所以「本段可凝份数」由两件事封顶 ——
 *   1. 本段跨过的节气数（triggers）；
 *   2. 现有灵气 + 段内净产能够支撑几次「满仓凝一次」（heads / 每次掉的灵气）。
 * 仍然只在**能满仓**时才动手（heads 不足一仓则不动）。实际扣料、出货与仓储截断交给
 * settleCraftCopies，与普通凝液配方共享同一份材料预算，并遵守解锁、总开关、保留量与目标。
 */
export function runAutoCondenseBatch(state, derived, dayFrom, dayTo, dt) {
  return withResourceAction(state, { type: 'runAutoCondenseBatch', id: null }, () => {
    if (!derived.autoCondenseLiquidUnlocked || !state.settings.autoCraftOn) return false
    const triggers = termCrossings(dayFrom, dayTo)
    if (triggers <= 0) return false
    const recipe = CRAFT_MAP.condenseLiquid
    if (!isCraftUnlocked(state, recipe)) return false
    const cost = craftCost(derived, recipe)
    const qiCost = cost.qi ?? ZERO
    const cap = derived.max.qi ?? ZERO
    if (!qiCost.gt(0) || !cap.gt(0)) return false
    const ratio = clamp(CONFIG.AUTO_CONDENSE_RATIO, 0, 1)
    // 份数是金额：每次触发能凝多少份由满仓比例决定，与节气数相乘后仍不转 Number。
    const perTrigger = moneyMax(ZERO, cap.times(ratio).div(qiCost)).floor()
    if (!perTrigger.gt(0)) return false
    const netRate = (derived.rates.qi ?? ZERO).plus(derived.expense?.qi ?? ZERO)
    const heads = moneyMax(ZERO, (state.resources.qi ?? ZERO).plus(moneyMax(ZERO, netRate).times(dt)))
    if (heads.lt(cap)) return false // 段内到不了满仓，凝灵诀不动手
    const sustainable = moneyMax(ZERO, heads.div(qiCost.times(perTrigger))).floor()
    let copies = perTrigger.times(moneyMin(money(triggers), sustainable))
    if (!copies.gt(0)) return false
    const target = craftTarget(state, derived, recipe.id)
    if (target.gt(0) && (state.resources[recipe.out] ?? ZERO).gte(target)) return false
    const capOut = target.gt(0) ? moneyMin(target, derived.max[recipe.out] ?? MONEY_INFINITY)
      : (derived.max[recipe.out] ?? MONEY_INFINITY)
    for (const [res, amount] of Object.entries(cost)) {
      if (amount.gt(0)) {
        copies = moneyMin(copies, moneyAvailable(state.resources[res] ?? ZERO,
          autoCraftReserve(state, derived, res)).div(amount).floor())
      }
    }
    if (!copies.gt(0)) return false
    return settleCraftCopies(state, derived, recipe, copies, capOut).count.gt(0)

  })
}

export function setCraftTarget(state, derived, recipeId, value) {
  return withResourceAction(state, { type: 'setCraftTarget', id: recipeId, value }, () => {
    if (!derived.craftTargetsUnlocked || !CRAFT_MAP[recipeId]) return false
    // 库存目标是金额（整数库存），不是循环次数：字符串直接按金额域解析，不先转 Number、
    // 也不套安全整数上限。非法值 / 负数 / 非有限值拒绝，不污染旧目标。
    let target
    try { target = money(value) } catch { return false }
    if (!target.isFinite() || target.isNegative()) return false
    state.craftTargets ||= {}
    state.craftTargets[recipeId] = target
    return true

  })
}

/** 执行一次「吸取天地灵气」，返回这次吸到多少（金额） */
export function drawQi(state, derived) {
  return withResourceAction(state, { type: 'drawQi', id: null }, () => {
    const gain = clickGain(state, derived)
    addResource(state, 'qi', gain, derived.max.qi ?? MONEY_INFINITY)
    state.stats.clicks = (state.stats.clicks || 0) + 1
    return gain

  })
}

/**
 * 手动加工与节气凝液共用整批结算；节气凝液可指定库存目标作为上限。
 * 份数（times/count）是**金额**：纯公式结算，不逐份循环，也不截成安全整数。
 */
export function settleCraftCopies(state, derived, recipe, times, cap = derived.max[recipe.out] ?? MONEY_INFINITY) {
  return withResourceAction(state, { type: 'settleCraftCopies', id: recipe.id }, () => {
    const empty = { made: ZERO, count: ZERO }
    let want
    try { want = money(times) } catch { return empty }
    if (!want.isFinite() || !want.gt(0)) return empty
    const have = state.resources[recipe.out] ?? ZERO
    const gain = craftYield(derived, recipe)
    const progress = state.craftProgress[recipe.id] ?? ZERO
    const limit = money(cap)
    if (!have.isFinite() || !limit.gt(have) || have.gte(limit) ||
        !gain.isFinite() || gain.lte(0) || !progress.isFinite()) return empty
    // 制作批次数仍取整，产出允许小数；最后一批超出仓容的部分按实际容量截断。
    const roomCopies = moneyMax(ZERO, limit.minus(have).minus(progress).div(gain).ceil())
    const count = moneyMin(floorMoney(want), materialCopiesMoney(state, derived, recipe), roomCopies)
    if (!count.isFinite() || !count.gt(0)) return empty
    payCost(state, craftCost(derived, recipe), count)
    const made = addCraftGain(state, derived, recipe, gain.times(count), count)
    return { made, count }

  })
}

export function craft(state, derived, recipeId, { silent = false, times = 1 } = {}) {
  return withResourceAction(state, { type: 'craft', id: recipeId }, () => {
    const recipe = CRAFTS.find((c) => c.id === recipeId)
    if (!recipe || !isCraftUnlocked(state, recipe)) return ZERO
    const { made } = settleCraftCopies(state, derived, recipe, times)
    if (made.gt(0)) {
      if (!silent) {
        pushLog(
          state,
          `${recipe.name}：得到 ${RESOURCE_MAP[recipe.out].name} ×${fmtAmount(made)}`,
          'good',
        )
      }
      recompute(state, derived)
    }
    return made

  })
}

/** 批量切换全部已解锁配方，不受界面筛选影响，总开关保持不变。 */
export function setAllAutoCraft(state, derived, enabled) {
  return withResourceAction(state, { type: 'setAllAutoCraft', id: null }, () => {
    if (enabled && !derived.autoCraftUnlocked) return false
    if (enabled) {
      for (const recipe of CRAFTS) {
        if (!recipe.manualOnly && isCraftUnlocked(state, recipe)) state.autoCraft[recipe.id] = true
      }
    } else {
      for (const id of Object.keys(state.autoCraft)) state.autoCraft[id] = false
    }
    pushLog(state, enabled ? '全部已解锁配方自动制作已开启' : '全部自动制作已取消', 'info')
    return true

  })
}

export function toggleAutoCraft(state, derived, recipeId) {
  return withResourceAction(state, { type: 'toggleAutoCraft', id: recipeId }, () => {
    if (!derived.autoCraftUnlocked || CRAFT_MAP[recipeId]?.manualOnly) return false
    state.autoCraft[recipeId] = !state.autoCraft[recipeId]
    pushLog(
      state,
      `${CRAFTS.find((c) => c.id === recipeId)?.name || recipeId} 自动制作已${
        state.autoCraft[recipeId] ? '开启' : '关闭'
      }`,
      'info',
    )
    return state.autoCraft[recipeId]

  })
}
