import { createInitialState, normalizeState, resetForReincarnation } from '../../src/game/state.js'
import * as E from '../engine-fixture.mjs'
import { RESOURCE_GROUPS, VISIBLE_RESOURCES } from '../../src/data/resources.js'
import { exportSave, parseImport, serialize, createSaveRepository, SAVE_KEY, LEGACY_SAVE_KEY } from '../../src/game/save.js'
import { newGame } from './fixtures.mjs'
import { CONFIG } from '../../src/data/config.js'

export function saveSerialization({ ok, close, section }) {
  section('存档序列化')
  {
    const { state, derived } = newGame()
    state.resources.qi = E.money(1234.5)
    state.resources.stone = E.money(42)
    state.buildings = { hut: { count: 7, on: true } }
    state.disciples.total = 9
    state.upgrades.qiArt = true
    state.achievements.firstHut = true
    state.realm = 3
    state.karma = E.money(12)
    state.ui.collapsedResourceGroups = { basic: true, materials: true }
    state.log = Array.from({ length: 130 }, (_, i) => ({ id: i, at: Date.now(), text: `log-${i}`, kind: 'info' }))

    const text = exportSave(state)
    ok('导出得到可复制文本', typeof text === 'string' && text.length > 20)
    const parsed = parseImport(text)
    ok('导入后资源一致', close(parsed.resources.qi, 1234.5))
    ok('导入后建筑一致', parsed.buildings.hut.count === 7)
    ok('导入后境界一致', parsed.realm === 3)
    ok('导入后仙缘一致', E.moneyEq(parsed.karma, 12))
    ok('资源折叠偏好随导出导入保留', parsed.ui.collapsedResourceGroups.basic && parsed.ui.collapsedResourceGroups.materials)
    ok('存档仅保留最近100条纪事且顺序不变', CONFIG.LOG_DISPLAY_LIMIT === 100 &&
      parsed.log.length === 100 && parsed.log[0].text === 'log-0' && parsed.log.at(-1).text === 'log-99', `实际 ${parsed.log.length}`)
    ok('导入后不含内存字段 __max', parsed.__max === undefined)

    const json = JSON.stringify(parsed)
    const again = normalizeState(JSON.parse(json))
    ok('二次序列化稳定', again.realm === 3 && E.moneyEq(again.resources.stone, 42))

    let threw = false
    try {
      parseImport('这不是存档')
    } catch (err) {
      threw = true
    }
    ok('非法存档会抛错', threw)
  }
  {
    const state = createInitialState()
    state.buildings = { communalHall: { count: 2 }, quietGarden: { count: 2, on: false }, meditationPool: { count: 2 }, livingCourt: { count: 1 } }
    state.upgrades.calmMind = true
    state.rebuild.buildings = { communalHall: 10, quietGarden: 10, meditationPool: 10, livingCourt: 1 }
    state.rebuildSlot = { buildings: { meditationPool: 3, cleansingBath: 2 } }
    state.stats.buildingsBuilt = 7
    state.resources.wood = E.money(200)
    const migrated = parseImport(exportSave(state))
    ok('旧宜居建筑及重建目标移除，保留其他目标并同步计数',
      ['communalHall', 'quietGarden', 'meditationPool'].every(id => !migrated.buildings[id] && !migrated.rebuild.buildings[id]) &&
      migrated.rebuild.buildings.livingCourt === 1 && migrated.stats.buildingsBuilt === 1)
    ok('旧档保留静心诀，备用重建方案只移除静心池', migrated.upgrades.calmMind &&
      !migrated.rebuildSlot.buildings.meditationPool && migrated.rebuildSlot.buildings.cleansingBath === 2)
    const expected = { wood: '617.6', cutStone: '139.2', herb: '1382', ironMortar: '14.28', plank: '19.04',
      immortalHerb: '46.8', spiritMortar: '13.8', arrayBase: '4.6' }
    ok('旧宜居建筑按原累计参考造价退款，超仓材料和小数保留', Object.entries(expected)
      .every(([id, amount]) => migrated.resources[id].eq(amount) && migrated.peak[id].eq(amount) && migrated.seen[id]))
    const reloaded = parseImport(exportSave(migrated))
    ok('已迁移存档重新导入不重复退款或添加纪事', Object.entries(expected).every(([id, amount]) => reloaded.resources[id].eq(amount)) &&
      reloaded.logSeq === migrated.logSeq && reloaded.log.length === migrated.log.length)
  }
  {
    const state = createInitialState()
    state.resources.daoHeart = E.money('0.8')
    state.faithProgression.cultivation.realmDevotion = 3
    state.faithProgression.totalDaoHeart = E.money('7.8')
    state.__debugProductionBoost = true
    const payload = serialize(state)
    const restored = parseImport(JSON.stringify(payload))
    ok('道心余额、累计与永久等级保存恢复', restored.resources.daoHeart.eq('0.8') &&
      restored.faithProgression.totalDaoHeart.eq('7.8') && restored.faithProgression.cultivation.realmDevotion === 3)
    ok('DEBUG产出开关不进入存档', !('__debugProductionBoost' in payload) && restored.__debugProductionBoost === undefined)
    const missing = { ...payload }
    delete missing.faithProgression
    ok('同代缺失香火切片补默认值', parseImport(JSON.stringify(missing)).faithProgression.cultivation.realmDevotion === 0)
    for (const conflict of [
      { faithProgression: [] },
      { faithProgression: { ...payload.faithProgression, cultivation: [] } },
      { faithProgression: { ...payload.faithProgression, rituals: 'broken' } },
      { resources: [] }, { version: 999 }, { ruleset: 'legacy' },
    ]) {
      const raw = JSON.stringify({ ...payload, ...conflict })
      const records = new Map([[SAVE_KEY, raw], [LEGACY_SAVE_KEY, 'original legacy payload']])
      const repo = createSaveRepository({ storage: {
        getItem: key => records.get(key) ?? null,
        setItem: (key, value) => records.set(key, value),
      }, warn: () => {} })
      const label = JSON.stringify(conflict)
      ok('损坏或异代档阻止加载与写回：' + label, repo.load() === null && !!repo.loadError &&
        repo.save(state) === false && records.get(SAVE_KEY) === raw && records.get(LEGACY_SAVE_KEY) === 'original legacy payload')
      let rejected = false
      try { parseImport(raw) } catch { rejected = true }
      ok('损坏或异代导入拒绝且不改当前局：' + label, rejected && state.resources.daoHeart.eq('0.8') &&
        state.faithProgression.cultivation.realmDevotion === 3)
    }
  }
}
