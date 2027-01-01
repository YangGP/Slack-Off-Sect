/**
 * 把 src/data/*.js 的内容导出成 Markdown 表格，写成 docs/TABLES.md。
 * 用法：npm run docs:tables   （也可以 `node tools/dump-tables.mjs 别处.md` 指定输出）
 */
import { writeFileSync } from 'node:fs'
import { BUILDINGS, BUILDING_GROUPS } from '../src/data/buildings.js'
import { JOBS } from '../src/data/jobs.js'
import { CULTIVATION, ALL_UPGRADES } from '../src/data/upgrades.js'
import { TECHNIQUES } from '../src/data/techniques.js'
import { TREASURES } from '../src/data/treasures.js'
import { RITUALS, CULTIVATION as FAITH_CULTIVATION } from '../src/data/faith.js'
import { CRAFTS } from '../src/data/crafts.js'
import { REALMS, BREAKTHROUGH_AIDS, realmProductionBase } from '../src/data/realms.js'
import { RESOURCES } from '../src/data/resources.js'
import { ACHIEVEMENTS, ACHIEVEMENT_REWARD } from '../src/data/achievements.js'
import { EVENTS, EVENT_LEVELS, getEventLevel } from '../src/data/events.js'
import { PROCESSING_STATIONS, PROCESSING_STATION_MAP, RECIPE_STATIONS } from '../src/data/industry.js'
import { PRODUCTION_STAGES } from '../src/data/productionStages.js'
import { WORLD_RECIPES, WORLD_FACILITIES, WORLD_FACILITY_MAP } from '../src/data/worldFacilities.js'
import { WORLD_MAP, DAO_PERKS, DAO_PERK_MAP } from '../src/data/samsara.js'
import { KARMA_PERKS, KARMA_PERK_MAP } from '../src/data/karmaShop.js'
import { DISCIPLE_GROWTH, CULTIVATION_ITEMS, DISCIPLE_AIDS, SPIRITUAL_ROOTS } from '../src/data/disciples.js'
import { CONTRIBUTION_W, CONTRIBUTION_S, HERITAGE_TIERS, BOOK_NAMES, BOOK_PRICES, BOOK_MAX_LEVEL, BOOK_FLOOR_TIERS, BOOK_LEVEL_PRICE, MARROW_PATH, MARROW_STEP_COST } from '../src/data/discipleProgression.js'

const res = (id) => RESOURCES.find((r) => r.id === id)?.name || id

// 收集所有输出：既打到终端，也写成 docs/TABLES.md
const chunks = []
function emit(...args) {
  const line = args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')
  chunks.push(line)
}
function flush(file) {
  const head = [
    '# 全量数据表（TABLES）',
    '',
    '这份文件由 `npm run docs:tables` 从 `src/data/*.js` **直接生成**，请勿手改；',
    '设计与规则在 [DESIGN.md](./DESIGN.md)，后续工作见 [ROADMAP.md](./ROADMAP.md)。',
    '',
    '---',
    '',
    '',
  ].join('\n')
  writeFileSync(file, head + chunks.join('\n') + '\n')
  console.log(`已写入 ${file}（${chunks.length} 行）`)
}
const bname = (id) => BUILDINGS.find((b) => b.id === id)?.name || id
const uname = (id) => ALL_UPGRADES.find((u) => u.id === id)?.name || id
const jname = (id) => JOBS.find((j) => j.id === id)?.name || id

