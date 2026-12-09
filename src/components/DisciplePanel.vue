<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { state, derived, actions } from '@/game/store'
import { JOBS } from '@/data/jobs'
import { idleDisciples, nextArrivalIn, isManualRecruit, discipleBreakthroughPreview, discipleBatchBreakthroughPreview, discipleDismissalPreview, discipleAidPreview, recruitPreview, canAfford } from '@/game/engine'
import { REALMS } from '@/data/realms'
import { invitationCapacity } from '@/data/samsara'
import { cultivationRequired, cultivationRate, discipleFactor, discipleAnnualBaseUpkeep, discipleDismissalCost, discipleResidenceYears, SPIRITUAL_ROOTS, SPIRITUAL_ROOT_MAP, sortDisciples, RECRUIT_TIERS } from '@/data/disciples'
import { TALENT_MAP, talentBonus, talentMatches, talentDescription } from '@/data/talents'
import { costLabel } from '@/game/pricing'
import { RESOURCE_MAP } from '@/data/resources'
import { fmt, fmtCost, fmtRate, fmtTime } from '@/game/format'
import { ZERO, money, moneyFinite } from '@/game/decimal'
import HoverTip from './HoverTip.vue'
import StableSelect from './StableSelect.vue'
import { discipleSpeed, loyaltyEfficiency } from '@/data/samsara'
import DiscipleDetail from './DiscipleDetail.vue'
import DiscipleCultivation from './DiscipleCultivation.vue'

const idle = computed(() => idleDisciples(state))
const waitNext = computed(() => nextArrivalIn(state, derived))
// 主动招募（《招贤纳士》解锁）：与自动前来互斥，见 docs/DISCIPLE-PROGRESSION.md §2.5。
const recruitManual = computed(() => isManualRecruit(state, derived))
const recruitCards = computed(() => derived.recruitModeUnlocked
  ? RECRUIT_TIERS.map(tier => recruitPreview(state, derived, tier.id))
  : [])
const activeTab = ref('training')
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
  { value: 'mission', label: '驻守', matches: member => !!member.onMission },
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
  talentMatches(member, talentFilter.value)), sortOrder.value))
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
    ...member, factor: discipleFactor(member, state.realm),
    jobFactor: discipleFactor(member, state.realm) * (1 + talentBonus(member, 'job')) * loyaltyEfficiency(member),
    talentRows: (member.talents || []).map(entry => {
      const meta = TALENT_MAP[entry.id]
      return meta ? { ...meta, level: entry.level, description: talentDescription(meta, entry.level) } : null
    }).filter(Boolean),
    aid: discipleAidPreview(state, member),
    rate: cultivationRate(member) * discipleSpeed(state), root: SPIRITUAL_ROOT_MAP[member.spiritualRoot],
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
            <span>修炼中 <b>{{ trainingCounts.training }}</b></span>
            <span>待突破 <b>{{ readyIds.length }}</b></span>
            <span v-if="trainingCounts.cooling">调息中 <b>{{ trainingCounts.cooling }}</b></span>
            <span v-if="trainingCounts.capped">受宗门境界限制 <b>{{ trainingCounts.capped }}</b></span>
          </div>
          <p v-if="batchPreview.entries.length" class="small">本批可尝试 {{ batchPreview.entries.length }} 人，消耗 {{ costText(batchPreview.cost) }}。</p>
          <p v-else-if="!readyIds.length" class="small dim">当前没有修满且可进入下一境的弟子。</p>
          <p v-if="batchPreview.blockedBy.length" class="small dim">
            {{ batchPreview.reserved ? '需保留给宗门破境' : '材料不足' }} · {{ batchPreview.blockedBy.map(id => RESOURCE_MAP[id].name).join('、') }}，余下 {{ readyIds.length - batchPreview.entries.length }} 人等待。
          </p>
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
        <template v-if="derived.autoDiscipleBreakthroughUnlocked">
          <div class="training-budget">
            <label class="sw"><input type="checkbox" :checked="state.settings.autoBreakthrough" @change="actions.setSetting('autoBreakthrough', $event.target.checked)" />自动突破</label>
            <label class="training-field">人选<StableSelect label="自动突破适用人选" :model-value="state.settings.autoBreakthroughScope" :options="scopeOptions" @update:model-value="actions.setSetting('autoBreakthroughScope', $event)" /></label>
            <label class="training-field">止步<StableSelect label="自动突破目标上限" :model-value="state.settings.autoBreakthroughCap" :options="capOptions" @update:model-value="actions.setSetting('autoBreakthroughCap', $event)" /></label>
            <label class="training-field">灵气底线<StableSelect label="自动突破灵气底线" :model-value="state.settings.trainingQiFloorSeconds" :options="floorOptions" @update:model-value="actions.setSetting('trainingQiFloorSeconds', $event)" /></label>
          </div>
          <p class="small dim">{{ state.settings.autoBreakthrough ? '已开启' : '未开启' }} · 重点优先；修满且调息结束后尝试，缺料、达到上限或触及材料保留时等待，在线与有效离线均执行。</p>
        </template>
        <p v-else class="small dim">参悟《因材施教》后可设置自动突破。</p>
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
                  <td class="dim">{{ REALMS[member.realm].name }}</td>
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
