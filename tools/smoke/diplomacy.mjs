import { normalizeState, resetForReincarnation } from '../../src/game/state.js'
import * as E from '../engine-fixture.mjs'
import { DIPLOMACY, DIPLOMACY_SECTS } from '../../src/modules/diplomacy/data.js'
import { advanceDiplomacy } from '../../src/modules/diplomacy/system.js'
import { newGame } from './fixtures.mjs'

/** 直接给出外交解锁条件：研究 + 境界（不依赖离线模拟跑到金丹）。 */
function diplomacyReady() {
  const { state, derived } = newGame()
  state.realm = DIPLOMACY.MIN_REALM
  state.upgrades.neighborContacts = true
  state.settings.modules.diplomacy = true
  E.recompute(state, derived)
  return { state, derived }
}

export function diplomacyRelationsRegression({ ok, close }) {
  const prepare = (points) => {
    const run = diplomacyReady(), { state: s, derived: d } = run
    s.upgrades.tradeRoutes = true
    Object.assign(s.diplomacy.settings, { auto: true, sectId: 'herbValley', batch: 1, warrantReserve: 0 })
    s.diplomacy.relations.herbValley = points
    Object.assign(s.resources, { stone: E.money(30000), herb: E.ZERO, warrant: E.money(5000) })
    for (const res of ['herb', 'immortalHerb']) d.max[res] = E.money(1e6)
    return run
  }
  const partial = prepare(300)
  partial.derived.max.herb = E.money(215)
  const quote = E.tradePreview(partial.state, partial.derived, 'herbValley')
  ok('深交报价包含8%所得并按实际216提示溢出', quote.gains.herb.eq(216) && quote.overflow)
  partial.derived.max.herb = E.money(850)
  partial.derived.max.immortalHerb = E.ZERO
  advanceDiplomacy(partial.state, partial.derived, 300, { approximate: true })
  ok('离线满仓只付4次而非按基础报价付5次', partial.state.diplomacy.statistics.trades === 4 &&
    partial.state.resources.warrant.eq(4800) && partial.state.resources.stone.eq(29900) && partial.state.resources.herb.eq(850))

  const bulk = prepare(299), split = prepare(299)
  advanceDiplomacy(bulk.state, bulk.derived, 1200, { approximate: true })
  for (let i = 0; i < 20; i++) advanceDiplomacy(split.state, split.derived, 60, { approximate: true })
  ok('跨深交门槛后重新报价，批次分段不丢机缘积分', bulk.state.resources.herb.eq(4312) &&
    bulk.state.resources.herb.eq(split.state.resources.herb) &&
    bulk.state.diplomacy.relations.herbValley === split.state.diplomacy.relations.herbValley &&
    bulk.state.diplomacy.statistics.fortunes === split.state.diplomacy.statistics.fortunes &&
    close(bulk.state.resources.immortalHerb, split.state.resources.immortalHerb))
  const loaded = normalizeState(JSON.parse(JSON.stringify(bulk.state)))
  ok('离线机缘次数余量读档保留', loaded.diplomacy.fortuneRemainders.herbValley === bulk.state.diplomacy.fortuneRemainders.herbValley)
  ok('五宗各有一个深交专属机缘', DIPLOMACY_SECTS.every(sect => sect.fortune.filter(row => row.deepBondOnly).length === 1))
  const full = prepare(0)
  full.state.diplomacy.randomSeed = 1972
  full.derived.max.insight = E.ZERO
  full.derived.max.immortalHerb = E.ZERO
  full.state.resources.insight = E.ZERO
  const triggered = E.tradeWithSect(full.state, full.derived, 'herbValley')
  ok('机缘触发但奖励满仓仍计交情与次数', triggered.fortuneTriggered && !triggered.fortune &&
    full.state.diplomacy.relations.herbValley === 2 && full.state.diplomacy.statistics.fortunes === 1)
  resetForReincarnation(bulk.state)
  ok('轮回清空关系与离线次数余量', Object.keys(bulk.state.diplomacy.relations).length === 0 &&
    Object.keys(bulk.state.diplomacy.fortuneRemainders).length === 0)
}

