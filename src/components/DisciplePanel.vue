<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { state, derived, actions, ui } from '@/game/store'
import { JOBS } from '@/data/jobs'
import { idleDisciples, nextArrivalIn, isManualRecruit, discipleBreakthroughPreview, discipleBatchBreakthroughPreview, discipleDismissalPreview, discipleAidPreview, recruitPreview, canAfford, discipleCultivationRate, autoBreakthroughTarget, autoSpendFloors, daoLevel, bookPurchaseInfo } from '@/game/engine'
import { REALMS } from '@/data/realms'
import { invitationCapacity } from '@/data/samsara'
import { cultivationRequired, cultivationRate, discipleFactor, discipleAnnualBaseUpkeep, discipleDismissalCost, discipleResidenceYears, SPIRITUAL_ROOTS, SPIRITUAL_ROOT_MAP, sortDisciples, RECRUIT_TIERS, CULTIVATION_ITEMS, DISCIPLE_AIDS } from '@/data/disciples'
import { HERITAGE_TIERS, MARROW_PATH, effectiveHeritage } from '@/data/discipleProgression'
import { TALENT_MAP, talentBonus, talentMatches, talentDescription } from '@/data/talents'
import { costLabel } from '@/game/pricing'
import { RESOURCE_MAP } from '@/data/resources'
import { fmt, fmtAmount, fmtCost, fmtRate, fmtTime } from '@/game/format'
import { ZERO, money, moneyFinite } from '@/game/decimal'
import HoverTip from './HoverTip.vue'
import StableSelect from './StableSelect.vue'
import { WORLD_DEFS, loyaltyEfficiency } from '@/data/samsara'
import DiscipleDetail from './DiscipleDetail.vue'
import DiscipleCultivation from './DiscipleCultivation.vue'
import DiscipleMarrow from './DiscipleMarrow.vue'

const assignments = computed(() => {
  const map = new Map()
  for (const w of WORLD_DEFS) {
    const e = state.worlds[w.id]
    if (e.memberId) map.set(e.memberId, w.name + '驻守')
    for (const p of e.pupils) map.set(p.id, w.name + '随修')
  }
  return map
})
const idle = computed(() => idleDisciples(state))
const waitNext = computed(() => nextArrivalIn(state, derived))
// 主动招募（《招贤纳士》解锁）：与自动前来互斥，见 docs/DISCIPLE-PROGRESSION.md §2.5。
const recruitManual = computed(() => isManualRecruit(state, derived))
const recruitCards = computed(() => derived.recruitModeUnlocked
  ? RECRUIT_TIERS.map(tier => recruitPreview(state, derived, tier.id))
  : [])
const activeTab = ref(ui.openWorldRoster ? 'roster' : 'training')
ui.openWorldRoster = false
const tabs = [{ id: 'training', name: '培养总览' }, { id: 'roster', name: '弟子名册' }, { id: 'recruit', name: '招募' }]
const managementPanel = ref(null)
const rosterLayout = ref(null)
const detailDialog = ref(null)
const jobFilter = ref('all')
async function openMember(id) {
  activeMemberId.value = id
  await nextTick()
  const detail = rosterLayout.value?.querySelector('.desktop-detail')
  if (detail && getComputedStyle(detail).display === 'none') detailDialog.value?.showModal()
  else detail?.focus({ preventScroll: true })
}
const realmFilter = ref('all')
const rootFilter = ref('all')
const talentFilter = ref('all')
const trainFilter = ref('all')
const focusFilter = ref('all')
const search = ref('')
const statusFilter = ref('all')
const activeMemberId = ref(null)
function readyToBreakthrough(member) {
  return member.realm < state.realm && member.realm < REALMS.length - 1 && !(member.cooldown > 0) && member.cultivation >= cultivationRequired(member.realm)
}
const readyIds = computed(() => state.disciples.members.filter(readyToBreakthrough).map(member => member.id))
const focusIds = computed(() => state.disciples.members.filter(member => member.focus).map(member => member.id))
const trainingCounts = computed(() => {
  const counts = { training: 0, capped: 0, cooling: 0 }
  for (const member of state.disciples.members) {
    if (member.realm >= REALMS.length - 1) continue
    if (member.cooldown > 0) counts.cooling++
    else if (member.cultivation < cultivationRequired(member.realm)) counts.training++
    else if (member.realm >= state.realm) counts.capped++
  }
  return counts
})
const batchPreview = computed(() => discipleBatchBreakthroughPreview(state, derived, readyIds.value, true))
const statusOptions = [
  { value: 'all', label: '全部', matches: () => true },
  { value: 'ready', label: '待突破', matches: readyToBreakthrough },
  { value: 'affordable', label: '可突破', matches: member => readyToBreakthrough(member) && canAfford(state, discipleBreakthroughPreview(state, member).cost) },
  { value: 'lacking', label: '突破缺料', matches: member => readyToBreakthrough(member) && !canAfford(state, discipleBreakthroughPreview(state, member).cost) },
  { value: 'mismatch', label: '专长未生效', matches: member => (member.talents || []).some(entry => TALENT_MAP[entry.id]?.jobId && TALENT_MAP[entry.id].jobId !== member.roleId) },
  { value: 'idle', label: '闲散', matches: member => !member.roleId && !member.onMission },
  { value: 'injured', label: '受伤', matches: member => member.injury > 0 },
  { value: 'mission', label: '驻守', matches: member => assignments.value.get(member.id)?.endsWith('驻守') },
  { value: 'study', label: '随修', matches: member => assignments.value.get(member.id)?.endsWith('随修') },
  { value: 'hunting', label: '出猎', matches: member => member.onMission && !assignments.value.has(member.id) },
]
const statusCounts = computed(() => Object.fromEntries(statusOptions.map(option => [option.value, state.disciples.members.filter(option.matches).length])))
const advancedFilterCount = computed(() => [jobFilter, realmFilter, rootFilter, talentFilter, trainFilter, focusFilter].filter(filter => filter.value !== 'all').length)
function resetFilters() {
  search.value = ''; statusFilter.value = 'all'
  for (const filter of [jobFilter, realmFilter, rootFilter, talentFilter, trainFilter, focusFilter]) filter.value = 'all'
}
const sortOrder = ref('arrival')
const page = ref(0)
const selected = ref([])
const targetRole = ref('idle')
const selectedSet = computed(() => new Set(selected.value))
const filtered = computed(() => sortDisciples(state.disciples.members.filter(member =>
  (!search.value.trim() || `${member.name} #${member.id}`.toLowerCase().includes(search.value.trim().toLowerCase())) &&
  statusOptions.find(option => option.value === statusFilter.value).matches(member) &&
  (realmFilter.value === 'all' || member.realm === Number(realmFilter.value)) &&
  (rootFilter.value === 'all' || member.spiritualRoot === rootFilter.value) &&
  (trainFilter.value === 'all' || (member.aidBonus || 0) > 0) &&
  (jobFilter.value === 'all' || (jobFilter.value === 'idle' ? !member.roleId && !member.onMission : member.roleId === jobFilter.value)) &&
  (focusFilter.value === 'all' || member.focus === true) &&
  talentMatches(member, talentFilter.value)), sortOrder.value, member => discipleCultivationRate(state, member, derived.worldPlan?.training)))
