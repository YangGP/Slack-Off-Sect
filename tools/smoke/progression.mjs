import { createInitialState, normalizeState, resetForAscension, resetForReincarnation } from '../../src/game/state.js'
import * as E from '../engine-fixture.mjs'
import { RESOURCES } from '../../src/data/resources.js'
import { UPGRADE_MAP } from '../../src/data/upgrades.js'
import { CRAFTS } from '../../src/data/crafts.js'
import { REALMS, ASCEND_REALM_INDEX, REINCARNATE_REALM_INDEX, BREAKTHROUGH_AIDS } from '../../src/data/realms.js'

export function focusedRealmBills({ ok, section }) {
  section('破境配方精简与实际支付')
  const energy = ['qi', 'spiritLiquid', 'immortalForce']
  const knowledge = ['insight', 'daoNote', 'daoTreatise', 'arrayDiagram']
  for (let target = 1; target < REALMS.length; target++) {
    const keys = Object.keys(REALMS[target].cost)
    ok(`${REALMS[target].name}只有一种修为、知识及至多两种合成材料`,
      keys.length <= 4 && keys.filter(id => energy.includes(id)).length === 1 && keys.filter(id => knowledge.includes(id)).length === 1)
    const aids = BREAKTHROUGH_AIDS[target]
    ok(`${REALMS[target].name}护道单项支付且编号不变`,
      aids.every((aid, i) => Object.keys(aid.cost).length === 1 && aid.id === `${target}:${i}`))
    for (const id of new Set([...keys, ...aids.flatMap(aid => Object.keys(aid.cost))])) {
      const recipe = E.CRAFTS.find(c => c.out === id)
      if (recipe) ok(`${id}在冲关前可生产`, (recipe.needs?.realm || 0) < target)
    }
    const s = createInitialState(), d = E.createDerived()
    s.realm = target - 1
    s.upgrades.breakthroughArt = true
    E.recompute(s, d)
    const options = Object.fromEntries(aids.map(aid => [aid.id, true]))
    const quote = E.breakthroughPreview(s, d, options)
    for (const [id, amount] of Object.entries(quote.cost)) s.resources[id] = E.money(amount)
    const shortage = Object.keys(aids[0].cost)[0]
    s.resources[shortage] = s.resources[shortage].minus(1)
    const before = JSON.stringify(s.resources)
    ok('缺一份护道材料时不扣款、不掷骰', !E.breakthrough(s, d, options, () => { throw Error('不应掷骰') }) && JSON.stringify(s.resources) === before)
    s.resources[shortage] = s.resources[shortage].plus(1)
    ok('基础折扣与护道合并报价按实扣款', E.breakthrough(s, d, options, () => 0) && s.realm === target && Object.keys(quote.cost).every(id => s.resources[id].eq(0)))
  }
}
import { CONFIG } from '../../src/data/config.js'
import { exportSave, parseImport } from '../../src/game/save.js'
import { newGame, successfulBreakthrough } from './fixtures.mjs'
import { daoReward } from '../../src/data/samsara.js'
import { ascendPacingState, pacingOptions, configurePacingResume, pacingBudgetReason } from '../lib/pacing-scenario.mjs'