const cost = (c) => Object.entries(c).map(([k, v]) => `${res(k)} ${v}`).join(' + ')
const needs = (n) => {
  if (!n) return '—'
  const out = []
  if (n.building) out.push(`${bname(n.building.id)} ≥ ${n.building.count}`)
  if (n.anyBuildings) out.push(n.anyBuildings.map(b => `${bname(b.id)} ≥ ${b.count}`).join(' 或 '))
  if (n.buildings) for (const b of n.buildings) out.push(`${bname(b.id)} ≥ ${b.count}`)
  if (n.upgrade) out.push(`《${uname(n.upgrade)}》`)
  if (n.upgrades) for (const u of n.upgrades) out.push(`《${uname(u)}》`)
  if (n.realm != null) out.push(`境界 ≥ ${REALMS[n.realm].name}`)
  if (n.recipes) out.push(n.recipes.map(id => CRAFTS.find(c => c.id === id)?.name || id).join('、') + '配方已开放')
  if (n.world) out.push(`${WORLD_MAP[n.world]?.name || n.world}采集点≥1`)
  if (n.worldFacility) out.push(`建成${WORLD_FACILITY_MAP[n.worldFacility.id]?.name || n.worldFacility.id}`)
  if (n.ritual) for (const [id, level] of Object.entries(n.ritual)) out.push(`《${RITUALS.find(r => r.id === id)?.name || id}》≥ ${level} 级`)
  return out.join('、')
}
const effects = (e) => {
  if (!e) return '—'
  const out = []
  const pct = (v) => `${Math.round(v * 10000) / 100}%`
  if (e.prod) out.push('产 ' + Object.entries(e.prod).map(([k, v]) => `${res(k)} +${v}/s`).join(' '))
  if (e.ratio) out.push('率 ' + Object.entries(e.ratio).map(([k, v]) => `${res(k)} +${pct(v)}`).join(' '))
  if (e.ratioAll) out.push(`全局 +${pct(e.ratioAll)}`)
  if (e.jobRatio) out.push('职 ' + Object.entries(e.jobRatio).map(([k, v]) => `${jname(k)} +${pct(v)}`).join(' '))
  if (e.storage) out.push('储 ' + Object.entries(e.storage).map(([k, v]) => `${res(k)} +${v}`).join(' '))
  if (e.storageRatio) out.push('仓容 ' + Object.entries(e.storageRatio).map(([k, v]) => `${res(k)} +${pct(v)}`).join(' '))
  if (e.buildingStorageRatio) out.push(Object.entries(e.buildingStorageRatio).map(([id, v]) =>
    `${BUILDINGS.find(b => b.id === id)?.name || id}自身仓容 +${pct(v)}`).join(' '))
  if (e.storageAll) out.push(`通用仓储 +${e.storageAll}（仅有限资源）`)
  if (e.maxDisciples) out.push(`弟子 +${e.maxDisciples}`)
  if (e.habitability) out.push(`宜居度 +${e.habitability}`)
  if (e.habitabilityPerHousing) out.push(`每个已入住名额宜居度 +${e.habitabilityPerHousing}（不超过居所容量）`)
  if (e.habitabilityPerBath) out.push(`每座净身灵池宜居度 +${e.habitabilityPerBath}`)
  if (e.consumeRatio) out.push(`消耗 −${pct(e.consumeRatio)}`)
  if (e.craftBonus) out.push(`制作 +${pct(e.craftBonus)}`)
  if (e.craftBonusByResource) for (const [id, value] of Object.entries(e.craftBonusByResource)) out.push(`${res(id)}制作 +${pct(value)}`)
  if (e.processingFuelDiscount) for (const [id, value] of Object.entries(e.processingFuelDiscount)) out.push(`${PROCESSING_STATION_MAP[id]?.name || id}动力费用 −${pct(value)}`)
  if (e.processingCoolingBonus) out.push(`加工冷却 +${e.processingCoolingBonus}`)
  if (e.processingCoolingRatio) out.push(`晶核阵冷却容量 +${pct(e.processingCoolingRatio)}`)
  if (e.craftSpeedByRecipe) for (const [id, value] of Object.entries(e.craftSpeedByRecipe)) out.push(`${CRAFTS.find(c => c.id === id)?.name || id}加工效率 +${pct(value)}（金丹起）`)
  if (e.craftCostReduction) for (const [id, value] of Object.entries(e.craftCostReduction)) out.push(`${CRAFTS.find(c => c.id === id)?.name || id}每份耗料 −${pct(value)}（保留小数）`)
  if (e.huntSuccessBonus) out.push(`猎杀成功率 +${Math.round(e.huntSuccessBonus * 100)} 个百分点`)
  if (e.huntYieldBonus) out.push(`猎杀收获 +${pct(e.huntYieldBonus)}`)
  if (e.huntInjuryReduction) out.push(`猎杀受伤率 −${pct(e.huntInjuryReduction)}（各来源合计最多减免80%，不降低死亡率）`)
  if (e.huntCostReduction) out.push(`猎杀信符消耗 −${pct(e.huntCostReduction)}`)
  if (e.fortuneBonus) out.push(`互市机缘 +${Math.round(e.fortuneBonus * 100)} 个百分点（总概率封顶35%）`)
  if (e.disasterGuard) out.push(`灾损 −${pct(e.disasterGuard)}`)
  if (e.disasterGuardByResource) for (const [id, value] of Object.entries(e.disasterGuardByResource)) out.push(`${res(id)}灾损额外减免 ${pct(value)}（合计上限80%）`)
  if (e.ascendBonus) out.push(`转世／飞升仙缘 +${pct(e.ascendBonus)}`)
  if (e.arrivalBonus) out.push(`弟子前来间隔 −${pct(e.arrivalBonus)}`)
  if (e.breakthroughDiscount) out.push(`破境 −${pct(e.breakthroughDiscount)}`)
  // 突破失败后身死减免（香火线《凝愿护身》）：与 effectsText.js 同步。
  if (e.tribulationSafety) out.push(`突破失败后身死概率 −${pct(e.tribulationSafety).replace('%', ' 个百分点')}（最低0%）`)
  if (e.offlineHours) out.push(`离线 +${e.offlineHours}h`)
  if (e.karmaRatio) out.push(`仙缘产出乘区固定 +${pct(e.karmaRatio)}`)
  if (e.autoCraft) out.push('自动制作')
  if (e.autoCondenseLiquid) out.push('节气满仓自动凝液（需凝气化液）')
  if (e.discipleTraining) out.push('解锁弟子服丹与个人护道')
  if (e.autoTalentJobs) out.push('按岗位专长自动分工（弟子页可暂停）')
  if (e.recruitMode) out.push('解锁主动招募（礼聘档位越高天赋越好、起点境界越高）')
  if (e.unlockBuildings?.length) out.push('解锁 ' + e.unlockBuildings.map(bname).join('/'))
  return out.join('；')
}