const pages = computed(() => Math.max(1, Math.ceil(filtered.value.length / 30)))
const visible = computed(() => filtered.value.slice(Math.min(page.value, pages.value - 1) * 30, (Math.min(page.value, pages.value - 1) + 1) * 30))
const selectedIds = computed(() => filtered.value.filter(member => selectedSet.value.has(member.id)).map(member => member.id))
const selectedOnPage = computed(() => visible.value.filter(member => selectedSet.value.has(member.id)).length)
const pageSelected = computed(() => visible.value.length > 0 && selectedOnPage.value === visible.value.length)
function selectPage(checked = true) {
  const ids = new Set(selectedIds.value)
  for (const member of visible.value) {
    if (checked) ids.add(member.id)
    else ids.delete(member.id)
  }
  selected.value = [...ids]
}
const dismissal = computed(() => discipleDismissalPreview(state, selectedIds.value))
const selectedGuarded = computed(() => discipleBatchBreakthroughPreview(state, derived, selectedIds.value)
  .entries.filter(e => e.member.pendingTribulationRealm).length)
const canBatchBreakthrough = computed(() => filtered.value.some(member => selectedSet.value.has(member.id) && readyToBreakthrough(member)))
const realmOptions = [{ value: 'all', label: '全部境界' }, ...REALMS.map((realm, index) => ({ value: String(index), label: realm.name }))]
const rootOptions = [{ value: 'all', label: '全部灵根' }, ...SPIRITUAL_ROOTS.map(root => ({ value: root.id, label: root.name }))]
const talentOptions = [{ value: 'all', label: '全部天赋' }, { value: 'none', label: '无天赋' },
  { value: 'cultivation', label: '修炼天赋' }, { value: 'breakthrough', label: '突破天赋' },
  { value: 'huntSuccess', label: '猎杀·准头' }, { value: 'huntYield', label: '猎杀·收获' },
  { value: 'job', label: '岗位专长' }, ...JOBS.map(job => ({ value: `job:${job.id}`, label: `${job.name}专长` }))]
const trainOptions = [{ value: 'all', label: '全部培养' }, { value: 'aid', label: '已护道' }]
const focusOptions = [{ value: 'all', label: '全部重点' }, { value: 'focus', label: '仅重点' }]
// 自动突破保留的灵气口粮库存，0 为关闭。
const floorOptions = [
  { value: 0, label: '关闭' },
  { value: 30, label: '30 秒口粮' },
  { value: 60, label: '1 分钟口粮' },
  { value: 120, label: '2 分钟口粮' },
  { value: 180, label: '3 分钟口粮' },
  { value: 300, label: '5 分钟口粮' },
]
// 自动突破（需《因材施教》）：目标上限默认「不高于宗门」，可下调为止步具体境界。
const capOptions = [{ value: 'sect', label: '不高于宗门' },
  ...REALMS.slice(1).map((realm, index) => ({ value: index + 1, label: `止步${realm.name}` }))]
const scopeOptions = [{ value: 'focus', label: '仅重点名单' }, { value: 'all', label: '全部弟子' }]
const POLICY_NAMES = { natural: '自然修行', universal: '普遍培养', focus: '重点培养', laggard: '后进扶持', ascension: '全员飞升' }
const POLICY_NOTES = [
  ['natural', '仅被动成长，不自动支付。'], ['universal', '按目标境界自动突破，其余已授权操作按通常顺序执行。'],
  ['focus', '重点弟子优先获得预算，仍受适用范围约束。'], ['laggard', '低境界优先，同境修炼比例低者优先。'],
  ['ascension', '渡劫为推荐目标，优先补齐落后者；仍需手动开始挑战、终极准备与渡劫。'],
]
const policyOptions = Object.entries(POLICY_NAMES).map(([value, label]) => ({ value, label }))
const focusPolicyOptions = [{ value: 'inherit', label: '继承全宗默认' }, ...policyOptions]
const pillItemOptions = computed(() => [
  { value: 'auto', label: daoLevel(state, 'gradualPills') > 0 ? '自动选丹（循序渐进）' : '自动选丹（未参悟循序渐进）' },
  ...CULTIVATION_ITEMS.map(item => ({ value: item.id, label: RESOURCE_MAP[item.id].name })),
])
const washTargetOptions = MARROW_PATH.map(id => ({ value: id, label: SPIRITUAL_ROOT_MAP[id]?.name || id }))
const washLocked = computed(() => !(state.worlds?.marrow?.level > 0))
const breakthroughLocked = computed(() => !derived.autoDiscipleBreakthroughUnlocked)
const pillLockReason = computed(() => {
  if (!derived.discipleTrainingUnlocked) return '需先参悟《丹道育养》'
  if (daoLevel(state, 'pillHall') <= 0) return '需先参悟《丹堂授药》'
  if ((state.settings.autoDisciplePillItem || 'auto') === 'auto' && daoLevel(state, 'gradualPills') <= 0) return '当前为自动选丹，需先参悟《循序渐进》；也可改选固定品种'
  return ''
})
const autoPillEnabled = computed(() => derived.discipleTrainingUnlocked && daoLevel(state, 'pillHall') > 0)
const reserveIds = computed(() => [...new Set([
  ...CULTIVATION_ITEMS.map(item => item.id), 'clearMarrow',
  ...REALMS.flatMap(realm => Object.keys(realm.cost || {})),
  ...DISCIPLE_AIDS.flatMap(aid => Object.keys(aid?.cost || {})),
])].filter(id => id !== 'qi' && RESOURCE_MAP[id]))
function reserveText(id) {
  const value = state.settings.discipleReserves?.[id]
  return value === undefined || value === null ? '' : String(value)
}
function setReserve(id, value) {
  // 只改当前材料保留；未展示的合法资源键也必须原样保留。
  const next = { ...(state.settings.discipleReserves || {}) }
  const raw = String(value ?? '').trim()
  if (raw === '') delete next[id]
  else next[id] = raw
  actions.setSetting('discipleReserves', next)
}
const autoFloorList = computed(() => Object.entries(autoSpendFloors(state, derived) || {})
  .filter(([, value]) => String(value) !== '0')
  .map(([id, value]) => ({ id, label: RESOURCE_MAP[id]?.name || id, value })))