export function pacingSettlementAndBudget({ ok, section }) {
  section('长测真实飞升结算与累计预算恢复')
  const { state: s, derived: d } = newGame()
  ok('未到渡劫不能由测定器提前飞升', ascendPacingState(s, d) === null)
  s.realm = ASCEND_REALM_INDEX
  s.disciples.total = 80
  s.buildings.mansion = { count: 8, on: true }
  s.karma = s.resources.karma = E.money('1.25')
  s.dao = E.money('2.5')
  E.recompute(s, d)
  const contributor = s.disciples.members[0]
  contributor.realm = 2
  contributor.entryRealm = 0
  contributor.peakProgress = 1
  contributor.loyalty = 0.8
  E.recompute(s, d)
  const reward = daoReward(s)
  const settled = ascendPacingState(s, d)
  ok('真实贡献奖励超过1时仍验证通过，包含既有小数余额', reward.gt(1) && settled.verified &&
    settled.daoGain.eq(reward) && s.dao.eq(reward.plus('2.5')) && s.resources.dao.eq(s.dao))
  ok('80人飞升实际增加10仙缘，保留已有小数余额', settled.gain.eq(10) && s.karma.eq('11.25') && s.resources.karma.eq(s.karma) &&
    s.stats.ascensions === 1 && s.realm === 0 && s.disciples.total === 0 && E.lifeInsightOf(s).isZero())
  const options = pacingOptions(['--hours=8760', '--wall-seconds=10', '--total-wall-seconds=30'])
  const cp = { options, simulator: { elapsed: 12345, wallSpent: 10 } }
  const resumed = configurePacingResume(cp, ['--wall-seconds=5', '--total-wall-seconds=40'])
  ok('半年以上观察期限可用，单次与累计预算分开', options.hours === 8760 &&
    pacingBudgetReason(options, 0, 10) === 'wall-budget' && pacingBudgetReason(options, 20, 10) === 'total-wall-budget')
  ok('续跑不清零历史用时或改变游戏状态，并记录显式扩容', resumed.simulator === cp.simulator && cp.simulator.wallSpent === 10 &&
    cp.options.totalWallSeconds === 30 && resumed.options.totalWallSeconds === 40 && resumed.budgetChange.wallSpent === 10)
  ok('新一轮运行时仍累计旧计算时长', pacingBudgetReason(resumed.options, 38, 2) === 'total-wall-budget' &&
    pacingBudgetReason(resumed.options, 10, 5) === 'wall-budget')
  const rejects = args => { try { configurePacingResume(cp, args); return false } catch { return true } }
  ok('禁止通过续跑更改种子／期限、缩减累计预算或重复参数', rejects(['--seed=1']) &&
    rejects(['--hours=9000']) && rejects(['--total-wall-seconds=20']) && rejects(['--wall-seconds=5', '--wall-seconds=6']))
  let invalid = 0
  for (const args of [['--wall-seconds=7201'], ['--total-wall-seconds=604801'], ['--hours=8761']]) {
    try { pacingOptions(args) } catch { invalid++ }
  }
  ok('单次／累计预算和观察期限仍有上限', invalid === 3 && pacingOptions(['--wall-seconds=10']).totalWallSeconds === 10)
}