emit('## A.1 资源\n')
emit('| 资源 | id | 基础上限 | 通用扩仓比例 | 隐藏 | 说明 |')
emit('| --- | --- | --- | --- | --- | --- |')
for (const r of RESOURCES) {
  emit(
    `| ${r.name} | \`${r.id}\` | ${r.baseMax === Infinity ? '∞' : r.baseMax} | ${(r.storageWeight ?? 1) * 100}% | ${r.hidden ? '是' : '否'} | ${r.desc} |`,
  )
}

emit('\n## A.2 职位\n')
emit('| 职位 | id | 产出 | 每人每秒 | 解锁 |')
emit('| --- | --- | --- | --- | --- |')
for (const j of JOBS) {
  const outputs = [{ resource: j.resource, base: j.base, building: j.building }, ...(j.additionalOutputs || []), ...(j.secondary ? [j.secondary] : [])]
  const output = outputs.map(o => res(o.resource)).join(' + ')
  const rate = outputs.map(o => `${o.building ? (o.perBuilding ? '每座启用的' + bname(o.building) + '增加' : bname(o.building) + '启用时') : ''}${o.base}${res(o.resource)}`).join('；')
  emit(`| ${j.name} | \`${j.id}\` | ${output} | ${rate} | ${j.unlocked ? '初始' : needs(j.needs)} |`)
}

emit('\n## A.3 建筑\n')
for (const g of BUILDING_GROUPS) {
  emit(`### ${g.name}（${g.hint}）\n`)
  emit('| 建筑 | id | 基础造价 | 涨价 | 效果 | 解锁 |')
  emit('| --- | --- | --- | --- | --- | --- |')
  for (const b of BUILDINGS.filter((x) => x.group === g.id)) {
    const up = b.upkeep
      ? '维护 ' + Object.entries(b.upkeep).map(([k, v]) => `${res(k)} −${v}/s`).join(' ')
      : ''
    const boost = b.boost ? `可选注灵：需《${uname(b.boost.upgrade)}》，持续消耗${Object.entries(b.boost.upkeep).map(([k, v]) => `${res(k)} ${v}/秒·座`).join('、')}，满供时矿工灵石采出×${b.boost.multiplier}，默认关闭` : ''
    const eff = [effects(b.effects), up, boost].filter((x) => x && x !== '—').join('；') || '—'
    emit(`| ${b.name} | \`${b.id}\` | ${cost(b.cost)} | ${b.priceRatio} | ${eff} | ${needs(b.needs)} |`)
  }
  emit('')
}

