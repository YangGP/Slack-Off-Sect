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
import { WORLD_FACILITIES, WORLD_FACILITY_MAP } from '../src/data/worldFacilities.js'
import { WORLD_MAP, DAO_PERKS } from '../src/data/samsara.js'
import { KARMA_PERKS } from '../src/data/karmaShop.js'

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
  if (e.consumeRatio) out.push(`消耗 −${pct(e.consumeRatio)}`)
  if (e.craftBonus) out.push(`制作 +${pct(e.craftBonus)}`)
  if (e.craftBonusByResource) for (const [id, value] of Object.entries(e.craftBonusByResource)) out.push(`${res(id)}制作 +${pct(value)}`)
  if (e.processingCapacityRatio) for (const [id, value] of Object.entries(e.processingCapacityRatio)) out.push(`${PROCESSING_STATION_MAP[id]?.name || id}容量 +${pct(value)}（金丹起）`)
  if (e.processingPowerCapacity) out.push(`加工供能容量 +${e.processingPowerCapacity}`)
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
  if (e.autoCraftSpeedControl) out.push('自动速限1/2/5/10倍（受工位约束）')
  if (e.autoCondenseLiquid) out.push('节气满仓自动凝液（需凝气化液）')
  if (e.discipleTraining) out.push('解锁弟子传功与个人护道')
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
  emit(`| ${c.name} | \`${c.id}\` | ${res(c.out)} ×${c.amount} | ${cost(c.cost)} | ${c.time} | ${c.unlocked ? '初始' : needs(c.needs)} |`)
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

emit('\n## 工业加工工位（金丹起）\n')
emit('容量按启用设施及维护供给缩放，再乘设备容量升级；同工位配方按1～100权重分配，默认同权重。达到自动速限的配方不占剩余容量，缺料、满仓、达标会释放工位。每份耗时另受境界与加工效率影响；手动制作及节气满仓凝液不占常驻工位。\n')
emit('| 工位 | 基础容量来源 | 共用配方 |')
emit('| --- | --- | --- |')
for (const station of PROCESSING_STATIONS) {
  const source = Object.entries(station.buildings).map(([id, amount]) => `${bname(id)}每座${Math.round(amount * 1000) / 1000}`).join('、')
  const base = station.baseUpgrade ? `《${uname(station.baseUpgrade)}》提供1；` : ''
  const recipes = CRAFTS.filter(c => RECIPE_STATIONS[c.id] === station.id).map(c => c.name).join('、')
  emit(`| ${station.name} | ${base}${source} | ${recipes} |`)
}
emit('\n## 灵能生产阶段\n')
emit('同类阶段切换清零数量，不退款、不自动重建。下表是高阶首座基础价；永久造价／涨价率权益另外应用。每座灵能维护随供给缩放，无灵气档。\n')
emit('| 原ID | 高阶形态 | 首座基础价 | 涨价率 | 满供效果 | 灵能/小时 | 专业前置（另需炼虚与灵能营造） |')
emit('| --- | --- | --- | --- | --- | --- | --- |')
for (const [id, p] of Object.entries(PRODUCTION_STAGES)) {
  const extra = p.secondaryBase ? `每矿工每座灵石${p.secondaryBase}/秒` : p.nurseryCapacity ? `每座育草容量${p.nurseryCapacity}` : ''
  emit(`| \`${id}\` | ${p.name} | ${cost(p.cost)} | ${p.priceRatio} | ${[effects(p.effects), extra, p.upkeep ? '维护' + cost(p.upkeep) + '/秒' : ''].filter(Boolean).join('；')} | ${Math.round(p.upkeepEnergy * 3600000) / 1000} | ${p.upgrades.map(uname).join('、')} |`)
}
emit('\n## 小界专属设施\n')
emit('| 设施 | id | 世界 | 建设材料 | 作用与代价 | 前置研究 |')
emit('| --- | --- | --- | --- | --- | --- |')
for (const f of WORLD_FACILITIES) emit(`| ${f.name} | \`${f.id}\` | ${WORLD_MAP[f.world].name} | ${cost(f.cost)} | ${f.desc} | ${uname(f.research)}，本界采集点≥1 |`)
emit('\n分流取0／25%／50%预算，同界合计最多50%；实际流量由当段可支付产出及真实目标确定，不从库存抽取。新设施默认关闭，本世重置。\n')
emit('\n## 仙途商店\n')
emit('报价=首价×增长率^当前等级，小数完整支付；现有永久等级保留，新条目0级。道果区需永久开店资格。\n')
emit('| 商品 | id | 货币 | 首价 | 增长 | 上限 | 效果 | 额外永久条件 |')
emit('| --- | --- | --- | --- | --- | --- | --- | --- |')
for (const p of KARMA_PERKS) {
  const n = p.needs || {}, gate = [n.realm != null ? `本世境界≥${REALMS[n.realm].name}` : '', n.bestRealm != null ? `历史境界≥${REALMS[n.bestRealm].name}` : '', n.rebirths ? `转世/飞升≥${n.rebirths}` : '', n.ascensions ? `飞升≥${n.ascensions}` : '', n.worldBlueprint ? '任一世界图纸' : ''].filter(Boolean).join('、') || '无'
  emit(`| ${p.name} | \`${p.id}\` | 仙缘 | ${p.baseCost} | ${p.growth} | ${p.max} | ${p.desc} | ${gate} |`)
}
for (const p of DAO_PERKS) emit(`| ${p.name} | \`${p.id}\` | 道果 | ${p.cost} | ${p.growth} | ${p.max} | ${p.desc} | 永久开店 |`)
flush(process.argv[2] || 'docs/TABLES.md')