export function faithProgression({ ok, close, section }) {
  section('D7 香火兑换、加成与抗劫')
  const { state: s, derived: d } = newGame()
  s.realm = 6
  s.upgrades.vowPower = true
  s.resources.faith = E.money('1.6')
  s.settings.craftReserves.faith = E.money('0.8')
  ok('凝愿保留量不足时拒绝且不扣款', !E.condenseVow(s, 1).ok && s.resources.faith.eq('1.6'))
  ok('小数香火精确转换并保留预算', E.condenseVow(s, '0.8').ok && s.resources.faith.eq('0.8') && s.resources.vow.eq('0.8'))
  ok('小数愿力精确证心并累计', E.attestDaoHeart(s, '0.8').ok && s.resources.vow.isZero() &&
    s.resources.daoHeart.eq('0.00008') && s.faithProgression.totalDaoHeart.eq('0.00008'))
  for (const invalid of [0, -1, 'NaN', 'Infinity']) {
    ok('兑换拒绝非法金额 ' + invalid, !E.condenseVow(s, invalid).ok && !E.attestDaoHeart(s, invalid).ok)
  }
  section('道心阶梯与道心护持')
  {
    const { state } = newGame()
    state.realm = 6
    state.upgrades.vowPower = true
    state.faithProgression.totalDaoHeart = E.money(50)
    state.resources.daoHeart = E.money(1)
    ok('未学《道心长明》时护持不生效',
      E.daoHeartGuardFactor(state) === 0)
    ok('累计50进第1级：证心×1.1（阶梯不受入口影响）',
      E.daoHeartTier(state) === 1 && E.daoHeartAttuneFactor(state) === 1.1)
    state.upgrades.daoHeartIllumination = true
    ok('学后1道心按平方根取5%', close(E.daoHeartGuardFactor(state), 0.05))
    state.resources.daoHeart = E.money(16)
    ok('余额平方根超出上限时按上限17%计', close(E.daoHeartGuardFactor(state), 0.17))
    state.faithProgression.totalDaoHeart = E.money(3200)
    state.resources.daoHeart = E.money(100)
    ok('累计3200进第4级：证心×1.4、护持上限23%',
      E.daoHeartTier(state) === 4 && close(E.daoHeartAttuneFactor(state), 1.4) && close(E.daoHeartGuardFactor(state), 0.23))
    state.resources.vow = E.money(10000)
    ok('证心乘阶梯加成：1万愿力得1.4道心并累计',
      E.attestDaoHeart(state, 10000).ok && state.resources.daoHeart.eq('101.4') && state.faithProgression.totalDaoHeart.eq('3201.4'))
    state.faithProgression.totalDaoHeart = E.money(199)
    state.resources.vow = E.money(10000)
    const crossed = E.attestDaoHeart(state, 10000)
    ok('证心跨阶日志沿用本次旧阶梯倍率', crossed.gained.eq('1.1') && state.log[0].text.includes('所得 ×1.1'))
    state.faithProgression.cultivation.vowInsight = 3
    ok('凝愿三级为精确30%而无浮点金额误差', E.vowGainFactor(state).eq('0.3'))
  }
  s.faithProgression.cultivation.vowInsight = 2
  s.resources.faith = E.money('10.8')
  const gain = E.condenseVow(s, 10).gained
  ok('凝愿真解按每级10%线性增益', gain.eq(12))
  s.realm = 9
  s.resources.vow = E.money(6000)
  ok('大乘愿典缺研究拒绝购买且不扣费', !E.buyFaithUpgrade(s, 'greatVowScripture') && s.resources.vow.eq(6000))
  s.upgrades.mahayanaArt = true
  s.buildings.gate = { count: 3, on: true }
  s.upgrades.incenseVow = true
  s.disciples.total = 1
  s.disciples.jobs.incenseKeeper = 1
  s.faithProgression.rituals.gatherIncense = 1
  E.recompute(s, d)
  const before = d.rates.faith
  ok('专属条目不可通过普通研究绕过', !E.research(s, d, 'greatVowScripture') && s.resources.vow.eq(6000))
  ok('愿典只叠加一次120%资源增益', E.buyFaithUpgrade(s, 'greatVowScripture') && (() => {
    E.recompute(s, d)
    return before.gt(0) && close(d.rates.faith.div(before), 2.5 / 1.3)
  })())
  for (const [target, base, per] of [[8, 0.55, 0.03], [9, 0.45, 0.04], [10, 0.35, 0.05]]) {
    s.realm = target - 1
    const aids = Object.fromEntries(BREAKTHROUGH_AIDS[target].map(aid => [aid.id, true]))
    for (const level of [0, 1, 3, 5]) {
      s.faithProgression.cultivation.tribulationVow = level
      ok(`目标${target}应劫${level}级满配成功率`, close(E.breakthroughPreview(s, d, aids).chance, base + per * level))
    }
  }
  for (const outcome of ['death', 'regress', 'hold']) {
    const { state, derived } = newGame()
    state.realm = 9
    state.upgrades.vowGuard = true
    state.upgrades.daoHeartIllumination = true
    Object.assign(state.faithProgression.cultivation, { tribulationVow: 5, deathInsight: 5, realmStability: 5 })
    state.resources.daoHeart = E.money(16)
    for (const id of Object.keys(state.resources)) if (id !== 'daoHeart') state.resources[id] = E.money(1e9)
    E.recompute(state, derived)
    const aids = Object.fromEntries(BREAKTHROUGH_AIDS[10].map(aid => [aid.id, true]))
    const preview = E.breakthroughPreview(state, derived, aids)
    ok('满配渡劫预览为60%成功、失败后2.55%死/73.0875%退/24.3625%保（含道心护持15%）', close(preview.chance, 0.6) &&
      close(preview.deathOnFailure, 0.0255) && close(preview.regressionOnFailure, 0.730875) && close(preview.holdOnFailure, 0.243625))
    const fate = outcome === 'death' ? preview.deathOnFailure / 2 : outcome === 'regress'
      ? preview.deathOnFailure : preview.deathOnFailure + preview.regressionOnFailure
    let rolls = 0
    E.breakthrough(state, derived, aids, () => rolls++ === 0 ? 0.99 : fate)
    ok('失败互斥结果及边界：' + outcome, state.realm === ({ death: 0, regress: 8, hold: 9 })[outcome] && rolls === 2)
    ok('失败分支保留永久道心与修持：' + outcome, state.resources.daoHeart.eq(16) && state.faithProgression.cultivation.deathInsight === 5)
    if (outcome !== 'death') ok('存活失败仍有调养惩罚：' + outcome, state.buffs.some(buff => buff.id === 'breakthroughInjury'))
  }
}