emit('## A.4 修真（研究 / 解锁层）\n')
emit('| 修真 | id | 花费 | 效果 | 解锁 |')
emit('| --- | --- | --- | --- | --- |')
for (const u of CULTIVATION.filter((x) => x.page !== 'faith')) {
  emit(
    `| ${u.name} | \`${u.id}\` | ${cost(u.cost)} | ${[effects(u.effects), u.note].filter(Boolean).join('；')} | ${needs(u.needs)} |`,
  )
}

emit('\n## A.5 技艺（自己练的手艺）\n')
emit('| 技艺 | id | 花费 | 效果 | 解锁 |')
emit('| --- | --- | --- | --- | --- |')
for (const t of TECHNIQUES.filter((x) => x.kind !== 'treasure' && x.page !== 'faith')) {
  emit(`| ${t.name} | \`${t.id}\` | ${cost(t.cost)} | ${effects(t.effects) || t.effectDesc || '—'} | ${needs(t.needs)} |`)
}

emit('\n## A.6 法宝（由技艺解锁的专攻器具）\n')
emit('炼成只花材料；祭炼支付炼成材料、祭炼基础灵机及达标后的附加材料，祭炼 n 级效果 ×(1 + 0.3n)，费用按当前等级以 1.7 倍递增，无等级硬上限。标注「祭炼N级解锁」的效果须祭炼达标才生效。旧档已炼成记录与祭炼等级保留，直接采用新效果，不退款或补扣。\n')
emit('| 法宝 | id | 炼成花费 | 祭炼基础灵机 | 效果 | 解锁 |')
emit('| --- | --- | --- | --- | --- | --- |')
for (const t of TREASURES.filter((x) => x.page !== 'faith')) {
  const upkeep = t.upkeep ? '；满供消耗 ' + Object.entries(t.upkeep).map(([r, n]) => `${res(r)} ${n}/s`).join('、') + '（随祭炼增长，缺供按比例停效）' : ''
  const unlocks = (t.refineUnlocks || []).map(r => `祭炼${r.level}级解锁：${r.desc}`).join('；')
  emit(`| ${t.name} | \`${t.id}\` | ${cost(t.cost)} | ${t.refine?.insight || 0} | ${[effects(t.effects), unlocks].filter(Boolean).join('；')}${upkeep} | ${needs(t.needs)} |`)
}
emit('\n进阶祭炼附加材料：达到指定层数后开始支付，按1.7倍逐层递增，基础祭炼费用照常支付。\n')
emit('| 法宝 | 第几次祭炼起 | 起始附加材料 |')
emit('| --- | --- | --- |')
for (const t of TREASURES.filter(t => t.refine?.materials)) emit(`| ${t.name} | ${(t.refine.materialFromLevel || 0) + 1} | ${cost(t.refine.materials)} |`)

emit('\n## A.6b 香火修持（D7）\n')
emit('香火 → 愿力 → 道心。一次性条目在香火页购买；本世仪轨随本世清空，永久修持跨轮回保留。\n')
emit('| 条目 | id | 类型 | 花费 | 效果 | 前置 |')
emit('| --- | --- | --- | --- | --- | --- |')
for (const u of ALL_UPGRADES.filter((x) => x.page === 'faith')) {
  emit(`| ${u.name} | \`${u.id}\` | 本世一次性 | ${cost(u.cost)} | ${[effects(u.effects) || u.effectDesc, u.note].filter(Boolean).join('；') || '—'} | ${needs(u.needs)} |`)
}
for (const u of RITUALS) {
  emit(`| ${u.name} | \`${u.id}\` | 本世仪轨 | 愿力 ${u.baseCost} × 1.6^l | ${u.desc} | ${REALMS[u.needs.realm]?.name}、《${uname(u.needs.upgrade)}》 |`)
}
for (const u of FAITH_CULTIVATION) {
  emit(`| ${u.name} | \`${u.id}\` | 永久修持 | 道心 ${u.baseCost} × 2^l | ${u.desc} | ${REALMS[u.needs.realm]?.name}、《${uname(u.needs.upgrade)}》 |`)
}
const faithTreasures = ALL_UPGRADES.filter(u => u.page === 'faith' && u.kind === 'treasure')
if (faithTreasures.length) {
  emit('\n香火页法宝（炼成后仍可祭炼，费用按 1.7 倍增长）：\n')
  emit('| 法宝 | id | 炼成花费 | 祭炼基础灵机 | 效果 | 前置 |')
  emit('| --- | --- | --- | --- | --- | --- |')
  for (const t of faithTreasures) emit(`| ${t.name} | \`${t.id}\` | ${cost(t.cost)} | ${t.refine?.insight || 0} | ${effects(t.effects)} | ${needs(t.needs)} |`)
  const withMaterials = faithTreasures.filter(x => x.refine?.materials)
  emit('\n祭炼费用 = 炼成费用中的材料 ×1.7^当前等级 + 灵机 ×1.7^当前等级。\n')
  if (withMaterials.length) {
    emit('| 法宝 | 第几次祭炼起 | 起始附加材料 |')
    emit('| --- | --- | --- |')
    for (const t of withMaterials) emit(`| ${t.name} | ${(t.refine.materialFromLevel || 0) + 1} | ${cost(t.refine.materials)} |`)
  }
}
emit('')