const realmDistribution = computed(() => REALMS.map((realm, index) => ({
  index, name: realm.name, count: state.disciples.members.filter(member => member.realm === index).length,
})))
const policyStoppedCount = computed(() => state.disciples.members.filter(member =>
  member.realm < REALMS.length - 1 && member.realm < state.realm && !(member.cooldown > 0) &&
  member.cultivation >= cultivationRequired(member.realm) && autoBreakthroughTarget(state, member) <= member.realm).length)
const heritageRows = computed(() => REALMS.slice(1).map((realm, index) => {
  const target = index + 1
  const heritage = effectiveHeritage(state, target)
  const history = state.samsara?.heritage || {}
  return {
    ...heritage, realmName: realm.name,
    first: history.first?.[target] || null,
    maxSingleLife: history.maxSingleLife?.[target] || 0,
    book: bookPurchaseInfo(state, target),
    nextCount: heritage.nextTier === null ? null : HERITAGE_TIERS[heritage.nextTier].count,
    nextNeed: heritage.nextTier === null ? 0 : Math.max(0, HERITAGE_TIERS[heritage.nextTier].count - heritage.actualCount),
  }
}))
const nearestHeritage = computed(() => heritageRows.value
  .filter(row => row.nextTier !== null && row.nextNeed > 0)
  .sort((a, b) => a.nextNeed - b.nextNeed || a.target - b.target)[0] || null)
const bookPurchasableCount = computed(() => heritageRows.value.filter(row => row.book.owned).length)
function bookBlockReason(row) {
  if (row.book.maxed) return '已满级'
  if (!state.samsara?.shopOpen) return '道果区尚未开启'
  if (!row.first) return '本境尚无真实突破记录'
  if (!row.book.owned) return '道果不足'
  return ''
}
function filterRealm(index) {
  activeTab.value = 'roster'; statusFilter.value = 'all'
  realmFilter.value = String(index)
}
function filterStatus(value) {
  activeTab.value = 'roster'; statusFilter.value = value
}
const sortOptions = [{ value: 'arrival', label: '入门先后' }, { value: 'progress', label: '进度优先' }, { value: 'rate', label: '速度优先' }]
const roleOptions = computed(previous => {
  const options = [{ value: 'idle', label: '闲散' }, ...JOBS.filter(job => derived.unlockedJobs.includes(job.id)).map(job => ({ value: job.id, label: job.name }))]
  // 派生数据每帧重新计算，但实际可用岗位未变时保留选项数组身份。
  return previous?.length === options.length && options.every((option, index) => option.value === previous[index].value) ? previous : options
})
watch([search, statusFilter, jobFilter, realmFilter, rootFilter, talentFilter, trainFilter, focusFilter], () => { page.value = 0; selected.value = []; activeMemberId.value = null })
watch(sortOrder, () => { page.value = 0 })
const jobFilterOptions = computed(() => [{ value: 'all', label: '全部岗位' }, ...roleOptions.value])

/** 口粮按出项展示（负速率），取反在金额域做 */
function upkeepRate(value) {
  return fmtRate(money(value).negated())
}
const managementRows = computed(() => visible.value.map(member => {
  const dismissalCost = discipleDismissalCost(member, state.realm)
  return {
    ...member, assignment: assignments.value.get(member.id) || (member.onMission ? '出猎' : ''), factor: discipleFactor(member, state.realm),
    jobFactor: discipleFactor(member, state.realm) * (1 + talentBonus(member, 'job')) * loyaltyEfficiency(member),
    talentRows: (member.talents || []).map(entry => {
      const meta = TALENT_MAP[entry.id]
      return meta ? { ...meta, level: entry.level, description: talentDescription(meta, entry.level) } : null
    }).filter(Boolean),
    aid: discipleAidPreview(state, member),
    rate: discipleCultivationRate(state, member, derived.worldPlan?.training), root: SPIRITUAL_ROOT_MAP[member.spiritualRoot],
    // 口粮与逐出费用都是金额：先在 Decimal 域分摊，界面只负责格式化。
    upkeep: derived.discipleWeight > 0
      ? money(derived.upkeep).times(discipleFactor(member, state.realm)).div(derived.discipleWeight)
      : ZERO,
    preview: discipleBreakthroughPreview(state, member),
    annualBaseUpkeep: discipleAnnualBaseUpkeep(member, state.realm),
    dismissalCost,
    // 逐出费用是 Decimal：可付性只看 Decimal 有限性与实际库存，不再经过安全整数判断。
    dismissalAffordable: moneyFinite(dismissalCost) && canAfford(state, { qi: dismissalCost }),
    residenceYears: discipleResidenceYears(member),
  }
}))
const activeMember = computed(() => managementRows.value.find(member => member.id === activeMemberId.value) || managementRows.value[0])
function costText(cost) {
  return Object.entries(cost).map(([id, amount]) => `${RESOURCE_MAP[id].name} ${costLabel(state, derived, id, amount)}`).join('；')
}
function assignSelected() {
  actions.assignDisciples(selectedIds.value, targetRole.value === 'idle' ? null : targetRole.value)
}
async function dismiss(ids) {
  if (actions.dismissDisciples(ids).dismissed) {
    const remaining = new Set(state.disciples.members.map(member => member.id))
    selected.value = selected.value.filter(id => remaining.has(id))
    detailDialog.value?.close()
    await nextTick()
    managementPanel.value?.focus({ preventScroll: true })
  }
}
</script>