export function researchAndAscension({ ok, close, section }) {
  section('修真·技艺 / 境界 / 飞升')
  {
    const { state, derived } = newGame()
    ok('初始没有能支付的修真或技艺', derived.availableUpgrades.every(id => !E.canAfford(state, UPGRADE_MAP[id].cost)))

    state.resources.qi = E.money(5000)
    state.resources.wood = E.money(5000)
    state.resources.stone = E.money(500)
    state.resources.herb = E.money(500)
    state.buildings.spiritField = { count: 3, on: true } // 夹具保留三座聚灵阵供产出；藏经阁前置仅需一座
    state.buildings.lumberYard = { count: 1, on: true } // 生产夹具预建伐木场。
    E.buyBuilding(state, derived, 'hut', 1)
    E.buyBuilding(state, derived, 'library', 1)
    ok('建成藏经阁仍需研究灵源考才出现引气诀', !derived.availableUpgrades.includes('qiArt'))
    state.upgrades.qiOrigin = true
    E.recompute(state, derived)
    ok('研究灵源考后出现引气诀', derived.availableUpgrades.includes('qiArt'))

    state.resources.insight = E.money(100)
    const okResearch = E.research(state, derived, 'qiArt')
    ok('参悟成功', okResearch === true && state.upgrades.qiArt === true)
    // 引气诀 +10% 要作用在产出源上才看得出来：先补一座聚灵阵
    state.resources.qi = E.money(100)
    E.buyBuilding(state, derived, 'spiritField', 1)
    const fields = E.countOf(state, 'spiritField')
    ok(
      `灵气产出加成生效（聚灵阵 ${fields} × 0.3 × 引气诀 1.1 × 春季 1.2）`,
      close(derived.rates.qi, fields * 0.3 * 1.1 * 1.2, 1e-6),
      `实际 ${derived.rates.qi}`,
    )

    const { state: s2, derived: d2 } = newGame()
    // 破境材料横跨基础资源与进阶成品，逐项列举容易漏（每加一种料就断）—— 统一补满。
    for (const r of RESOURCES) s2.resources[r.id] = E.money(1e7)
    const okBreak = successfulBreakthrough(s2, d2)
    ok('破境成功', okBreak === true && s2.realm === 1)
    ok('境界倍率提升', d2.realmMult > 1)

    // 一路推到渡劫期
    let guard = 0
    while (successfulBreakthrough(s2, d2) && guard++ < 50) {
      // 补满**所有**资源：早先这里逐个列了 7 种，加了进阶品之后
      // 一路只推到第 8 境就断了（夹具的错，不是玩法的错）—— 改成通用写法，以后新增资源不会再犯。
      for (const r of RESOURCES) s2.resources[r.id] = E.money(1e7)
    }
    ok('可修到渡劫期', s2.realm === ASCEND_REALM_INDEX, `实际 ${s2.realm}`)
    ok('渡劫期即可飞升（不要求转世次数）', E.canAscend(s2) === true)
    s2.stats.reincarnations = 0
    ok('一次都没转世也能飞升（转世只是常见路线）', E.canAscend(s2) === true)
    s2.realm = ASCEND_REALM_INDEX - 1
    ok('境界不到渡劫期则不能飞升', E.canAscend(s2) === false)
    s2.realm = ASCEND_REALM_INDEX

    const keptDaoHeart = E.money(123)
    s2.resources.daoHeart = keptDaoHeart
    s2.achievements.firstHut = true
    s2.buildings.mansion = { count: 8, on: true }
    s2.disciples.total = 71
    E.recompute(s2, d2)
    const gain = E.ascensionGain(s2, d2)
    ok('71人在宗即使有空房也只结算一点仙缘', gain.eq(1), String(gain))

    resetForAscension(s2, gain)
    E.recompute(s2, d2)
    ok('飞升后境界归零', s2.realm === 0)
    ok('飞升后建筑清空', Object.keys(s2.buildings).length === 0)
    ok('飞升后保留仙缘', E.moneyEq(s2.karma, gain))
    ok('飞升后保留成就', s2.achievements.firstHut === true)
    ok('仙缘提供全局加成', E.moneyGt(d2.karmaMult, 1))
    ok('飞升次数 +1', s2.stats.ascensions === 1)

    // 回归：飞升后的第二世必须跟第一次开山一样从零起步（曾经漏改，一飞升就白送 2 人 1 阵徒）
    ok('飞升后弟子归零', s2.disciples.total === 0, `实际 ${s2.disciples.total}`)
    ok('飞升后职位清空', Object.values(s2.disciples.jobs).every((n) => n === 0))
    ok('飞升后弟子上限为 0（没有居所）', d2.maxDisciples === 0, `实际 ${d2.maxDisciples}`)
    ok('飞升后资源清空（道心跨轮回保留）', E.RESOURCES.filter(r => !['karma', 'dao', 'daoHeart'].includes(r.id)).every(v => E.moneyIsZero(s2.resources[v.id])) && E.moneyEq(s2.resources.daoHeart, keptDaoHeart))
    // 永久货币在 resources 里有镜像（见 docs/ENGINEERING.md「数值与存档」）：两处必须一致。
    ok('飞升后永久货币镜像一致', s2.resources.karma.eq(s2.karma) && s2.resources.dao.eq(s2.dao))
    ok('飞升后修真与技艺清空', Object.keys(s2.upgrades).length === 0)
    ok('飞升后法宝祭炼等级清空', Object.keys(s2.treasureLevels).length === 0)
    ok('飞升后左栏只保留灵气与已见过的道心', Object.keys(s2.seen).every(k => k === 'qi' || k === 'daoHeart') && s2.seen.qi === true)
    ok('飞升后建筑列表回到开局（渐进露出重置）', !E.isBuildingUnlocked(s2, 'lumberYard'))
    ok('飞升后仍然没有任何建筑可造（连聚灵阵都还没露面）', !E.isBuildingUnlocked(s2, 'spiritField'))
    ok('飞升后制作进度与自动开关清空', Object.keys(s2.craftProgress).length === 0 && Object.keys(s2.autoCraft).length === 0)
  }
}