emit('\n## A.7 制作配方\n')
emit('秒数为自动加工基础间隔；实际间隔除以境界加工速度，手动制作瞬时完成。每份收益另乘通用与专业制作加成，普通生产倍率不直接提高配方收益。\n')
emit('| 配方 | id | 基础产出 | 花费 | 基础秒数 | 解锁 |')
emit('| --- | --- | --- | --- | --- | --- |')
for (const c of CRAFTS) {
  const unlock = c.manualOnly ? '猎杀页合成' : c.unlocked ? '初始' : needs(c.needs)
  emit(`| ${c.name} | \`${c.id}\` | ${res(c.out)} ×${c.amount} | ${cost(c.cost)} | ${c.manualOnly ? '—' : c.time} | ${unlock} |`)
}

emit('\n## A.8 境界\n')
emit('| 境界 | 全局倍率 | 破境花费 |')
emit('| --- | --- | --- |')
for (const r of REALMS) emit(`| ${r.name} | ×${realmProductionBase(r.mult)} | ${r.cost ? cost(r.cost) : '—'} |`)

emit('\n### 可选护道材料\n')
emit('护道费用另加于基础破境费用，不享受破境折扣。各组可选并可叠加，失败投料不退回；加成为成功率百分点。完整概率与失败规则见 [DESIGN](DESIGN.md)。\n')
emit('| 目标境界 | 方案 | 材料要求 | 成功率加成 |')
emit('| --- | --- | --- | --- |')
for (const [index, aids] of Object.entries(BREAKTHROUGH_AIDS)) {
  for (const aid of aids) emit(`| ${REALMS[index].name} | ${aid.name} | ${cost(aid.cost)} | +${Math.round(aid.bonus * 100)}${aid.deathReduce ? `（突破失败后身死 −${Math.round(aid.deathReduce * 100)} 个百分点，最低0%）` : ''} |`)
}

emit('\n## A.9 成就\n')
emit(ACHIEVEMENT_REWARD === 0 ? '成就仅记录行为与进度，当前不提供产出奖励。\n' : `每条成就：+${ACHIEVEMENT_REWARD * 100}% 全局\n`)
emit('| 成就 | id | 条件 |')
emit('| --- | --- | --- |')
for (const a of ACHIEVEMENTS) emit(`| ${a.name} | \`${a.id}\` | ${a.desc} |`)