<template>
  <div class="box disciple-panel">
    <div class="box-head disciple-head">
      <strong>门中弟子</strong><span class="small dim">工作时也会自动修炼</span>
    </div>
    <div class="disciple-summary">
      <span>弟子 <b>{{ state.disciples.total }} / {{ derived.maxDisciples }}</b></span>
      <span>闲散 <b>{{ idle }}</b></span>
      <span>重点 <b>{{ focusIds.length }}</b></span>
      <span>口粮 {{ upkeepRate(derived.upkeep) }}</span>
    </div>
    <div class="disciple-tabs" role="group" aria-label="弟子界面">
      <button v-for="tab in tabs" :key="tab.id" class="btn" :aria-pressed="activeTab === tab.id" @click="activeTab = tab.id">{{ tab.name }}</button>
    </div>
    <div class="box-body">
      <div v-show="activeTab === 'recruit'">
        <p v-if="state.disciples.total > derived.maxDisciples" class="small dim">现有弟子超过居所容量，原有弟子与分工保留；扩建出空位后继续收徒。</p>
        <p v-if="recruitManual" class="small dim">主动招募模式：自动前来已暂停。</p>
        <p v-else-if="derived.leaveChance > 0" class="small bad">宜居度不足，改善居住环境后恢复弟子前来。</p>
        <p v-else-if="waitNext === null" class="small dim">居所已满，扩建居所后继续收徒。</p>
        <p v-else class="small dim">下一位弟子约 {{ fmtTime(waitNext) }}后到。</p>
      <div v-if="derived.recruitModeUnlocked" class="recruit-block">
        <div class="recruit-header">
          <span class="recruit-heading">招募方式</span><span class="small dim">礼聘机会 {{ state.invitations }}/{{ invitationCapacity(state) }} · 每6小时恢复1次</span>
          <div class="recruit-mode">
            <span :class="{ selected: !recruitManual }">自动前来</span>
            <button
              class="recruit-switch"
              type="button"
              role="switch"
              aria-label="主动招募"
              :aria-checked="recruitManual"
              @click="actions.setRecruitMode(recruitManual ? 'auto' : 'manual')"
            ><span class="recruit-switch-thumb" aria-hidden="true"></span></button>
            <span :class="{ selected: recruitManual }">主动招募</span>
          </div>
        </div>
        <div v-if="recruitManual" class="recruit-tiers">
          <HoverTip v-for="card in recruitCards" :key="card.tierId" :title="`礼聘·${card.tier.name}`" :description="card.tier.desc">
            <button class="btn recruit-tier" :disabled="!card.ready || !card.affordable" @click="actions.recruitDisciple(card.tierId)">
              <span class="recruit-tier-title"><span class="recruit-glyph" aria-hidden="true">{{ card.tier.glyph }}</span>{{ card.tier.name }}</span>
              <span class="recruit-tier-cost">{{ costText(card.cost) }}</span>
            </button>
            <template #tip>
              <div class="tip-row"><span class="k">起点境界</span><span class="v">{{ card.realmRangeText }}</span></div>
              <div class="tip-row"><span class="k">花费</span><span class="v" :class="card.affordable ? '' : 'bad'">{{ costText(card.cost) }}</span></div>
              <div class="tip-desc" :class="card.ready ? '' : 'bad'">{{ card.status }}</div>
              <div class="tip-flavor">档位越高，天赋品级越高、越易招到高境界起点；起点按宗门境界浮动，入宗即具境界，口粮与逐出费用随境界计。</div>
            </template>
          </HoverTip>
        </div>
      </div>
        <p v-if="!derived.recruitModeUnlocked" class="small dim">参悟《招贤纳士》后可切换主动招募。</p>
      </div>
      <div v-if="activeTab === 'training'" class="training-settings">
        <section class="training-overview" aria-label="全宗培养进度">
          <div class="training-counts">
            <span>弟子 <b>{{ state.disciples.total }}</b></span>
            <span>修炼中 <b>{{ trainingCounts.training }}</b></span>
            <button type="button" class="chip-button" @click="filterStatus('ready')">待突破 <b>{{ statusCounts.ready }}</b></button>
            <button type="button" class="chip-button" @click="filterStatus('affordable')">可突破 <b>{{ statusCounts.affordable }}</b></button>
            <button type="button" class="chip-button" @click="filterStatus('lacking')">突破缺料 <b>{{ statusCounts.lacking }}</b></button>
            <span v-if="trainingCounts.cooling">调息中 <b>{{ trainingCounts.cooling }}</b></span>
            <span v-if="trainingCounts.capped">受宗门境界限制 <b>{{ trainingCounts.capped }}</b></span>
            <span v-if="policyStoppedCount">方针目标止步 <b>{{ policyStoppedCount }}</b></span>
          </div>
          <div class="realm-distribution" role="group" aria-label="境界分布（点击查看名册）">
            <span class="small dim">境界分布</span>
            <button v-for="row in realmDistribution" :key="row.index" type="button" class="chip-button" :disabled="!row.count" :aria-label="`${row.name}${row.count}人，筛选名册`" @click="filterRealm(row.index)">{{ row.name }} <b>{{ row.count }}</b></button>
          </div>
          <p v-if="nearestHeritage" class="small">下一传承档：{{ REALMS[nearestHeritage.target].name }} · 再真实突破 <b>{{ nearestHeritage.nextNeed }}</b> 人升至 {{ nearestHeritage.nextCount }} 人档（本世 {{ nearestHeritage.actualCount }} 人 / {{ HERITAGE_TIERS[nearestHeritage.actualTier].count }} 人档，典籍保底 {{ HERITAGE_TIERS[nearestHeritage.bookTier].count }} 人档，实际按 {{ HERITAGE_TIERS[nearestHeritage.tier].count }} 人档生效）。</p>
          <p v-else class="small dim">各境传承均已达最高档。</p>
          <p v-if="derived.autoDiscipleBreakthroughUnlocked" class="small dim">{{ state.settings.autoBreakthrough ? '自动突破已开启' : '自动突破未开启' }} · 受方针目标止步的弟子仍可手动突破。</p>
          <p v-if="batchPreview.entries.length" class="small">本批可尝试 {{ batchPreview.entries.length }} 人，消耗 {{ costText(batchPreview.cost) }}。</p>
          <p v-else-if="!readyIds.length" class="small dim">当前没有修满且可进入下一境的弟子。</p>
          <p v-if="batchPreview.blockedBy.length" class="small dim">
            {{ batchPreview.reserved ? '需保留给宗门破境' : '材料不足' }} · {{ batchPreview.blockedBy.map(id => RESOURCE_MAP[id].name).join('、') }}，余下 {{ readyIds.length - batchPreview.entries.length }} 人等待。
          </p>
          <span v-if="batchPreview.entries.some(e => e.member.pendingTribulationRealm)">含预付护劫丹 {{ batchPreview.entries.filter(e => e.member.pendingTribulationRealm).length }} 人</span>
          <button v-if="readyIds.length" type="button" class="btn" :disabled="!batchPreview.entries.length" @click="actions.breakthroughDisciples(readyIds, true)">尝试突破 {{ batchPreview.entries.length }} 人</button>
        </section>
        <section v-if="derived.discipleTrainingUnlocked" class="training-overview" aria-label="重点弟子服丹">
          <DiscipleCultivation v-if="focusIds.length" :ids="focusIds" batch focused />
          <template v-else>
            <strong class="small">重点弟子服丹</strong>
            <p class="small dim">在名册标记重点弟子后，可在这里统一服丹。</p>
            <button type="button" class="btn" @click="activeTab = 'roster'">查看弟子名册</button>
          </template>
        </section>
        <div v-if="derived.discipleTrainingUnlocked" class="training-budget">
          <label class="sw"><input type="checkbox" :checked="state.settings.sectBreakthroughReserve" @change="actions.setSetting('sectBreakthroughReserve', $event.target.checked)" />保留宗门破境材料</label>
          <p class="small dim">总览突破、服丹、名册批量突破及自动突破共用预留。个人详情可手动突破。</p>
        </div>
        <p v-else class="small dim">参悟《丹道育养》后开放丹药培养、个人护道和材料保留。</p>
        <section class="training-overview policy-settings" aria-label="培养方针与自动培养">
          <strong class="small">培养方针与自动培养</strong>
          <div class="training-budget">
            <label class="training-field">全宗默认<StableSelect label="全宗默认培养方针" :model-value="state.settings.disciplePolicy" :options="policyOptions" @update:model-value="actions.setSetting('disciplePolicy', $event)" /></label>
            <label class="training-field">重点覆盖<StableSelect label="重点弟子培养方针" :model-value="state.settings.disciplePolicyFocus" :options="focusPolicyOptions" @update:model-value="actions.setSetting('disciplePolicyFocus', $event)" /></label>
          </div>
          <ul class="small dim policy-notes"><li v-for="[id, text] in POLICY_NOTES" :key="id"><b>{{ POLICY_NAMES[id] }}</b>：{{ text }}</li></ul>
          <p class="small dim">全宗默认适用于所有人；重点名单可选覆盖或继承。配置方针不会打开任何自动开关；默认的重点培养沿用旧自动突破与重点顺序，自然修行仅被动成长、不自动支付，其余方针只在已授权的自动操作中生效。</p>
          <div class="training-budget">
            <label class="sw"><input type="checkbox" :checked="state.settings.autoBreakthrough" :disabled="breakthroughLocked && !state.settings.autoBreakthrough" @change="actions.setSetting('autoBreakthrough', $event.target.checked)" />自动突破</label>
            <span v-if="breakthroughLocked" class="small dim">需参悟《因材施教》</span>
            <label class="sw"><input type="checkbox" :checked="state.settings.autoDiscipleGuard" :disabled="breakthroughLocked && !state.settings.autoDiscipleGuard" @change="actions.setSetting('autoDiscipleGuard', $event.target.checked)" />自动护道</label>
            <label class="training-field">人选<StableSelect label="自动培养适用人选" :model-value="state.settings.autoBreakthroughScope" :options="scopeOptions" @update:model-value="actions.setSetting('autoBreakthroughScope', $event)" /></label>
            <label class="training-field">止步<StableSelect label="自动突破目标上限" :model-value="state.settings.autoBreakthroughCap" :options="capOptions" @update:model-value="actions.setSetting('autoBreakthroughCap', $event)" /></label>
            <label class="training-field">灵气底线<StableSelect label="自动培养灵气底线" :model-value="state.settings.trainingQiFloorSeconds" :options="floorOptions" @update:model-value="actions.setSetting('trainingQiFloorSeconds', $event)" /></label>
          </div>
          <p class="small dim">自动护道需《因材施教》：只有自动突破已开启且本次可执行时才与突破合并核价；付不起护道则按原可突破条件裸试，保底与已有护道不重复购买。</p>
          <div class="training-budget">
            <label class="sw"><input type="checkbox" :checked="state.settings.autoDisciplePill" :disabled="(!autoPillEnabled || !!pillLockReason) && !state.settings.autoDisciplePill" @change="actions.setSetting('autoDisciplePill', $event.target.checked)" />自动服丹</label>
            <span v-if="pillLockReason" class="small dim">{{ pillLockReason }}</span>
            <label class="training-field">丹药<StableSelect label="自动服丹品种" :model-value="state.settings.autoDisciplePillItem" :options="pillItemOptions" @update:model-value="actions.setSetting('autoDisciplePillItem', $event)" /></label>
            <label class="sw"><input type="checkbox" :checked="state.settings.autoDiscipleWash" :disabled="washLocked && !state.settings.autoDiscipleWash" @change="actions.setSetting('autoDiscipleWash', $event.target.checked)" />自动洗髓</label>
            <span v-if="washLocked" class="small dim">需本世建成洗髓小界（世界·洗髓）</span>
            <label class="training-field">洗髓目标<StableSelect label="自动洗髓目标灵根" :model-value="state.settings.autoDiscipleWashTarget" :options="washTargetOptions" @update:model-value="actions.setSetting('autoDiscipleWashTarget', $event)" /></label>
          </div>
          <p class="small dim">自动培养按洗髓 → 补修服丹 → 尝试突破的顺序处理；先筛有效人选、作用范围和目标，再按方针排序。任何方针都不绕过单项开关；到目标境界即停止自动补修与突破，手动入口保留。</p>
          <details class="training-budget reserve-settings">
            <summary>自动培养预留量（{{ autoFloorList.length ? autoFloorList.map(entry => `${entry.label} ${fmtAmount(entry.value)}`).join('、') : '当前无底线' }}）</summary>
            <p class="small dim">同一资源取所有适用底线的最大值：宗门下一境材料保留、灵气口粮底线、各项材料保留与终极准备预留。按实际消耗逐项检查，扣后可以等于底线；手动单人操作沿用原规则。</p>
            <div class="reserve-grid">
              <label v-for="id in reserveIds" :key="id" class="reserve-field"><span>{{ RESOURCE_MAP[id].name }}</span><input type="number" min="0" step="any" :value="reserveText(id)" :aria-label="`${RESOURCE_MAP[id].name}自动培养保留量`" @change="setReserve(id, $event.target.value)" /></label>
            </div>
            <label class="training-field">终极准备预留（人）<input type="number" min="0" max="100000" step="1" :value="state.settings.finalPreparationReserveCount" aria-label="终极准备预留人数" @change="actions.setSetting('finalPreparationReserveCount', $event.target.value)" /></label>
            <p class="small dim">终极准备预留 = 清灵髓30、灵宝2、九转丹5 × 人数，再与上述宗门与材料底线逐资源取高。</p>
          </details>
        </section>
        <details class="training-overview heritage-overview" open aria-label="宗门传承">
          <summary class="small"><strong>宗门传承</strong> <span class="dim">历史最高培养境界 {{ REALMS[state.samsara?.heritage?.highestRealm || 0]?.name }} · 本世与永久历史分列</span></summary>
          <p class="small dim">本世真实成功人数按目标境界分档并随重开清空；永久历史与典籍跨世保留。旧档不能证明的首人、单世人数从 0 开始，不伪造过往事件。名录权限未开时不开放完整离册名录。</p>
          <div class="heritage-list">
            <div v-for="row in heritageRows" :key="row.target" class="heritage-row small">
              <span class="heritage-realm"><b>{{ row.realmName }}</b></span>
              <span>本世 <b>{{ row.actualCount }}</b> 人 → {{ HERITAGE_TIERS[row.actualTier].count }} 人档 · 典籍 {{ row.book.level }} 级（永久下限 {{ HERITAGE_TIERS[row.bookTier].count }} 人档）· 实际 {{ HERITAGE_TIERS[row.tier].count }} 人档：修炼速度 +{{ Math.round(row.speed * 100) }}% / 突破率 +{{ Math.round(row.breakthrough * 100) }} 个百分点</span>
              <span class="dim">下一档：{{ row.nextCount === null ? '已满' : `再 ${row.nextNeed} 人 → ${row.nextCount} 人档` }} · 首人 {{ row.first ? `${row.first.name}（第${row.first.life}世 · 成员 #${row.first.memberId}）` : '尚无真实突破' }} · 单世最高 {{ row.maxSingleLife }} 人</span>
              <span class="dim">典籍下一级：{{ row.book.maxed ? '已满级' : `${fmtAmount(row.book.cost)} 道果` }}<template v-if="row.book.owned"> · <button type="button" class="btn" @click="actions.buyHeritageBook(row.target)">购买典籍 Lv.{{ row.book.level + 1 }}</button></template><template v-else> · {{ bookBlockReason(row) }}</template></span>
            </div>
          </div>
          <p class="small dim">当前可购 {{ bookPurchasableCount }} 篇。道果区开启且历史上该境至少一次真实突破后方可购买；实时生效，不增加人数、不写入首人。</p>
        </details>
      </div>
      <div v-show="activeTab === 'roster'" ref="managementPanel" class="management-surface" role="region" aria-label="弟子管理" tabindex="-1">
      <div class="management-toolbar">
        <input v-model="search" class="member-search" type="search" aria-label="搜索弟子" placeholder="搜索姓名或编号" />
        <StableSelect v-model="sortOrder" label="弟子排序" :options="sortOptions" />
      </div>
      <div class="management-status" role="group" aria-label="弟子状态筛选">
        <button v-for="option in statusOptions" :key="option.value" class="btn" :aria-pressed="statusFilter === option.value" @click="statusFilter = option.value">{{ option.label }} <span class="dim">{{ statusCounts[option.value] }}</span></button>
      </div>
      <details class="management-fold">
        <summary>更多筛选<span v-if="advancedFilterCount" class="small dim">已启用 {{ advancedFilterCount }} 项</span></summary>
      <div class="management-filters" role="group" aria-label="弟子筛选">
        <label class="management-field"><span>岗位</span><StableSelect v-model="jobFilter" label="弟子岗位筛选" :options="jobFilterOptions" /></label>
        <label class="management-field"><span>境界</span>
          <StableSelect v-model="realmFilter" label="弟子境界筛选" :options="realmOptions" />
        </label>
        <label class="management-field"><span>灵根</span>
          <StableSelect v-model="rootFilter" label="弟子灵根筛选" :options="rootOptions" />
        </label>
        <label class="management-field"><span>天赋</span>
          <StableSelect v-model="talentFilter" label="弟子天赋筛选" :options="talentOptions" />
        </label>
        <label v-if="derived.discipleTrainingUnlocked" class="management-field"><span>培养</span>
          <StableSelect v-model="trainFilter" label="弟子培养筛选" :options="trainOptions" />
        </label>
        <label class="management-field"><span>重点</span>
          <StableSelect v-model="focusFilter" label="弟子重点筛选" :options="focusOptions" />
        </label>
      </div>
      </details>
      <div class="management-selection">
        <span class="small dim">找到 {{ filtered.length }} / {{ state.disciples.members.length }} 人<span v-if="selectedIds.length"> · 已选 {{ selectedIds.length }} 人</span></span>
        <div class="management-selection-actions">
          <button v-if="search.trim() || statusFilter !== 'all' || advancedFilterCount" class="btn" @click="resetFilters">清除筛选</button>
          <button class="btn" :disabled="!visible.length || pageSelected" @click="selectPage()">选择本页</button>
          <button class="btn" :disabled="!filtered.length || selectedIds.length === filtered.length" @click="selected = filtered.map(member => member.id)">选择全部结果（{{ filtered.length }}）</button>
          <button class="btn" :disabled="!selectedIds.length" @click="selected = []">取消选择</button>
        </div>
      </div>

        <div v-if="selectedIds.length" class="management-batch" role="group" aria-label="弟子批量操作">
          <strong class="small">已选 {{ selectedIds.length }} 人</strong>
          <div class="member-actions">
            <span v-if="selectedGuarded" class="small">将消耗已预付护劫丹 {{ selectedGuarded }} 枚</span>
            <button class="btn" :disabled="!canBatchBreakthrough" @click="actions.breakthroughDisciples(selectedIds)">所选弟子突破</button>
            <button class="btn" @click="actions.setDiscipleFocus(selectedIds, true)">标为重点</button>
            <button class="btn" @click="actions.setDiscipleFocus(selectedIds, false)">取消重点</button>
            <button v-if="derived.discipleTrainingUnlocked" class="btn" @click="actions.applyDiscipleAid(selectedIds)">所选护道</button>
          </div>
          <div class="management-assignment">
            <StableSelect v-model="targetRole" label="所选弟子的岗位" :options="roleOptions" />
            <button class="btn" @click="assignSelected">改派所选弟子</button>
          </div>
          <DiscipleCultivation :ids="selectedIds" batch />
          <details class="batch-more"><summary>批量洗髓</summary><DiscipleMarrow :ids="selectedIds" batch /></details>
          <details class="batch-more">
            <summary>其他批量操作</summary>
            <button v-if="state.realm >= 10" class="btn" @click="actions.samsara('finalPreparation', selectedIds)">所选终极准备 · 每人清灵髓30、灵宝2、九转丹5</button>
            <button class="btn danger" :disabled="!dismissal.count || !dismissal.affordable" @click="dismiss(selectedIds)">逐出所选 · 灵气 {{ fmtCost(dismissal.cost.qi) }}</button>
          </details>
          <span class="small dim">仅操作当前筛选结果中的所选弟子；更改筛选会清空选择。</span>
        </div>
        <div ref="rosterLayout" class="roster-layout">
          <div class="member-list-region" role="region" aria-label="弟子管理列表">
            <table v-if="managementRows.length" class="grid disciple-list">
              <colgroup><col style="width:32px"><col><col style="width:22%"><col style="width:29%"></colgroup>
              <thead><tr><th><input type="checkbox" aria-label="选择本页弟子" :checked="pageSelected" :indeterminate="selectedOnPage > 0 && !pageSelected" @change="selectPage($event.target.checked)" /></th><th>弟子</th><th>境界</th><th>修炼状态</th></tr></thead>
              <tbody>
                <tr v-for="member in managementRows" :key="member.id" class="member-row" :class="{ 'member-selected': selectedSet.has(member.id), 'member-active': activeMember?.id === member.id }">
                  <td><input v-model="selected" type="checkbox" :value="member.id" :aria-label="`选择弟子${member.id}`" /></td>
                  <td>
                    <div class="member-identity">
                      <button class="member-name" :aria-label="`查看${member.name}详情`" :title="member.name" @click="openMember(member.id)">{{ member.name }}</button>
                      <span v-if="member.focus" class="focus-flag">重点</span>
                    </div>
                  </td>
                  <td class="dim">{{ REALMS[member.realm].name }} <small>{{ member.assignment }}{{ member.pendingTribulationRealm ? " · 护劫丹" : "" }}</small></td>
                  <td :class="member.preview.ready ? (member.preview.affordable ? 'good' : 'bad') : 'dim'">
                    {{ member.preview.ready && !member.preview.affordable ? '突破缺料' : member.preview.status === '受宗门境界限制' ? '境界受限' : member.preview.status }}
                  </td>
                </tr>
              </tbody>
            </table>
            <p v-else class="small dim">{{ state.disciples.members.length ? '没有符合条件的弟子，可清除筛选后重试。' : '暂无弟子，招募后即可在此管理。' }}</p>
            <div v-if="pages > 1" class="btn-row pagination">
              <button class="btn" :disabled="page <= 0" @click="page = Math.max(0, Math.min(page, pages - 1) - 1)">上一页</button>
              <span>{{ Math.min(page, pages - 1) + 1 }} / {{ pages }} 页，每页30人</span>
              <button class="btn" :disabled="page >= pages - 1" @click="page++">下一页</button>
            </div>
          </div>
          <DiscipleDetail v-if="activeMember" class="desktop-detail" :member="activeMember" :roles="roleOptions" @dismiss="dismiss" />
        </div>
        <dialog ref="detailDialog" class="member-dialog" aria-label="弟子个人详情">
          <form method="dialog" class="dialog-close"><button class="btn" aria-label="关闭弟子详情">关闭</button></form>
          <DiscipleDetail v-if="activeMember" :member="activeMember" :roles="roleOptions" @dismiss="dismiss" />
        </dialog>
      </div>
    </div>
  </div>
