import { createInitialState, resetForRebirth, resetForReincarnation, resetForAscension } from '../../src/game/state.js'
import * as E from '../engine-fixture.mjs'
import { CONFIG } from '../../src/data/config.js'
import { REINCARNATE_REALM_INDEX } from '../../src/data/realms.js'
import { KARMA_PERKS, KARMA_PERK_MAP } from '../../src/data/karmaShop.js'
import { serialize, parseImport, restoreSave } from '../../src/game/save.js'
import { advanceRebuild } from '../../src/game/systems/samsara.js'
import { newGame } from './fixtures.mjs'

/** 分别验证余额加成、真实消费、结算和持久化。 */
export function karmaShop({ ok, section }) {
  section('仙缘余额的生产与仓储软上限')
  const linear = E.karmaMultipliers(150)
  const capped = E.karmaMultipliers(200)
  const stock = E.karmaMultipliers(1000)
  ok('150 点恰好达到生产线性区末端', linear.karmaMult.eq('2.5'))
  ok('200 点生产加成递减，仓储仍线性', capped.karmaMult.eq('2.75') && capped.karmaStorageMult.eq('1.1'))
  ok('1000 点仓储加成递减，两种倍率均未突破上限', stock.karmaStorageMult.eq('1.4375') &&
    stock.karmaMult.gt(capped.karmaMult) && stock.karmaMult.lt(1 + CONFIG.KARMA_BONUS_CAP) &&
    stock.karmaStorageMult.lt(1 + CONFIG.KARMA_STORAGE_CAP))

  section('仙缘修持购买与双写扣费')
  {
    const { state: s, derived: d } = newGame()
    ok('无仙缘无轮迴时商店锁定', !E.karmaShopUnlocked(s))
    s.karma = E.money(100)
    s.resources.karma = s.karma
    ok('持有仙缘即解锁商店', E.karmaShopUnlocked(s))
    // 前置：因果田需 rebirths≥1
    ok('无轮迴时因果田前置不满足', !E.karmaNeedsMet(s, KARMA_PERK_MAP.karmaField.needs) &&
      E.karmaNeedsText(s, KARMA_PERK_MAP.karmaField.needs).join().includes('转世/飞升'))
    ok('缺前置拒绝购买且不扣款', !E.buyKarmaPerk(s, 'karmaField') && s.karma.eq(100))
    // 余额不足
    const poor = createInitialState()
    poor.karma = E.money(5)
    poor.resources.karma = poor.karma
    ok('余额不足拒绝购买且不扣款', !E.buyKarmaPerk(poor, 'foundationEcho') && poor.karma.eq(5) && poor.karmaProgression.levels.foundationEcho === 0)
    // 成功：双写扣费 + 等级 + 累计
    ok('首级道基共鸣花 8 仙缘', E.buyKarmaPerk(s, 'foundationEcho'))
    ok('购买后顶层与镜像双写同步', s.karma.eq(92) && s.resources.karma.eq(92), String(s.karma) + ' / ' + String(s.resources.karma))
    ok('等级与累计投入入账', s.karmaProgression.levels.foundationEcho === 1 && s.karmaProgression.totalSpent.eq(8))
    ok('报价按 1.5 精确增长', E.perkCost(s, 'foundationEcho').eq(12))
    // 超上限
    s.karmaProgression.levels.foundationEcho = 5
    s.karma = E.money(500)
    s.resources.karma = s.karma
    ok('满级拒绝购买且不扣款', !E.buyKarmaPerk(s, 'foundationEcho') && s.karma.eq(500))
  }

  {
    const { state: s, derived: d } = newGame()
    s.stats.bestRealm = 6
    s.karma = s.resources.karma = E.money(48)
    E.recompute(s, d)
    const before = d.karmaMult
    ok('首转购入宿慧与百工传承', E.buyKarmaPerk(s, 'pastLifeWisdom') && E.buyKarmaPerk(s, 'artisanLegacy'))
    E.recompute(s, d)
    ok('首笔投入保留产出，不保留仓储或可用余额', d.karmaMult.eq(before) &&
      d.karmaStorageMult.eq(1) && s.karma.isZero() && s.resources.karma.isZero() && s.karmaProgression.totalSpent.eq(48))
    const after = E.permanentMultipliers(s, E.money(150), E.ZERO, 0, 0, E.money(60))
    ok('累计最多计入50点，和余额共用产出软上限', after.karmaMult.eq('2.75') && after.karmaStorageMult.eq('1.075'))
  }

  section('效果接入：离线上限、仓储与建筑折扣')
  {
    const { state: s, derived: d } = newGame()
    s.karmaProgression.levels.dreamBreath = 3
    E.recompute(s, d)
    ok('梦息并入基础离线上限', d.offlineHours === CONFIG.OFFLINE_CAP_HOURS + 6, String(d.offlineHours))
    // 因果田乘在仙缘仓储乘区之上：120 点 ×1.06 基础 × 1.15（3 级）
    s.karma = E.money(120)
    s.resources.karma = s.karma
    s.karmaProgression.levels.karmaField = 3
    E.recompute(s, d)
    ok('因果田乘在仙缘仓储乘区之上', d.karmaStorageMult.eq(E.money('1.06').times('1.15')), String(d.karmaStorageMult))
    // 建筑折扣：道基共鸣 5 级 −15%
    const plain = createInitialState()
    const plainD = E.createDerived()
    E.recompute(plain, plainD)
    s.karmaProgression.levels.foundationEcho = 5
    E.recompute(s, d)
    const full = E.buildingCost(plain, 'hut', 1)
    const cut = E.buildingCost(s, 'hut', 1)
    ok('道基共鸣让建筑造价 ×0.85', cut.qi.eq(full.qi.times('0.85')) && cut.wood.eq(full.wood.times('0.85')),
      full.qi + '/' + full.wood + ' → ' + cut.qi + '/' + cut.wood)
    // maxAffordable 随折扣增加
    const probe = (st) => {
      st.resources.qi = E.money(350)
      st.resources.wood = E.money(1000)
      return E.maxAffordable(st, 'hut', 10)
    }
    const plainCount = probe(plain)
    const cutCount = probe(s)
    ok('同样资源下折扣可多买建筑', cutCount > plainCount, plainCount + ' → ' + cutCount)
    s.resources.qi = E.money(240)
    s.resources.wood = E.money(100)
    s.buildings.spiritField = { count: 1, on: true }
    E.recompute(s, d)
    ok('聚灵阵后可按折扣价建茅屋', E.buyBuilding(s, d, 'hut') === 1 &&
      s.resources.qi.eq(E.money(240).minus(cut.qi)) && s.resources.wood.eq(E.money(100).minus(cut.wood)))
    ok('拆除返还折后造价的一半', E.sellBuilding(s, d, 'hut') === 1 &&
      s.resources.qi.eq('176.25') && s.resources.wood.eq('74.5'))
  }

  section('结算接入：前世账簿与安魂符')
  {
    const setup = (levels) => {
      const s = createInitialState()
      const d = E.createDerived()
      s.realm = REINCARNATE_REALM_INDEX
      s.disciples.total = 98
      Object.assign(s.karmaProgression.levels, levels)
      E.recompute(s, d)
      return { s, d }
    }
    const base = setup({})
    ok('基准：98 人转世得 28 点', E.reincarnationGain(base.s, base.d).eq(28), String(E.reincarnationGain(base.s, base.d)))
    const ledger = setup({ insightLedger: 4 })
    ok('前世账簿满级让结算 ×1.32（28 → 36.96）', E.reincarnationGain(ledger.s, ledger.d).eq(36.96), String(E.reincarnationGain(ledger.s, ledger.d)))
    const charm = setup({ deathCharm: 3 })
    ok('安魂符满级让身死保留从 50% 升至 62%（14 → 17.36）',
      E.breakthroughPreview(charm.s, charm.d, {}).deathKarma.eq(17.36) &&
      E.breakthroughPreview(base.s, base.d, {}).deathKarma.eq(14),
      String(E.breakthroughPreview(base.s, base.d, {}).deathKarma) + ' → ' + String(E.breakthroughPreview(charm.s, charm.d, {}).deathKarma))
  }

  section('轮回保留与开局物资')
  {
    const { state: s } = newGame()
    s.karma = E.money(50)
    s.resources.karma = s.karma
    s.stats.reincarnations = 1
    s.karmaProgression.levels.heirloomRelics = 2
    s.karmaProgression.levels.samsaraPact = 1
    s.karmaProgression.totalSpent = E.money(30)
    resetForReincarnation(s, 20)
    ok('转世后修持等级与累计投入保留', s.karmaProgression.levels.heirloomRelics === 2 &&
      s.karmaProgression.levels.samsaraPact === 1 && s.karmaProgression.totalSpent.eq(30))
    ok('随身遗物 2 级发放开局灵气 80 / 灵机 30', s.resources.qi.eq(80) && s.resources.insight.eq(30) && s.seen.qi === true,
      s.resources.qi + '/' + s.resources.insight)
    ok('转世后轮迴计数解锁 rebirths≥2 条目', E.rebirthCount(s) === 2 && E.karmaNeedsMet(s, KARMA_PERK_MAP.samsaraPact.needs))
    // 飞升与身死路径同样保留
    const a = createInitialState()
    a.karmaProgression.levels.dreamBreath = 4
    resetForAscension(a, 0)
    ok('飞升后修持等级保留', a.karmaProgression.levels.dreamBreath === 4)
    const dd = createInitialState()
    dd.karmaProgression.levels.deathCharm = 2
    resetForRebirth(dd, 0, 'death')
    ok('身死后修持等级保留且计入身死次数', dd.karmaProgression.levels.deathCharm === 2 && dd.stats.breakthroughDeaths === 1)
  }

  section('燃缘、道树与跨世重建')
  {
    const { state: s, derived: d } = newGame()
    s.karma = s.resources.karma = E.money('290.5')
    s.stats.bestRealm = 5
    ok('普通飞升前不能燃缘，法契不可跳过', !E.burnKarma(s) && !E.buyKarmaPerk(s, 'rebuildAuto'))
    s.stats.ascensions = 1
    ok('取得重建与开局修持', ['rebuildPact', 'rebuildAuto', 'rebuildArts', 'travelPack'].every(id => E.buyKarmaPerk(s, id)))
    const after = E.burnPreview(s, d)
    ok('全额燃缘一次，双写清零且不重复计投入', E.burnKarma(s) && !E.burnKarma(s) && s.karma.isZero() &&
      s.resources.karma.isZero() && s.burnedKarma.eq('110.5') && s.karmaProgression.totalSpent.eq(180))
    E.recompute(s, d)
    ok('燃缘预览与结算一致，累计修持仅保留前50点', d.karmaMult.eq(E.money('1.5').times('1.221')) && d.karmaMult.eq(after.karmaMult) &&
      d.karmaStorageMult.eq('1.01105') && d.karmaStorageMult.eq(after.karmaStorageMult))
    s.samsara.shopOpen = true
    s.dao = s.resources.dao = E.money(10)
    ok('道树不能跳级', !E.buyDaoPerk(s, d, 'daoTree2') && E.buyDaoPerk(s, d, 'daoTree1') && s.dao.eq(7))
    s.upgrades.spiritBanner = true
    s.treasureLevels.spiritBanner = 2
    resetForReincarnation(s, 100)
    const saved = serialize(s)
    const restored = parseImport(JSON.stringify(saved))
    ok('燃缘按金额持久化，结构冲突恢复时保留', saved.burnedKarma === '110.5' &&
      restoreSave({ ...saved, rebuild: [] }).burnedKarma.eq('110.5'))
    E.recompute(restored, d)
    ok('道树只放大余额，行囊不重复发放', d.karmaMult.eq(E.money('2.55').times('1.221')) &&
      restored.resources.wood.eq(60) && restored.resources.stone.eq(40))
    ok('重建自启只继承祭炼目标', restored.rebuild.active && restored.rebuild.treasures.spiritBanner === 2 && !restored.treasureLevels.spiritBanner)
    restored.upgrades.spiritBanner = true
    Object.assign(restored.resources, E.refineCost(restored, 'spiritBanner'))
    ok('重建按真实费用只祭炼一级', advanceRebuild(restored, d) && restored.treasureLevels.spiritBanner === 1 && restored.resources.insight.isZero())
  }

  section('存档兼容与损坏保护')
  {
    const { state: s } = newGame()
    s.karma = E.money(64)
    s.resources.karma = s.karma
    s.karmaProgression.levels.foundationEcho = 3
    s.karmaProgression.levels.dreamBreath = 2
    s.karmaProgression.totalSpent = E.money(60)
    const payload = serialize(s)
    const restored = parseImport(JSON.stringify(payload))
    ok('修持等级与累计投入随存档往返', restored.karmaProgression.levels.foundationEcho === 3 &&
      restored.karmaProgression.levels.dreamBreath === 2 && restored.karmaProgression.totalSpent.eq(60))
    // 旧档（v3 无 karmaProgression 字段）：等级全 0、新乘区生效
    const legacy = { ...payload }
    delete legacy.karmaProgression
    delete legacy.burnedKarma
    delete legacy.rebuildOptions
    delete legacy.rebuildSlot
    const old = parseImport(JSON.stringify(legacy))
    ok('旧档燃缘为零，重建保存槽为空', old.burnedKarma.isZero() && old.rebuildSlot === null && old.rebuildOptions.treasures)
    ok('旧档缺失切片补默认等级 0', old.karmaProgression.levels.foundationEcho === 0 &&
      KARMA_PERKS.every(meta => (old.karmaProgression.levels[meta.id] | 0) === 0))
    const oldD = E.createDerived()
    E.recompute(old, oldD)
    ok('旧档载入后新乘区生效（64 点 ×1.64）', oldD.karmaMult.eq('1.64'), String(oldD.karmaMult))
    // 结构损坏：阻止加载
    let rejected = false
    try { parseImport(JSON.stringify({ ...payload, karmaProgression: { levels: [] } })) } catch { rejected = true }
    ok('levels 结构损坏阻止加载', rejected)
    rejected = false
    try { parseImport(JSON.stringify({ ...payload, karmaProgression: 'broken' })) } catch { rejected = true }
    ok('切片整体损坏阻止加载', rejected)
    // 等级越界与未知 id 由归一化夹回
    const dirty = { ...payload, karmaProgression: { version: 1, levels: { foundationEcho: 99, nonsense: 5 }, totalSpent: '-3' } }
    const cleaned = parseImport(JSON.stringify(dirty))
    ok('越界等级夹回上限、未知条目丢弃、负投入归零', cleaned.karmaProgression.levels.foundationEcho === 5 &&
      !('nonsense' in cleaned.karmaProgression.levels) && cleaned.karmaProgression.totalSpent.isZero())
  }
}