emit('\n## A.10 随机事件\n')
emit('等级与处理类型独立：' + EVENT_LEVELS.map(l => `**${l.label}**（${l.hint}）`).join(' / ') + '。')
emit('处理类型：**自然环境**（限时影响产出）/ **突发**（立刻结算）/ **选择**（选择一项，收益与代价并列）。')
emit('机缘收益按产能估价，交易需足额付料；灾损可按库存比例或有界产能估价，防务应对可消耗固定成品并获得安宁期。\n')
emit('| 等级 | 类别 | 事件 | id | 色调 | 权重 | 境界 | 收益 | 代价 |')
emit('| --- | --- | --- | --- | --- | --- | --- | --- | --- |')
{
  const TYPE_NAME = { nature: '环境', sudden: '突发', choice: '选择' }
  const pct = (v) => `${Math.round(v * 10000) / 100}%`
  const realmOf = (e) => {
    const level = getEventLevel(e)
    const min = Math.max(level.minRealm, e.minRealm || 0)
    const max = Math.min(level.maxRealm, e.maxRealm ?? Infinity)
    return min === max ? REALMS[min].name : `${REALMS[min].name}～${REALMS[max].name}`
  }
  const gains = (spec) => {
    const out = []
    if (spec.lootRate) out.push(Object.entries(spec.lootRate).map(([k, v]) => `${res(k)} ×${v}s`).join('、'))
    if (spec.floor) out.push('保底 ' + Object.entries(spec.floor).map(([k, v]) => `${res(k)} ${v}`).join('、'))
    if (spec.recruit) out.push(`弟子 +${spec.recruit}`)
    if (spec.buff) out.push(`限时 ${spec.buff.mult > 0 ? '+' : ''}${pct(spec.buff.mult)} ${spec.buff.duration}s${spec.buff.target ? '（仅' + res(spec.buff.target) + '）' : ''}`)
    return out.join('；') || '—'
  }
    const costs = (spec) => {
      const out = []
      if (spec.decline) return '不介入，无收益与代价'
      if (spec.tradeCost) out.push(Object.entries(spec.tradeCost).map(([k, v]) => `${res(k)} ${v.seconds}s产能（最低${v.floor}，至多仓储10%或最低值）`).join('、'))
    if (spec.costShare) out.push(Object.entries(spec.costShare).map(([k, v]) => `${res(k)} −${pct(v)}`).join('、'))
    if (spec.cost) out.push(Object.entries(spec.cost).map(([k, v]) => `${res(k)} −${v}`).join('、'))
    if (spec.disaster) out.push(`掠夺 ${spec.disaster.resources.map(res).join('/')} ${pct(spec.disaster.lossPercent[0])}~${pct(spec.disaster.lossPercent[1])}`)
    return out.join('；') || '—'
  }
  for (const e of EVENTS) {
    const type = TYPE_NAME[e.type] || e.type || '—'
    const level = getEventLevel(e).label
    if (e.type === 'choice') {
      emit(`| ${level} | ${type} | **${e.name}** | \`${e.id}\` | ${e.kind} | ${e.weight} | ${realmOf(e)} | 选择一项（见下 ${e.options.length} 行） | ${e.threat ? '5分钟到期默认防守，同类冷却至少20分钟' : '—'} |`)
      for (const o of e.options) {
        emit(`| ${level} | ${type} ▸ | ${o.label} | \`${e.id}\` | — | — | — | ${e.threat ? o.desc : gains(o.effect || {})} | ${e.threat ? '具体用料与减免见 [金丹药圃防务](BEAST-SYSTEM.md#药圃防务)' : costs(o.effect || {})} |`)
      }
    } else {
      emit(`| ${level} | ${type} | ${e.name} | \`${e.id}\` | ${e.kind} | ${e.weight} | ${realmOf(e)} | ${gains(e)} | ${costs(e)} |`)
    }
  }
}