</template>

<style scoped>
.disciple-panel { min-width: 0; }
.disciple-head, .disciple-summary, .disciple-tabs, .management-toolbar, .management-status, .member-actions, .management-selection, .management-selection-actions, .management-assignment, .training-budget, .training-field { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.disciple-head { justify-content: space-between; }
.disciple-summary { padding: 10px 14px; gap: 8px 18px; font-size: 13px; }
.disciple-tabs { padding: 0 14px 10px; border-bottom: 1px solid var(--line-soft); }
.disciple-tabs .btn, .management-status .btn, .member-actions .btn { margin: 0; }
.disciple-tabs .btn[aria-pressed='true'], .management-status .btn[aria-pressed='true'] { border-color: var(--accent); color: var(--accent); background: var(--line-soft); }
.management-toolbar, .management-status, .management-selection { margin-bottom: 10px; }
.management-toolbar .member-search { flex: 1 1 160px; min-width: 0; }
.management-toolbar select { flex: 0 1 130px; min-width: 0; }
.management-selection { justify-content: space-between; font-size: 13px; }
.management-fold { border-bottom: 1px solid var(--line-soft); margin-bottom: 10px; }
summary { cursor: pointer; padding: 6px 0; font-size: 13px; }
.management-fold summary span { margin-left: 10px; }
.management-filters { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; padding-bottom: 10px; }
.management-field { display: grid; gap: 4px; min-width: 0; color: var(--dim); font-size: 13px; }
.management-field select { width: 100%; min-width: 0; }
.management-batch { display: grid; gap: 12px; padding: 12px; margin-bottom: 12px; border: 1px solid var(--line-soft); }
.management-assignment select { max-width: 100%; }
.roster-layout { display: grid; grid-template-columns: minmax(0, 1fr) 290px; gap: 16px; align-items: start; }
.member-list-region { min-width: 0; }
.disciple-list { table-layout: fixed; width: 100%; }
.disciple-list th, .disciple-list td { padding: 5px 4px; vertical-align: middle; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.member-row.member-selected { background: var(--line-soft); }
.member-row.member-active { box-shadow: inset 3px 0 var(--accent); }
.member-identity { display: flex; align-items: center; gap: 5px; }
.member-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: inherit; border: 0; background: transparent; padding: 0; color: var(--text); text-decoration: underline dotted; text-underline-offset: 3px; cursor: pointer; }
.focus-flag { flex: none; color: var(--accent); font-size: 12px; }
.pagination { margin-top: 12px; }
.training-settings { display: grid; gap: 14px; }
.training-overview { display: grid; gap: 8px; padding: 12px; border: 1px solid var(--line-soft); min-width: 0; }
.training-overview p { margin: 0; overflow-wrap: anywhere; }
.training-overview > .btn { justify-self: start; margin: 0; }
.training-counts { display: flex; flex-wrap: wrap; gap: 6px 16px; font-size: 13px; }
.training-budget { padding: 12px 0; border-bottom: 1px solid var(--line-soft); }
.training-budget p { width: 100%; margin: 0; }
.training-field { font-size: 13px; }
.chip-button { padding: 1px 8px; border: 1px solid var(--line-soft); border-radius: 999px; background: transparent; color: inherit; font: inherit; font-size: 12px; cursor: pointer; }
.chip-button:disabled { opacity: .45; cursor: default; }
.chip-button b { color: var(--accent); }
.realm-distribution { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.policy-notes { display: grid; gap: 2px; margin: 0; padding-left: 18px; }
.reserve-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 150px), 1fr)); gap: 8px; width: 100%; }
.reserve-field { display: grid; gap: 3px; min-width: 0; font-size: 12px; }
.reserve-field input, .training-field input[type='number'] { width: 100%; min-width: 0; max-width: 140px; box-sizing: border-box; }
.heritage-list { display: grid; gap: 6px; min-width: 0; }
.heritage-row { display: flex; flex-wrap: wrap; gap: 2px 10px; min-width: 0; padding: 6px 0; border-top: 1px solid var(--line-soft); overflow-wrap: anywhere; }
.heritage-realm { flex: 0 0 4em; }
.heritage-overview > summary { padding: 0; }
.heritage-overview > summary .dim { margin-left: 8px; }
.policy-settings details summary { font-size: 13px; }
.policy-settings > p { margin: 0; }
.member-dialog { width: min(600px, calc(100% - 24px)); max-height: 85vh; padding: 12px; border: 1px solid var(--line); background: var(--bg); color: var(--text); overflow-y: auto; }
.member-dialog::backdrop { background: rgb(0 0 0 / .4); }
.dialog-close { display: flex; justify-content: flex-end; margin-bottom: 8px; }
.recruit-block { margin-top: 12px; }
.recruit-header, .recruit-mode, .recruit-tier-title { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; }
.recruit-header { justify-content: space-between; }
.recruit-heading { font-weight: 600; }
.recruit-mode { color: var(--dim); font-size: 13px; }
.recruit-mode .selected { color: var(--text); }
.recruit-switch { width: 44px; height: 26px; padding: 3px; border: 1px solid var(--line); border-radius: 20px; background: var(--line-soft); cursor: pointer; }
.recruit-switch[aria-checked='true'] { background: var(--accent); }
.recruit-switch-thumb { display: block; width: 18px; height: 18px; border-radius: 50%; background: var(--bg); }
.recruit-switch[aria-checked='true'] .recruit-switch-thumb { transform: translateX(18px); }
.recruit-tiers { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 160px), 1fr)); gap: 8px; margin-top: 12px; }
.recruit-tier { display: grid; gap: 8px; width: 100%; height: 100%; margin: 0; padding: 10px 12px; text-align: left; }
.recruit-glyph { display: inline-grid; place-items: center; width: 24px; height: 24px; border: 1px solid currentColor; color: var(--accent); }
.recruit-tier-cost { font-size: 12px; color: var(--dim); white-space: normal; overflow-wrap: anywhere; }
@container content (max-width: 899px) { .roster-layout { grid-template-columns: 1fr; } .desktop-detail { display: none; } }
@container content (max-width: 620px) {
  .management-filters { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .disciple-list { font-size: 12px; }
}
@media (pointer: coarse) { .member-name, .disciple-tabs .btn { min-height: 44px; } }
</style>