export function reincarnation({ ok, close, section }) {
  section('转世（化神期起，清空范围与飞升相同）')
  {
    const { state, derived } = newGame()
    state.realm = REINCARNATE_REALM_INDEX - 1
    E.recompute(state, derived)
    ok('元婴期还不能转世', !E.canReincarnate(state), REALMS[state.realm].name)

    state.realm = REINCARNATE_REALM_INDEX
    E.recompute(state, derived)
    ok(
      '化神期即可转世（且此时还不能飞升）',
      E.canReincarnate(state) && !E.canAscend(state),
      REALMS[state.realm].name + ' / 飞升需 ' + REALMS[ASCEND_REALM_INDEX].name,
    )

    // 只统计结算时仍在宗的弟子。
    state.stats.lifeInsight = E.money(40000)
    state.disciples.total = 70
    E.recompute(state, derived)
    ok('70 人即使积累灵机也没有仙缘', E.reincarnationGain(state, derived).isZero())
    state.disciples.total = 71
    E.recompute(state, derived)
    const atShen = E.reincarnationGain(state, derived)
    state.realm = ASCEND_REALM_INDEX
    E.recompute(state, derived)
    const atDujie = E.ascensionGain(state, derived)
    ok('第 71 人贡献 1 点仙缘', atShen.eq(1))
    ok('相同人数与加成下转世和飞升收益相同', atDujie.eq(atShen))

    // 清空范围：与飞升完全一样（连修真 / 技艺·法宝 都不保留）
    const st = createInitialState()
    const dv = E.createDerived()
    E.recompute(st, dv)
    st.buildings.hut = { count: 1, on: true }
    st.buildings.mansion = { count: 9, on: true }
    st.upgrades.qiOrigin = true
    st.upgrades.qiArt = true
    st.treasureLevels.spiritBanner = 3
    st.resources.qi = E.money(1234)
    st.disciples.total = 92
    st.realm = REINCARNATE_REALM_INDEX
    st.karma = E.money(10)
    st.achievements.firstHut = true
    E.recompute(st, dv)
    const gain = E.reincarnationGain(st, dv)
    ok('92名弟子在宗的转世报价为22点', gain.eq(22))
    resetForReincarnation(st, gain)
    E.recompute(st, dv)
    ok('转世后境界回凡体', st.realm === 0, String(st.realm))
    const effectPreview = E.karmaMultipliers(E.money(10).plus(gain))
    ok('仙缘预览与重修后真实生产／仓储乘区一致', dv.karmaMult.eq(effectPreview.karmaMult) && dv.karmaStorageMult.eq(effectPreview.karmaStorageMult))
    const hugePreview = E.karmaMultipliers('1e1000')
    ok('仙缘生产与仓储均保持软上限', hugePreview.karmaMult.isFinite() && hugePreview.karmaMult.lte(1 + CONFIG.KARMA_BONUS_CAP) && hugePreview.karmaStorageMult.isFinite() && hugePreview.karmaStorageMult.lte(1 + CONFIG.KARMA_STORAGE_CAP))
    ok('转世后修真 / 技艺·法宝清空（与飞升一致）', Object.keys(st.upgrades).length === 0, Object.keys(st.upgrades).join(','))
    ok('转世后法宝等级清空', Object.keys(st.treasureLevels).length === 0)
    ok('转世后建筑 / 弟子 / 资源清空', Object.keys(st.buildings).length === 0 && st.disciples.total === 0 && E.moneyIsZero(st.resources.qi))
    ok('转世结算仙缘', E.moneyEq(st.karma, E.money(10).plus(gain)), String(st.karma))
    ok('转世计数与飞升计数分开', st.stats.reincarnations === 1 && (st.stats.ascensions || 0) === 0, '转世 ' + st.stats.reincarnations + ' / 飞升 ' + (st.stats.ascensions || 0))
    ok('成就与统计保留', st.achievements.firstHut === true)
  }
}