emit('\n## 自动加工工位\n')
emit('各配方按自己的间隔执行。工位选择1×、2×、5×或10×加工批量，到点统一扣料和入库。\n')
emit('| 工位 | 共用档位的配方 |')
emit('| --- | --- |')
for (const station of PROCESSING_STATIONS) {
  const recipes = CRAFTS.filter(c => RECIPE_STATIONS[c.id] === station.id).map(c => c.name).join('、')
  emit(`| ${station.name} | ${recipes} |`)
}
emit('\n## 灵能生产阶段\n')
emit('同类阶段切换清零数量，不退款、不自动重建。下表是高阶首座基础价；永久造价／涨价率权益另外应用。每座灵能维护随供给缩放，无灵气档。\n')
emit('| 原ID | 高阶形态 | 首座基础价 | 涨价率 | 满供效果 | 灵能/小时 | 专业前置（另需炼虚与灵能营造） |')
emit('| --- | --- | --- | --- | --- | --- | --- |')
for (const [id, p] of Object.entries(PRODUCTION_STAGES)) {
  const extra = p.secondaryBase ? `每矿工每座灵石${p.secondaryBase}/秒` : ''
  emit(`| \`${id}\` | ${p.name} | ${cost(p.cost)} | ${p.priceRatio} | ${[effects(p.effects), extra, p.upkeep ? '维护' + cost(p.upkeep) + '/秒' : ''].filter(Boolean).join('；')} | ${Math.round(p.upkeepEnergy * 3600000) / 1000} | ${p.upgrades.map(uname).join('、')} |`)
}
emit('\n## 小界专属设施\n')
emit('| 设施 | id | 世界 | 建设材料 | 作用与代价 | 前置研究 |')
emit('| --- | --- | --- | --- | --- | --- |')
for (const f of WORLD_FACILITIES) emit(`| ${f.name} | \`${f.id}\` | ${WORLD_MAP[f.world].name} | ${cost(f.cost)} | ${f.desc} | ${uname(f.research)}，本界采集点≥1 |`)
emit('\n分流取0／25%／50%预算，同界合计最多50%；实际流量由当段可支付产出及真实目标确定，不从库存抽取。新设施默认关闭，本世重置。\n')
emit('### 小界合炼\n')
emit('| 成品 | 设施 | 每份用料 | 用途 |')
emit('| --- | --- | --- | --- |')
for (const [id, r] of Object.entries(WORLD_RECIPES)) emit('| ' + res(id) + ' | ' + WORLD_FACILITY_MAP[r.facility].name + ' | ' + cost(r.cost) + ' | ' + r.desc + ' |')
emit('\n## 弟子成长与传承\n')
emit('成长公式、边界与旧档迁移见 [DISCIPLE-PROGRESSION](DISCIPLE-PROGRESSION.md)，跨系统规则见 [DESIGN §8.5](DESIGN.md#85-弟子成长传承道果与仙途商店)。下列全部为首轮试调值，未经整局校准。\n')
emit('### 境界权重、贡献与基础时长\n')
emit('| 目标境界 | 名称 | 本段贡献 W | 凡体累计 S | 自然修炼基础时长（小时） |')
emit('| ---: | --- | ---: | ---: | ---: |')
emit(`| 0 | ${REALMS[0].name} | 0 | ${CONTRIBUTION_S[0]} | ${DISCIPLE_GROWTH.hours[0].toFixed(2)} |`)
for (let r = 1; r <= 10; r++) emit(`| ${r} | ${REALMS[r].name} | ${CONTRIBUTION_W[r]} | ${CONTRIBUTION_S[r]} | ${DISCIPLE_GROWTH.hours[r]?.toFixed(2) ?? '—'} |`)
emit('\n基础成功率按对应宗门基础上限入口的 50% 取，宗门每高一境 +10 个百分点，再叠加个人天赋、灵根、护道、有效传承与连续失败 +2 个百分点/次；《明心破障》按失败率相对减少 3%×等级，普通上限 99%；《百折不挠》N=10−等级（最低 7）时，失败达到 N−1 次后下一次必成。\n')
emit('### 本世传承档位（按目标境界分别累计，取最高已达档，不叠加）\n')
emit('| 档位 | 本宗真实成功人数 | 自然修炼加成 | 对应目标境界突破加成（百分点） | 典籍同级下限 |')
emit('| ---: | ---: | ---: | ---: | --- |')
for (const [i, t] of HERITAGE_TIERS.entries()) emit(`| ${i} | ${t.count} | +${Math.round(t.speed * 100)}% | +${Math.round(t.breakthrough * 100)} | ${i >= 1 && i <= BOOK_MAX_LEVEL ? '典籍' + i + '级' : '—'} |`)
emit('\n### 十篇永久典籍\n')
emit(`| 目标境界 | 典籍 | 首价（道果） | 一级（${BOOK_LEVEL_PRICE[0]}×） | 二级（${BOOK_LEVEL_PRICE[1]}×） | 三级（${BOOK_LEVEL_PRICE[2]}×） | 三级全买 | 三级相当于本世人数档 |`)
emit('| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |')
let bookTotal = 0
for (let r = 1; r <= 10; r++) {
  const prices = BOOK_LEVEL_PRICE.map(m => BOOK_PRICES[r] * m)
  const sum = prices.reduce((a, b) => a + b, 0); bookTotal += sum
  emit(`| ${r} · ${REALMS[r].name} | ${BOOK_NAMES[r]} | ${BOOK_PRICES[r]} | ${prices[0]} | ${prices[1]} | ${prices[2]} | ${sum} | ${HERITAGE_TIERS[BOOK_FLOOR_TIERS[3]].count} 人档 |`)
}
emit(`| 合计 | 十篇 | ${BOOK_PRICES.slice(1).reduce((a, b) => a + b, 0)} | — | — | — | ${bookTotal} | — |`)
emit('\n须道果区已开启且该境历史上至少一次真实个人突破才可买该篇；购买即时生效并跨世保留，不伪造已成功人数、首人或解锁历史。\n')
emit('### 洗髓路径与费用（清灵髓，受洗髓易筋每级 −5% 折扣，小数照付）\n')
emit('需本世已建成洗髓小界。每步必成，不跳档、不降级；只改当前灵根，不改入宗快照与既往贡献。\n')
emit('| 当前灵根 | id | 修炼系数 | 突破加成（百分点） | 基础出现权重 | 下一步 | 下一步费用（清灵髓） |')
emit('| --- | --- | ---: | ---: | ---: | --- | ---: |')
for (const root of [...SPIRITUAL_ROOTS].sort((a, b) => MARROW_PATH.indexOf(a.id) - MARROW_PATH.indexOf(b.id))) {
  const next = MARROW_PATH[MARROW_PATH.indexOf(root.id) + 1]
  const nextRoot = SPIRITUAL_ROOTS.find(r => r.id === next)
  emit(`| ${root.name} | \`${root.id}\` | ${root.rate} | ${root.breakthrough >= 0 ? '+' : ''}${root.breakthrough} | ${root.weight}%（归一化前） | ${nextRoot ? nextRoot.name : '已达天灵根'} | ${next ? MARROW_STEP_COST[root.id] : '—'} |`)
}
emit('\n### 修炼物品与个人护道\n')
emit('| 物品 | id | 每份基础药效（修为） | 训练前置 |')
emit('| --- | --- | ---: | --- |')
for (const item of CULTIVATION_ITEMS) emit(`| ${res(item.id)} | \`${item.id}\` | ${item.cultivation} | ${item.requiresTraining === false ? '不需要' : '需《丹道育养》'} |`)
emit('\n药效统一乘 `1+0.10×丹华入脉等级`（5级 ×1.5）；《药力留存》使末份溢出留 10%×等级；每人本境一笔，突破成功只转入下一境一次。\n')
emit('| 突破目标境界 | 个人护道材料 | 加成（百分点） |')
emit('| --- | --- | ---: |')
for (let r = 1; r < DISCIPLE_AIDS.length; r++) {
  const aid = DISCIPLE_AIDS[r]
  emit(`| ${REALMS[r].name} | ${cost(aid.cost)} | +${Math.round(aid.bonus * 100)} |`)
}
emit('\n## 仙途商店\n')
emit('报价=首价×增长率^当前等级，小数完整支付。道果区需永久开店资格。旧版正在重建的存档会自动取得《重建法契》。\n')
emit('| 商品 | id | 货币 | 首价 | 增长 | 上限 | 效果 | 额外永久条件 |')
emit('| --- | --- | --- | --- | --- | --- | --- | --- |')
for (const p of KARMA_PERKS) {
  const n = p.needs || {}, gate = [n.realm != null ? `本世境界≥${REALMS[n.realm].name}` : '', n.bestRealm != null ? `历史境界≥${REALMS[n.bestRealm].name}` : '', n.rebirths ? `转世/飞升≥${n.rebirths}` : '', n.ascensions ? `飞升≥${n.ascensions}` : '', n.worldBlueprint ? '任一世界图纸' : '', ...(n.perks || []).map(id => KARMA_PERK_MAP[id].name)].filter(Boolean).join('、') || '无'
  emit(`| ${p.name} | \`${p.id}\` | 仙缘 | ${p.baseCost} | ${p.growth} | ${p.max} | ${p.desc} | ${gate} |`)
}
for (const p of DAO_PERKS) emit(`| ${p.name} | \`${p.id}\` | 道果 | ${p.cost} | ${p.growth} | ${p.max} | ${p.desc} | 永久开店${p.previous ? '、' + DAO_PERK_MAP[p.previous].name : ''} |`)
flush(process.argv[2] || 'docs/TABLES.md')
