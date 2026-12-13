import { CRAFT_MAP, autoCraftTime, craftTime, craftCost } from '../src/data/crafts.js'
import { PROCESSING_STATIONS, RECIPE_STATIONS } from '../src/data/industry.js'
import { UPGRADE_MAP } from '../src/data/upgrades.js'
import { createInitialState, normalizeState, resetForReincarnation } from '../src/game/state.js'
import * as Engine from './engine-fixture.mjs'

export function runIndustryChecks(E = Engine,
  ok = (name, valid, extra = '') => { if (!valid) throw new Error(`${name} ${extra}`); console.log(`✓ ${name}`) },
  // 独立入口（tools/industry-scenarios.mjs）用的默认 close：金额走 Decimal 精确差值，容差不变。
  close = (a, b) => (E.isMoney(a) || E.isMoney(b)
    ? E.money(a).minus(E.money(b)).abs().lt(1e-6)
    : Math.abs(a - b) < 1e-6),
  newGame = () => ({ state: createInitialState(), derived: E.createDerived() })) {
  /** 数据表里的费用字面值仍是 Number；写回 state 的金额字段前统一构造成 Decimal。 */
  const asMoney = cost => Object.fromEntries(Object.entries(cost).map(([id, amount]) => [id, E.money(amount)]))
  const setup = () => {
    const game = newGame(), s = game.state, d = game.derived
    s.realm = 5
    for (const id of ['intuition', 'woodworking', 'steelWorking', 'arrayAssembly', 'qiLiquid', 'liquidArt', 'crystalCraft', 'capacityRune', 'spiritMortarArt']) s.upgrades[id] = true
    for (const id of ['forge', 'workshop', 'talismanHall', 'alchemyRoom']) s.buildings[id] = { count: 1, on: true }
    s.buildings.warehouse = { count: 10, on: true }
    Object.assign(s.resources, asMoney({ wood: 10000, ore: 10000, rock: 10000, qi: 10000, stone: 1000, herb: 1000, plank: 100, spiritLiquid: 10, steel: 0, faith: 1000 }))
    E.recompute(s, d)
    return game
  }
  {
    const { state: s, derived: d } = setup()
    s.autoCraft.forgeArtifact = s.autoCraft.refineSteel = true
    s.buildings.forge.on = false
    E.recompute(s, d)
    const period = Math.max(autoCraftTime(CRAFT_MAP.forgeArtifact, d), autoCraftTime(CRAFT_MAP.refineSteel, d))
    E.runAutoCraft(s, d, period)
    ok('专业建筑停用后，两条已解锁配方各自正常定时加工', s.craftTimers.forgeArtifact.made > 0 && s.craftTimers.refineSteel.made > 0)

    s.resources.ore = E.ZERO
    ok('缺料时显示具体资源', E.autoCraftStatus(s, d, 'refineSteel').reason.includes('玄铁'))
    s.resources.ore = E.money(1000)
    s.settings.craftReserves.ore = E.money(1000)
    const protectedSteel = E.autoCraftStatus(s, d, 'refineSteel')
    ok('保留量生效且显示具体缺口', !protectedSteel.ready && protectedSteel.protectedInputs.some(input => input.res === 'ore'))
  }
  {
    const { state: s, derived: d } = setup()
    s.autoCraft.condenseLiquid = true
    E.runAutoCraft(s, d, autoCraftTime(CRAFT_MAP.condenseLiquid, d))
    ok('未建晶核阵仍能自动制作第一批灵液', s.craftTimers.condenseLiquid.made === 1 && !s.buildings.crystalArray)
    const oldCost = craftCost(d, CRAFT_MAP.condenseLiquid).qi
    Object.assign(s.resources, asMoney(UPGRADE_MAP.liquidReflux.cost))
    ok('凝液回流可以实际参悟并扣除建材', E.research(s, d, 'liquidReflux') && E.moneyIsZero(s.resources.insight) && E.moneyIsZero(s.resources.steel) && E.moneyIsZero(s.resources.arrayBase))
    ok('凝液回流减少实际每份耗气', close(craftCost(d, CRAFT_MAP.condenseLiquid).qi, oldCost.times(0.85)))
    s.resources.qi = E.money(1000)
    const before = s.resources.qi
    E.craft(s, d, 'condenseLiquid')
    ok('手动加工按节料后的费用支付', close(before.minus(s.resources.qi), 127.5))
    s.upgrades.crystalPolishing = true
    E.recompute(s, d)
    ok('节料后保留小数材料成本', E.moneyEq(craftCost(d, CRAFT_MAP.condenseCrystal).spiritLiquid, '2.4') && E.moneyEq(craftCost(d, CRAFT_MAP.condenseCrystal).qi, 240))
    s.upgrades.arrayStandards = s.upgrades.runeStamping = true
    s.autoCraft.drawTalisman = s.autoCraft.assembleArrayBase = true
    s.resources.plank = E.money(50); s.resources.ore = E.money(1000)
    E.recompute(s, d)
    ok('模刻缩短低阶刻纹间隔，灵符不获得模刻效率',
      close(autoCraftTime(CRAFT_MAP.drawTalisman, d) * 2, craftTime(CRAFT_MAP.drawTalisman, d)) &&
      close(autoCraftTime(CRAFT_MAP.assembleArrayBase, d) * 2.5, craftTime(CRAFT_MAP.assembleArrayBase, d)) &&
      !d.craftSpeedByRecipe.drawSpiritTalisman)
    const beforeYield = E.craftYield(d, CRAFT_MAP.sawPlank)
    s.upgrades.spiritSaw = true
    E.recompute(s, d)
    ok('锯阵升级减少动力费和耗料，保留单份产量', d.processingFuelDiscount.woodwork === 0.4 && close(craftCost(d, CRAFT_MAP.sawPlank).wood, 148.75) && E.moneyEq(E.craftYield(d, CRAFT_MAP.sawPlank), beforeYield))
  }
  {
    const { state: s, derived: d } = setup()
    s.upgrades.craftTempo = true
    s.settings.autoCraftSpeeds = { refineSteel: 5 }
    s.settings.craftWeights = { refineSteel: 7 }
    s.settings.processingModes.forge = 'overload'
    s.craftTimers.refineSteel = { t: 0.2, made: 3 }
    const legacy = JSON.parse(JSON.stringify(s)); delete legacy.batchCraftVersion
    const loaded = normalizeState(legacy)
    ok('旧档清理三项设置与旧进度并保留历史份数和技艺',
      !loaded.settings.processingModes.forge && !loaded.settings.craftWeights && !loaded.settings.autoCraftSpeeds &&
      loaded.craftTimers.refineSteel.wait === undefined && loaded.craftTimers.refineSteel.made === 3 && loaded.upgrades.craftTempo)
    loaded.settings.processingModes.forge = 'overload'
    loaded.craftTimers.refineSteel.wait = 0.3
    const current = normalizeState(loaded)
    ok('新档重读保留批量档位和下一批倒计时', current.craftTimers.refineSteel.wait === 0.3 &&
      current.settings.processingModes.forge === 'overload' && current.upgrades.steelWorking)
    resetForReincarnation(current, 0)
    ok('转世清空本世加工倒计时', !Object.keys(current.craftTimers).length)
  }
  ok('所有加工配方引用有效工位', Object.values(RECIPE_STATIONS).every(id => PROCESSING_STATIONS.some(station => station.id === id)))
  {
    const { state: s, derived: d } = setup()
    s.settings.autoCraftPriority = 'refineSteel'
    s.autoCraft.forgeArtifact = s.autoCraft.refineSteel = true
    s.resources.ore = E.money(125)
    s.craftTimers.forgeArtifact = { wait: 0.25, made: 0 }
    s.craftTimers.refineSteel = { wait: 0.25, made: 0 }
    E.runAutoCraft(s, d, 0.25)
    ok('同刻争用玄铁时先服务优先配方', s.craftTimers.refineSteel.made === 1 &&
      s.craftTimers.forgeArtifact.made === 0 && s.resources.ore.eq(25))
  }
  {
    const { state: s, derived: d } = setup()
    s.settings.autoCraftOn = false
    const ore = s.resources.ore
    ok('专业制作提交订单而非瞬发，材料不提前冻结', E.requestCraft(s, d, 'refineSteel', 3) === 3 && E.moneyIsZero(s.resources.steel) && E.moneyEq(s.resources.ore, ore) && s.craftOrders.refineSteel.remaining === 3)
    ok('订单无需勾选自动且总开关不阻止显式投单', E.processingPlan(s, d).refineSteel.copies.eq(1))
    E.runAutoCraft(s, d, craftTime(CRAFT_MAP.refineSteel, d) / 2)
    ok('一半加工时间不出货也不扣配方材料', E.moneyIsZero(s.resources.steel) && E.moneyEq(s.resources.ore, ore))
    const progress = s.craftTimers.refineSteel.wait
    E.manageCraftOrder(s, d, 'refineSteel', 'pause')
    E.runAutoCraft(s, d, 10)
    ok('暂停订单保留下次执行时间', !E.processingPlan(s, d).refineSteel && s.craftTimers.refineSteel.wait === progress)
    E.manageCraftOrder(s, d, 'refineSteel', 'resume')
    E.runAutoCraft(s, d, craftTime(CRAFT_MAP.refineSteel, d) / 2)
    ok('恢复订单完成一份时才扣料并减少订单份数', s.craftOrders.refineSteel.remaining === 2 && close(ore.minus(s.resources.ore), craftCost(d, CRAFT_MAP.refineSteel).ore) && E.moneyIsPositive(s.resources.steel))
    const after = s.resources.ore
    E.manageCraftOrder(s, d, 'refineSteel', 'cancel')
    ok('取消未做订单不收费，不留下待加工数量', !s.craftOrders.refineSteel && E.moneyEq(s.resources.ore, after))
    s.resources.ore = E.money(200)
    s.resources.steel = E.money(0)
    s.craftTargets.refineSteel = E.money(0)
    const timerBeforeManual = JSON.stringify(s.craftTimers)
    ok('专业批量点击立即扣料出货，不排单也不改变自动进度', E.moneyIsPositive(E.craftBatch(s, d, 'refineSteel')) && E.moneyIsZero(E.craftBatch(s, d, 'refineSteel')) && E.moneyIsPositive(s.resources.steel) && !s.craftOrders.refineSteel && JSON.stringify(s.craftTimers) === timerBeforeManual)
    s.resources.ore = E.money(200)
    s.resources.steel = E.money(0)
    s.craftTargets.refineSteel = E.money(0)
    E.requestCraft(s, d, 'refineSteel', 2)
    ok('订单流量出现在资源账目与供料缺口中', E.resourceFlow(d, 'ore').expenseItems.some(item => item.id === 'refineSteel') && E.processingBottleneck(s, d, 'refineSteel').inputs.some(input => input.res === 'ore'))
    s.settings.craftReserves.ore = E.money(200)
    E.recompute(s, d)
    ok('显式订单也遵守材料保留量', E.processingPlan(s, d).refineSteel.copies.eq(0))
    const loaded = normalizeState(JSON.parse(JSON.stringify(s)))
    ok('订单剩余份数与暂停状态可以保存恢复', loaded.craftOrders.refineSteel.remaining === 2 && !loaded.craftOrders.refineSteel.paused)
    const invalid = normalizeState({ craftOrders: { refineSteel: { remaining: 2, paused: true }, constructor: { remaining: 2 }, sawPlank: { remaining: Infinity }, drawTalisman: { remaining: -1 } } })
    ok('订单读档过滤未知配方与非法数量', Object.keys(invalid.craftOrders).length === 1 && invalid.craftOrders.refineSteel.paused)
    resetForReincarnation(loaded, 0)
    ok('转世清空本世订单', !Object.keys(loaded.craftOrders).length)
  }
  {
    const { state: s, derived: d } = setup()
    s.craftTargets.refineSteel = 1
    s.autoCraft.refineSteel = true
    E.requestCraft(s, d, 'refineSteel', 3)
    E.runAutoCraft(s, d, craftTime(CRAFT_MAP.refineSteel, d) * 10)
    ok('订单可以超过自动目标，结束后恢复补库目标而不双重出货', s.craftTimers.refineSteel.made === 3 && !s.craftOrders.refineSteel && E.processingPlan(s, d).refineSteel.copies.eq(0))
    s.autoCraft.refineSteel = false
    s.resources.steel = E.money(0)
    s.craftTargets.refineSteel = E.money(0)
    E.requestCraft(s, d, 'refineSteel', 10)
    E.requestCraft(s, d, 'forgeArtifact', 10)
    E.runAutoCraft(s, d, 4)
    ok('两个已提交订单都开始等待独立的定时执行', Number.isFinite(s.craftTimers.refineSteel.wait) &&
      Number.isFinite(s.craftTimers.forgeArtifact.wait))
    const online = normalizeState(JSON.parse(JSON.stringify(s))), offline = normalizeState(JSON.parse(JSON.stringify(s)))
    const od = E.createDerived(), fd = E.createDerived()
    E.recompute(online, od); E.recompute(offline, fd)
    for (let i = 0; i < 20; i++) E.tick(online, od, 1, { events: false, offline: true })
    E.simulateOffline(offline, fd, 20)
    ok('显式订单在线与离线结果一致', ['steel', 'artifact', 'ore', 'qi'].every(id => close(online.resources[id], offline.resources[id])) && JSON.stringify(online.craftOrders) === JSON.stringify(offline.craftOrders))
  }
  {
    const { state: s, derived: d } = setup()
    s.upgrades.craftTempo = s.upgrades.energyApplication = s.upgrades.energyCore = true
    s.autoCraft.refineSteel = true
    s.resources.qiEnergy = E.money(100)
    E.recompute(s, d)
    const recipe = CRAFT_MAP.refineSteel
    const step = autoCraftTime(recipe, d)
    const one = E.craftYield(d, recipe)
    for (const [mode, size] of [['normal', 1], ['overload', 2], ['energy', 5], ['energyHigh', 10]]) {
      ok('设置批量档 ' + size, E.setProcessingMode(s, d, 'forge', mode))
      const quote = E.processingPlan(s, d).refineSteel
      const stock = { ...s.resources }
      E.runAutoCraft(s, d, step / 2)
      ok(size + '× 未到点不扣料或动力', stock.qi.eq(s.resources.qi) && stock.qiEnergy.eq(s.resources.qiEnergy) && stock.ore.eq(s.resources.ore))
      E.runAutoCraft(s, d, step / 2)
      ok(size + '× 在同一间隔内一次结算', quote.copies.eq(size) &&
        s.resources.steel.minus(stock.steel).eq(one.times(size)) &&
        stock.ore.minus(s.resources.ore).eq(craftCost(d, recipe).ore.times(size)) &&
        (!quote.fuel || close(stock[quote.fuel].minus(s.resources[quote.fuel]), quote.fuelCost.plus(quote.materials[quote.fuel] ?? E.ZERO))))
    }
    s.resources.steel = one.times(5)
    s.craftTargets.refineSteel = one.times(7)
    E.runAutoCraft(s, d, step)
    ok('目标只差两份时一次做两份', s.resources.steel.eq(s.craftTargets.refineSteel))
    s.craftTargets.refineSteel = E.ZERO
    s.resources.qiEnergy = E.ZERO
    E.recompute(s, d)
    ok('法宝断供与灵能不足时降至已解锁低档', E.processingPlan(s, d).refineSteel.batch === 2)
    s.settings.craftReserves.qi = s.resources.qi
    // 玄钢也要用灵气，材料无法支付时应跳过整次。
    const fuel = s.resources.qi
    E.runAutoCraft(s, d, step)
    ok('缺料跳过并推进定时，没有额外扣款', s.resources.qi.eq(fuel) && close(s.craftTimers.refineSteel.wait, step))
  }
  {
    const { state: s, derived: d } = setup()
    s.realm = 9
    s.upgrades.yinyangSplit = s.upgrades.annihilationArt = true
    s.buildings.polarizeArray = { count: 2, on: true }
    s.resources.qiParticle = E.money(1000)
    E.recompute(s, d)
    s.resources.yangParticle = d.max.yangParticle
    s.resources.yinParticle = E.money(0)
    E.recompute(s, d)
    ok('任一极满仓时双极分流暂停，不白耗灵气分子', d.buildingSupply.polarizeArray === 0 && !E.moneyIsPositive(d.maintenance.qiParticle))
    s.buildings.annihilationFurnace = { count: 1, on: true }
    E.recompute(s, d)
    ok('满仓双极分流按湮灭炉成对消耗补料', d.buildingSupply.polarizeArray > 0 && d.buildingSupply.polarizeArray < 1 && close(d.rates.yangParticle, d.expense.yangParticle.neg()))
    s.buildings.annihilationFurnace.on = false
    E.recompute(s, d)
    ok('下游湮灭炉停用同步停止满仓补料', d.buildingSupply.polarizeArray === 0)
  }
}