export function karmaSoftCap({ ok, close, section }) {
  section('道果与仙缘软上限（第 3 步）')
  {
    const { state, derived } = newGame()
    state.realm = ASCEND_REALM_INDEX
    state.stats.reincarnations = 0 // 转世不是门槛：一次都没转世也能飞升
    state.stats.lifeInsight = E.money(2e6)
    E.recompute(state, derived)
    const before = { dao: E.money(state.dao), mult: derived.daoMult, gain: E.ascensionGain(state, derived) }
    ok('飞升前没有道果', E.moneyIsZero(before.dao), String(before.dao))

    // 模拟一次飞升的结算（只跑重置函数，不动其它）
    resetForAscension(state, 0)
    E.recompute(state, derived)
    ok('飞升结一颗道果', E.moneyEq(state.dao, 1), String(state.dao))
    ok('道果余额不再提升全局产出，首颗永久开启自动化', E.moneyEq(derived.daoMult, 1) && derived.daoAutomation)

    // 固定在宗人数，比较不同道果余额
    const probe = (dao) => {
      const s3 = createInitialState()
      const d3 = E.createDerived()
      s3.realm = REINCARNATE_REALM_INDEX
      s3.disciples.total = 80
      s3.dao = E.money(dao)
      E.recompute(s3, d3)
      return E.reincarnationGain(s3, d3)
    }
    const g0 = probe(0)
    const g1 = probe(1)
    ok('道果余额不再改变仙缘结算', E.moneyEq(g1, g0), g0 + ' → ' + g1)

    // 仙缘软上限：前 75% 不打折，之后渐近到 +200%
    ok('软上限：小数值不打折', close(E.softCap(1, 2), 1, 1e-9), String(E.softCap(1, 2)))
    ok('软上限：超过 75% 后打折但仍在涨', E.moneyGt(E.softCap(1.8, 2), 1.5) && E.moneyLt(E.softCap(1.8, 2), 2), E.moneyToNumber(E.softCap(1.8, 2)).toFixed(3))
    ok('软上限：永远到不了上限', E.moneyLt(E.softCap(1000, 2), 2) && E.moneyGt(E.softCap(1000, 2), 1.99), E.moneyToNumber(E.softCap(1000, 2)).toFixed(4))

    const s4 = createInitialState()
    const d4 = E.createDerived()
    s4.karma = E.money(50)
    E.recompute(s4, d4)
    const low = d4.karmaMult
    s4.karma = E.money(500)
    E.recompute(s4, d4)
    const high = d4.karmaMult
    ok('仙缘加成随点数上涨但被压住（500 点 < 线性外推）',
      E.moneyLt(high, 1 + 500 * CONFIG.KARMA_BONUS_PER_POINT) && E.moneyGt(high, low),
      E.moneyToNumber(low).toFixed(2) + ' → ' + E.moneyToNumber(high).toFixed(2))
  }
}