export function diplomacyTrade({ ok, section }) {
  section('宗门外交（五宗固定汇率 + 机缘骰 + 信符限速）')
  {
    // 解锁门
    {
      const { state: s, derived: d } = newGame()
      ok('无研究无境界不开外交', E.isDiplomacyUnlocked(s) === false)
      s.realm = DIPLOMACY.MIN_REALM
      ok('有境界无研究仍不开', E.isDiplomacyUnlocked(s) === false)
      s.upgrades.neighborContacts = true
      s.realm = DIPLOMACY.MIN_REALM - 1
      ok('有研究境界不足仍不开', E.isDiplomacyUnlocked(s) === false)
      s.realm = DIPLOMACY.MIN_REALM
      ok('研究 + 境界齐备即开门', E.isDiplomacyUnlocked(s) === true)
      s.settings.modules.diplomacy = false
      ok('旧模块关闭标记不影响外交', E.isDiplomacyUnlocked(s) === true)
      void d
    }

    // 交易与信符
    {
      const { state: s, derived: d } = diplomacyReady()
      const sect = 'herbValley'
      s.resources.herb = E.ZERO
      s.resources.stone = E.ZERO
      s.resources.warrant = E.money(DIPLOMACY.WARRANT_COST)
      E.recompute(s, d)

      const denied = E.tradeWithSect(s, d, sect)
      ok('材料不足拒绝交易且不扣信符', denied.ok === false && s.diplomacy.statistics.trades === 0 &&
        E.moneyEq(s.resources.warrant, DIPLOMACY.WARRANT_COST))

      s.resources.stone = E.money(25)
      s.resources.warrant = E.money(DIPLOMACY.WARRANT_COST - 1)
      E.recompute(s, d)
      const noWarrant = E.tradeWithSect(s, d, sect)
      ok('信符不足拒绝交易且不扣材料', noWarrant.ok === false && E.moneyEq(s.resources.stone, 25))

      s.resources.warrant = E.money(DIPLOMACY.WARRANT_COST)
      E.recompute(s, d)
      const herbBefore = s.resources.herb
      const result = E.tradeWithSect(s, d, sect)
      ok('支付 25 灵石', result.ok && E.moneyIsZero(s.resources.stone))
      ok('固定回报灵草按仓容入账', E.moneyEq(s.resources.herb, E.moneyMin(d.max.herb, herbBefore.plus(200))))
      ok(`扣信符 ${DIPLOMACY.WARRANT_COST} 枚`, E.money(s.resources.warrant).abs().lt(1e-9))
      ok('交易计入统计', s.diplomacy.statistics.trades === 1)
      ok('再交易被信符挡住', E.tradeWithSect(s, d, sect).ok === false)

      // 预览同步反映信符门槛
      const preview = E.tradePreview(s, d, sect)
      ok('预览显示信符不足', preview.warrantEnough === false)
    }

    // 机缘概率
    {
      const { state: s, derived: d } = diplomacyReady()
      ok('无缘山门时概率为基础值', Math.abs(E.fortuneChance(s) - DIPLOMACY.FORTUNE_BASE) < 1e-9)
      s.buildings.gate = { count: 5, on: true }
      E.recompute(s, d)
      ok('每座启用山门加 1 个百分点', Math.abs(E.fortuneChance(s) - (DIPLOMACY.FORTUNE_BASE + 0.05)) < 1e-9)
      s.buildings.gate.count = 100
      E.recompute(s, d)
      ok('概率封顶 35%', Math.abs(E.fortuneChance(s) - DIPLOMACY.FORTUNE_CAP) < 1e-9)

      const preview = E.tradePreview(s, d, 'ironMountain')
      ok('预览给出汇率与机缘候选', preview && preview.sect.id === 'ironMountain' &&
        Object.keys(preview.fortuneOptions).length > 0)
    }

    // 存档归一
    {
      const { state: s } = diplomacyReady()
      s.diplomacy.statistics.trades = -3
      s.diplomacy.randomSeed = NaN
      const reloaded = normalizeState(JSON.parse(JSON.stringify(s)))
      ok('读档修正非法统计与随机种子', reloaded.diplomacy.statistics.trades === 0 &&
        Number.isSafeInteger(reloaded.diplomacy.randomSeed))
    }

    // 旧档迁移：猎备并入信符
    {
      const { state: s } = diplomacyReady()
      s.resources.huntPreparation = E.money(120)
      delete s.resources.warrant
      const reloaded = normalizeState(JSON.parse(JSON.stringify(s)))
      ok('旧档猎备平移到信符', E.moneyEq(reloaded.resources.warrant, 120) && !('huntPreparation' in reloaded.resources))
    }

    // 旧档迁移：信符与猎备取大、seen/peak 转移、旧键清除、输入不变
    {
      const { state: s } = diplomacyReady()
      s.resources.warrant = E.money(60)
      s.resources.huntPreparation = 'oops' // 故意损坏的旧字段：迁移应把它当 0 处理
      s.seen.huntPreparation = true
      s.peak.huntPreparation = E.money(120)
      const inputResources = JSON.parse(JSON.stringify(s.resources))
      const inputSeen = JSON.parse(JSON.stringify(s.seen))
      const inputPeak = JSON.parse(JSON.stringify(s.peak))
      const reloaded = normalizeState(s)
      // 「输入不变」：normalizeState 现在会按字段**就地**把金额解析成 Decimal（decodeMoneyFields 的既有语义），
      // 所以唯一允许变化的就是那个刻意损坏的旧字段（'oops' → 0）。其余键与值必须原样保留。
      const inputUntouched = Object.keys(s.resources).join() === Object.keys(inputResources).join() &&
        Object.entries(inputResources).every(([id, before]) =>
          id === 'huntPreparation' || JSON.stringify(s.resources[id]) === JSON.stringify(before))
      ok('信符迁移取大、seen/peak 转移、旧键清除且输入不变',
        E.moneyEq(reloaded.resources.warrant, 60) && !Object.hasOwn(reloaded.resources, 'huntPreparation') &&
        reloaded.seen.warrant === true && !Object.hasOwn(reloaded.seen, 'huntPreparation') &&
        E.moneyEq(reloaded.peak.warrant, 120) && !Object.hasOwn(reloaded.peak, 'huntPreparation') &&
        inputUntouched &&
        JSON.stringify(s.seen) === JSON.stringify(inputSeen) &&
        JSON.stringify(s.peak) === JSON.stringify(inputPeak))
    }

    // 机缘保底：预览与结算一致，且预览不消耗随机数
    {
      const { state: s, derived: d } = diplomacyReady()
      s.resources.stone = E.money(25)
      s.resources.warrant = E.money(DIPLOMACY.WARRANT_COST)
      s.resources.insight = E.money(0)
      s.diplomacy.randomSeed = 1972
      E.recompute(s, d)
      d.max.immortalHerb = E.money(1000)
      const preview = E.tradePreview(s, d, 'herbValley')
      const seedBefore = s.diplomacy.randomSeed
      E.tradePreview(s, d, 'herbValley')
      const previewHerb = preview.fortuneOptions.immortalHerb
      const seedKept = s.diplomacy.randomSeed === seedBefore
      const result = E.tradeWithSect(s, d, 'herbValley')
      ok('机缘预览与结算一致且预览不消耗随机数',
        E.moneyEq(previewHerb, 2) && seedKept && result.ok && E.moneyEq(result.fortune?.immortalHerb, 2))
    }

    // 满仓拒绝 / 部分溢出
    {
      const { state: s, derived: d } = diplomacyReady()
      s.resources.stone = E.money(25)
      s.resources.warrant = E.money(DIPLOMACY.WARRANT_COST)
      E.recompute(s, d)
      s.resources.herb = d.max.herb
      d.max.immortalHerb = E.ZERO
      const seedBefore = s.diplomacy.randomSeed
      const tradesBefore = s.diplomacy.statistics.trades
      const denied = E.tradeWithSect(s, d, 'herbValley')
      ok('全部回报无仓容时拒绝交易且不动资源/随机数/统计',
        denied.ok === false && denied.reason === '仓储已满' && E.moneyEq(s.resources.stone, 25) &&
        E.moneyEq(s.resources.warrant, DIPLOMACY.WARRANT_COST) && s.diplomacy.randomSeed === seedBefore &&
        s.diplomacy.statistics.trades === tradesBefore)

      s.resources.herb = E.money(d.max.herb).minus(10)
      E.recompute(s, d)
      const preview = E.tradePreview(s, d, 'herbValley')
      const herbBefore = s.resources.herb
      const partial = E.tradeWithSect(s, d, 'herbValley')
      ok('部分仓容可交易且固定回报按仓容截断并给出溢出提示',
        preview.overflow === true && partial.ok === true && E.moneyEq(s.resources.herb, herbBefore.plus(10)))
    }

    // 共享信符供给：只开外交也能靠执符使攒信符互市，读档保留执符使岗位
    {
      const { state: s, derived: d } = newGame()
      s.realm = DIPLOMACY.MIN_REALM
      s.settings.modules.hunting = false
      s.settings.modules.diplomacy = true
      s.upgrades.neighborContacts = true
      s.upgrades.herbStudy = true
      s.upgrades.waterSanitation = true
      s.upgrades.quarryArt = true
      s.resources.qi = E.money(5000)
      s.resources.wood = E.money(5000)
      s.resources.cutStone = E.money(200)
      s.resources.rock = E.money(5000)
      s.resources.stone = E.money(5000)
      s.resources.insight = E.money(100000)
      s.buildings.hut = { count: 2, on: true }
      s.buildings.spiritField = { count: 1, on: true }
      s.disciples.total = 4
      E.recompute(s, d)
      E.research(s, d, 'wildHunting')
      E.recompute(s, d)
      const campCount = E.buyBuilding(s, d, 'huntingCamp')
      E.setJob(s, d, 'huntPlanner', 1)
      E.recompute(s, d)
      const planner = s.disciples.members.find(m => m.roleId === 'huntPlanner')
      E.tick(s, d, 300, { events: false })
      s.resources.stone = E.money(25)
      s.resources.herb = E.ZERO
      const warrantReady = E.moneyGte(s.resources.warrant, DIPLOMACY.WARRANT_COST)
      const traded = E.tradeWithSect(s, d, 'herbValley')
      const reloaded = normalizeState(JSON.parse(JSON.stringify(s)))
      const roleKept = reloaded.disciples.members.some(m => m.roleId === 'huntPlanner')
      ok('只开外交时执符使供信符、互市成功且读档保留岗位',
        !!planner && campCount > 0 && warrantReady && traded.ok === true && roleKept)
    }

    // 4.4 缺失产物：秘银与灵晶只能高价少量换，不能替代产线
    {
      const { state: s, derived: d } = diplomacyReady()
      s.realm = 4
      Object.assign(s.resources, {
        ore: E.money(2000), stone: E.money(2000), insight: E.money(3000), faith: E.money(500),
        warrant: E.money(DIPLOMACY.WARRANT_COST * 2),
      })
      E.recompute(s, d)
      const beforeWarrant = s.resources.warrant
      ok('金丹仍不能提前换取秘银，失败不扣信符', !E.tradeWithSect(s, d, 'silverGorge').ok && E.moneyEq(s.resources.warrant, beforeWarrant))
      s.realm = 5 // 元婴开放少量催化剂互市，本地提炼仍在炼虚。
      E.recompute(s, d)
      d.max.mithril = E.money(100)
      d.max.rock = s.resources.rock // 基础矿石满仓，仍可交易拿样品及秘银。
      s.diplomacy.randomSeed = 1972
      const silver = E.tradeWithSect(s, d, 'silverGorge')
      ok('银溪谷满矿石仍可交易，独立秘银、机缘与样品叠加',
        silver.ok && E.moneyEq(silver.sample.mithril, 1) && E.moneyEq(silver.fortune?.mithril, 2) &&
        E.moneyGte(silver.extra.mithril, 1) && E.moneyEq(s.resources.warrant, 80))
      const crystalCap = d.max.crystal
      d.max.crystal = E.money(5)
      const deferred = E.tradeWithSect(s, d, 'starCliff')
      ok('样品仓位不足时保留领取资格', deferred.ok && !Object.keys(deferred.sample).length &&
        Object.keys(E.tradePreview(s, d, 'starCliff').sample).length === 1)
      d.max.crystal = crystalCap
      s.resources.warrant = s.resources.warrant.plus(50)
      const star = E.tradeWithSect(s, d, 'starCliff')
      ok('星崖观送出本世样品，扣除50信符', star.ok && E.moneyEq(star.sample.crystal, 10) &&
        E.moneyEq(s.resources.warrant, 30))
      const reloaded = normalizeState(JSON.parse(JSON.stringify(s)))
      ok('样品领取状态读档保留', !Object.keys(E.tradePreview(reloaded, d, 'silverGorge').sample).length &&
        !Object.keys(E.tradePreview(reloaded, d, 'starCliff').sample).length)
      s.upgrades.tradeRoutes = true
      Object.assign(s.diplomacy.settings, { auto: true, sectId: 'silverGorge', batch: 1, warrantReserve: 0 })
      const before = s.resources.mithril
      advanceDiplomacy(s, d, 60, { approximate: true })
      ok('离线银溪谷按本宗信符报价且叠加独立秘银期望',
        E.moneyEq(s.resources.warrant, 10) && s.resources.mithril.gte(before.plus('0.6')))
    }
  }
}