export function breakthroughRisk({ ok, close, section }) {
  section('破境概率与失败结算')
  {
    const setup = (realm) => {
      const s = createInitialState(), d = E.createDerived()
      s.realm = realm
      s.stats.lifeInsight = E.money(200000)
      s.karma = E.money(50)
      s.dao = E.money(2)
      E.recompute(s, d)
      for (const id of Object.keys(s.resources)) s.resources[id] = E.money(100000)
      // 风险边界用例先备足当前境界的完整护道报价，避免调价后变成材料不足用例。
      const aids = Object.fromEntries((BREAKTHROUGH_AIDS[realm + 1] || []).map(aid => [aid.id, true]))
      for (const [id, amount] of Object.entries(E.breakthroughPreview(s, d, aids).cost)) {
        s.resources[id] = E.moneyMax(s.resources[id] ?? E.ZERO, amount)
      }
      return [s, d]
    }
    for (let realm = 0; realm < 10; realm++) {
      const [s, d] = setup(realm)
      const p = E.breakthroughPreview(s, d)
      ok(`境界${realm}基础概率遵守阶段`, close(p.baseChance, realm < 3 ? 0.95 : realm === 3 ? 0.70 : realm >= 7 ? 0.20 - (realm - 7) * 0.05 : 0.6 - (realm - 4) * 0.05))
      ok(`境界${realm}身死风险遵守金丹分界`, realm < 4 ? p.deathRisk === 0 : p.deathRisk > 0)
      ok(`境界${realm}退境风险遵守炼虚分界`, realm < 7 ? p.regressionRisk === 0 : close(p.regressionOnFailure + p.deathOnFailure, 1))
      const options = Object.fromEntries(p.availableAids.map(aid => [aid.id, true]))
      const aided = E.breakthroughPreview(s, d, options)
      ok(`目标境界${realm + 1}独立配置两组护道与香火`, p.availableAids.length === 3 && p.availableAids[2].cost.faith > 0)
      ok(`目标境界${realm + 1}满配概率符合设计`, close(aided.chance, realm < 3 ? 0.99 : realm === 3 ? 0.90 : realm === 7 ? 0.55 : realm === 8 ? 0.45 : realm === 9 ? 0.35 : 0.85 - (realm - 4) * 0.05) && close(p.maxChance, aided.chance))
      const expected = { ...E.realmCost(s, d, realm + 1) }
      for (const aid of p.availableAids) {
        for (const [res, amount] of Object.entries(aid.cost)) expected[res] = E.money(expected[res]).plus(amount)
      }
      ok(`目标境界${realm + 1}基础和辅助费用相加`, Object.entries(expected).every(([res, amount]) => close(aided.cost[res], amount)))
      for (const aid of p.availableAids) {
        for (const [res, amount] of Object.entries(aid.cost)) {
          const [poor, pd] = setup(realm)
          const base = E.realmCost(poor, pd, realm + 1)
          poor.resources[res] = E.money(base[res]).plus(amount).minus(1)
          const before = { ...poor.resources }
          ok(`目标境界${realm + 1}方案${aid.name}缺${res}不可支付`, !E.breakthrough(poor, pd, { [aid.id]: true }, () => { throw Error('不应掷骰') }) && Object.entries(before).every(([id, have]) => E.moneyEq(poor.resources[id], have)))
        }
      }
      const obsolete = Object.fromEntries((BREAKTHROUGH_AIDS[realm === 0 ? 10 : realm] || []).map(aid => [aid.id, true]))
      ok(`目标境界${realm + 1}不沿用其他境界方案`, close(E.breakthroughPreview(s, d, obsolete).chance, p.baseChance))
      // 所有护道加工品在冲关前即可解锁生产，不要求下一境的配方。
      for (const aid of p.availableAids) {
        for (const res of Object.keys(aid.cost)) {
          const recipe = CRAFTS.find(c => c.out === res)
          if (recipe) ok(`目标境界${realm + 1}的${res}可提前生产`, (recipe.needs?.realm || 0) <= realm)
        }
      }
    }
    const [early, ed] = setup(3)
    const ec = E.realmCost(early, ed, 4)
    ok('金丹70%边界失败不倒退、只扣突破材料', !E.breakthrough(early, ed, {}, () => 0.70) && early.realm === 3 && E.moneyEq(early.resources.pill, E.money(100000).minus(ec.pill)) && early.buffs.length === 0)
    const [golden, gd] = setup(3)
    ok('金丹低于70%边界时突破成功', E.breakthrough(golden, gd, {}, () => 0.699) && golden.realm === 4)
    const [s, d] = setup(4)
    const all = Object.fromEntries(BREAKTHROUGH_AIDS[5].map(aid => [aid.id, true]))
    const p = E.breakthroughPreview(s, d, all)
    ok('元婴护道叠加25个百分点且计入报价', close(p.chance, 0.85) && E.moneyEq(p.cost.faith, 250) && E.moneyEq(p.cost.immortalHerb, 8) && E.moneyEq(p.cost.arrayBase, REALMS[5].cost.arrayBase + 8) && !p.cost.talisman)
    const [capped, cd] = setup(0)
    const earlyOptions = Object.fromEntries(BREAKTHROUGH_AIDS[1].map(aid => [aid.id, true]))
    ok('成功率最高99%', E.breakthroughPreview(capped, cd, earlyOptions).chance === 0.99)
    const [poor, pd] = setup(4)
    poor.resources.faith = E.money(249)
    ok('辅助材料不足不支付、不掷骰', !E.breakthrough(poor, pd, all, () => { throw Error('不应掷骰') }) && E.moneyEq(poor.resources.qi, 100000))
    const beforeFailure = { ...s.resources }
    ok('元婴冲关失败境界不变', !E.breakthrough(s, d, all, () => 0.99) && s.realm === 4)
    {
      // 先扣当前基础与辅助费，仅对基础账单内的非灵气／灵机库存再没收2%。
      // 同时检查旧灵符等非本境基础材料不被误收，不能沿用旧账单字段。
      ok('失败扣基础与辅助材料及2%相关库存',
        ['spiritLiquid', 'daoNote', 'pill', 'arrayBase', 'faith', 'immortalHerb', 'talisman'].every(id => {
          const left = beforeFailure[id].minus(p.cost[id] || E.ZERO)
          const confiscated = Object.hasOwn(REALMS[5].cost, id) && !['qi', 'insight'].includes(id)
          return E.moneyEq(s.resources[id], confiscated ? left.times('0.98') : left)
        }))
    }
    ok('失败减产5%且有恢复期限', s.buffs.some(b => b.id === 'breakthroughInjury' && b.mult === -0.05 && b.until > Date.now()))
    E.breakthrough(s, d, {}, () => 0.99)
    ok('连续失败减产不叠加', s.buffs.filter(b => b.id === 'breakthroughInjury').length === 1)
    for (let realm = 4; realm <= 9; realm++) {
      const fatal = { 4: 0.01, 5: 0.02, 6: 0.03, 7: 0.10, 8: 0.15, 9: 0.20 }[realm]
      // 护道可带 deathReduce（渡劫「立愿应劫」），满配身死概率相应下调（见 CRAFT-PROGRESSION.md#材料研究与兼容）。
      const deathReduce = BREAKTHROUGH_AIDS[realm + 1].reduce((sum, aid) => sum + (aid.deathReduce || 0), 0)
      const expectedDeath = Math.max(0, fatal - deathReduce)
      const [below, bd] = setup(realm)
      const full = Object.fromEntries(BREAKTHROUGH_AIDS[realm + 1].map(aid => [aid.id, true]))
      const preview = E.breakthroughPreview(below, bd, full)
      ok(`境界${realm}满配身死风险符合调参`, close(preview.deathOnFailure, expectedDeath) && close(preview.deathRisk, (1 - preview.chance) * expectedDeath))
      let deathRoll = 0
      ok(`境界${realm}低于身死边界时强制重开`, !E.breakthrough(below, bd, full, () => deathRoll++ === 0 ? 0.99 : expectedDeath - 0.001) && below.realm === 0 && below.stats.breakthroughDeaths === 1)
      const [edge, edgeDerived] = setup(realm)
      let edgeRoll = 0
      ok(`境界${realm}身死边界及以上存活且遵守退境分界`, !E.breakthrough(edge, edgeDerived, full, () => edgeRoll++ === 0 ? 0.99 : fatal) && edge.realm === (realm < 7 ? realm : realm - 1) && edge.stats.breakthroughDeaths === 0)
      if (realm < 7) {
        ok(`境界${realm}身死同样减半仙缘且保留永久进度`, E.moneyEq(below.karma, E.money(50).plus(preview.deathKarma)) && E.moneyEq(below.dao, 2) && below.stats.reincarnations === 0 && below.stats.ascensions === 0 && E.moneyIsZero(below.resources.qi))
        ok(`境界${realm}存活失败只减产扣料不退境`, edge.buffs.some(b => b.id === 'breakthroughInjury' && b.mult === -0.05) && E.moneyEq(edge.stats.lifeInsight, 200000))
        continue
      }
      const [alive, ad] = setup(realm)
      alive.stats.bestRealm = realm
      const cost = E.realmCost(alive, ad, realm + 1)
      const material = Object.keys(cost).find(id => id !== 'qi' && id !== 'insight')
      const remaining = E.moneySubtract(alive.resources[material], cost[material])
      ok(`境界${realm}失败存活必退一境`, !E.breakthrough(alive, ad, {}, () => 0.99) && alive.realm === realm - 1)
      ok(`境界${realm}退境仍减产扣料并保留本世`, E.moneyEq(alive.resources[material], remaining.minus(remaining.times(0.02))) && alive.buffs.some(b => b.id === 'breakthroughInjury' && b.mult === -0.05) && alive.stats.bestRealm === realm && E.moneyEq(alive.stats.lifeInsight, 200000) && E.moneyEq(alive.karma, 50) && E.moneyEq(alive.dao, 2))
      ok(`境界${realm}退境后产出倍率立即更新`, ad.realmMult === REALMS[realm - 1].mult)
    }
    const [dead, dd] = setup(7)
    dead.achievements.firstQi = true
    dead.stats.bestRealm = 7
    dead.disciples.total = 81
    E.recompute(dead, dd)
    const gain = E.money('5.5')
    let roll = 0
    ok('炼虚失败可身死重开', !E.breakthrough(dead, dd, {}, () => roll++ === 0 ? 0.99 : 0) && dead.realm === 0)
    ok('只减半本次仙缘且不误计转世飞升', E.moneyEq(dead.karma, E.money(50).plus(gain)) && E.moneyEq(dead.dao, 2) && dead.stats.breakthroughDeaths === 1 && dead.stats.reincarnations === 0 && dead.stats.ascensions === 0)
    ok('身死保留历史、清空本世', dead.achievements.firstQi && dead.stats.bestRealm === 7 && E.moneyIsZero(dead.stats.lifeInsight) && E.moneyIsZero(dead.resources.pill) && dead.buffs.length === 0)
    const restored = parseImport(exportSave(dead))
    ok('身死记录可保存恢复', restored.stats.breakthroughDeaths === 1 && E.moneyEq(restored.karma, dead.karma) && E.moneyEq(restored.dao, 2))
    const [win, wd] = setup(4)
    ok('低于成功率时正常破境', E.breakthrough(win, wd, {}, () => 0.599) && win.realm === 5 && win.stats.bestRealm === 5)
  }
}
