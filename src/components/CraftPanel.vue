<script setup>
/** 完整炼制页与左栏快捷炼制共用同一套操作、状态和悬停明细。 */
import { computed, reactive, ref } from 'vue'
import { state, derived, actions, highlightCost, clearHighlight } from '@/game/store'
import { CRAFTS, craftCost } from '@/data/crafts'
import { CRAFT_GROUPS, craftGroup, craftDisplayOrder } from '@/data/craftPresentation'
import { PROCESSING_STATIONS, RECIPE_STATIONS, PROCESSING_MODES, processingModeUnlocked } from '@/data/industry'
import { isCraftUnlocked, autoCraftStatus, maxCraftableMoney, craftYield, craftTarget, isProgressionVisible, isCostRevealed, processingPlan, processingBottleneck, craftAdvice } from '@/game/engine'
import { describeNeeds } from '@/game/effectsText'
import { fmt, fmtPercent, fmtStock, fmtCost } from '@/game/format'
import { ZERO, MONEY_INFINITY, money, moneyGte, moneyLt, moneyToCount } from '@/game/decimal'
import { enough as enoughOf } from '@/game/pricing'
import { resourceName } from '@/data/resources'
import { CONFIG } from '@/data/config'
import { CALENDAR } from '@/data/calendar'
import HoverTip from './HoverTip.vue'
import CostRows from './CostRows.vue'
import StableSelect from './StableSelect.vue'

const emit = defineEmits(['open-full'])
const search = ref('')
const props = defineProps({ compact: Boolean })
const FILTERS = computed(() => [{ id: 'all', name: '全部' },
  ...CRAFT_GROUPS.filter(group => allRows.value.some(row => craftGroup(row.meta) === group.id && isCostRevealed(state, row.meta.cost))),
  { id: 'auto', name: '已选自动' }])
// 旧存档的基础／进阶筛选回落到全部，不修改存档结构。
const filter = computed(() => FILTERS.value.some(f => f.id === state.ui.craftFilter) ? state.ui.craftFilter : 'all')
const filterOptions = computed(() => FILTERS.value.map(f => ({ value: f.id, label: f.name })))
const modeOptions = computed(() => Object.entries(PROCESSING_MODES)
  .filter(([id]) => processingModeUnlocked(state, id))
  .map(([value, { batch }]) => ({ value, label: batch + '×' })))
const reserveOptions = [0, 10, 20, 30, 50].map(value => ({ value, label: `${value}% 仓储` }))
// 库存每帧刷新；编辑中的草稿不能被尚未提交的库存目标覆盖。
const targetDrafts = reactive({})
const reserveDrafts = reactive({})
const advice = ref(null)
const adviceReserves = ref([])
const adviceTargets = ref([])
const adviceNotice = ref('')
function refreshAdvice() {
  advice.value = craftAdvice(state, derived)
  adviceReserves.value = advice.value.reserves.filter(row => row.selected).map(row => row.id)
  adviceTargets.value = advice.value.targets.filter(row => row.selected).map(row => row.id)
}
function toggleAdvice() {
  adviceNotice.value = ''
  if (advice.value) advice.value = null
  else refreshAdvice()
}
function selectAdviceReserve(id, checked) {
  if (craftAdvice(state, derived).signature !== advice.value.signature) {
    refreshAdvice()
    adviceNotice.value = '配方或设置已变化，建议已刷新，请重新选择。'
    return
  }
  adviceReserves.value = checked ? [...adviceReserves.value, id] : adviceReserves.value.filter(value => value !== id)
  advice.value = craftAdvice(state, derived, adviceReserves.value)
}
function selectAdviceTarget(id, checked) {
  adviceTargets.value = checked ? [...adviceTargets.value, id] : adviceTargets.value.filter(value => value !== id)
}
function applyAdvice() {
  if (!actions.applyCraftAdvice({ signature: advice.value.signature, reserveIds: adviceReserves.value, targetIds: adviceTargets.value })) {
    refreshAdvice()
    adviceNotice.value = '配方或设置已变化，建议已刷新，请核对后再应用。'
    return
  }
  for (const id of adviceReserves.value) delete reserveDrafts[id]
  for (const id of adviceTargets.value) delete targetDrafts[id]
  advice.value = null
  adviceNotice.value = ''
}
const plan = computed(() => processingPlan(state, derived))
const stationRows = computed(() => PROCESSING_STATIONS
  .filter(station => allRows.value.some(row => RECIPE_STATIONS[row.meta.id] === station.id)))

function stationMode(id) {
  const selected = state.settings.processingModes[id]
  return processingModeUnlocked(state, selected) ? selected : 'normal'
}

/** 每秒金额 → 每分钟文本；出项（负数）取正后另走 expensePerMinute。 */
function perMinute(value) {
  return fmt(money(value ?? ZERO).times(60))
}
function expensePerMinute(value) {
  return fmt(money(value ?? ZERO).negated().times(60))
}
/** 成品是否已满仓（上限可能是 MONEY_INFINITY 哨兵） */
function outputFull(row) {
  return moneyGte(row.have, row.max)
}
/** 库存目标是金额（整数，不封顶安全整数）：输入框里写普通整数串或科学计数法，不能写 k/m 缩写 */
function targetText(id) {
  return craftTarget(state, derived, id).toString()
}
function targetLabel(id) {
  const target = craftTarget(state, derived, id)
  return target.isZero() ? '不限' : fmtStock(target)
}
/** 逐项材料保留量（金额）在输入框里的字符串形态；新档由初始状态写入建议值。 */
function reserveText(id) {
  return (state.settings.craftReserves?.[id] ?? ZERO).toString()
}

/** 批量快捷：按「材料能做出的份数」取比例 */
const BATCHES = [
  { frac: 0.25, label: '¼料' },
  { frac: 0.5, label: '½料' },
  { frac: 1, label: '全部' },
]

const displayRecipes = CRAFTS.filter(recipe => !recipe.manualOnly).sort((a, b) => craftDisplayOrder(a) - craftDisplayOrder(b))
const unlockedRecipes = computed(() => displayRecipes.filter(c => isCraftUnlocked(state, c)))
const allRows = computed(() =>
  unlockedRecipes.value.filter(c => !props.compact || state.settings.quickCrafts.includes(c.id)).map((c) => {
    // 份数是金额：按钮可用性与「¼料 / ½料 / 全部」都用完整份数，不截成安全整数。
    const canMakeMoney = maxCraftableMoney(state, derived, c.id)
    const canMake = moneyToCount(canMakeMoney)
    const autoStatus = autoCraftStatus(state, derived, c.id, plan.value)
    return {
      meta: c,
      cost: craftCost(derived, c),
      yield: craftYield(derived, c),
      affordable: canMake >= 1,
      auto: !!state.autoCraft[c.id],
      have: state.resources[c.out] ?? ZERO,
      max: derived.max[c.out] ?? MONEY_INFINITY,
      autoStatus,
      batches: BATCHES.map((b) => ({ ...b, count: canMakeMoney.times(b.frac).floor() })),
    }
  }),
)

const allAuto = computed(() => allRows.value.length > 0 && allRows.value.every(row => row.auto))
const reserveResources = computed(() => [...new Set(allRows.value.flatMap(row => Object.keys(row.meta.cost)))]
  .filter(id => state.seen[id]))

function updateReserve(id, event) {
  // 保留量是金额：输入框只把原始字符串交出去，由 store 按金额域解码校验。
  actions.setSetting('craftReserves', { ...state.settings.craftReserves, [id]: event.target.value })
  delete reserveDrafts[id]
  event.target.value = reserveText(id)
}
const someAuto = computed(() => allRows.value.some(row => row.auto))

const rows = computed(() => {
  // 30% 峰值露出只约束完整炼制页；左栏快捷入口是玩家已固定的配方，不能因为还没见过费用资源就整块消失。
  if (props.compact) return allRows.value
  const revealed = allRows.value.filter(row => isCostRevealed(state, row.meta.cost))
  return revealed.filter(row => {
    if (filter.value === 'auto' && !row.auto) return false
    if (!['auto', 'all'].includes(filter.value) && craftGroup(row.meta) !== filter.value) return false
    return !search.value || row.meta.name.includes(search.value) || resourceName(row.meta.out).includes(search.value)
      || Object.keys(row.cost).some(id => resourceName(id).includes(search.value))
  })
})

// 完整页才显示瓶颈；快捷栏不计算，同一行的原因和缺口共享一次结果。
const bottlenecks = computed(() => Object.fromEntries(rows.value.filter(row => row.autoStatus.line)
  .map(row => [row.meta.id, processingBottleneck(state, derived, row.meta.id, plan.value, row.autoStatus)])))

const locked = computed(() =>
  displayRecipes.filter((c) => !isCraftUnlocked(state, c) && isProgressionVisible(state, c.needs, c.cost)).map((c) => ({
    meta: c,
    needs: describeNeeds(c.needs).join('，'),
  })),
)

function prioritySelected(row) {
  return state.settings.autoCraftPriority === row.meta.id
}
function prioritize(row) {
  actions.setSetting('autoCraftPriority', row.meta.id)
}

function updateTarget(id, event) {
  // 库存目标是金额：输入框交出字符串，setCraftTarget 自己按金额域校验并转整数。
  actions.setCraftTarget(id, event.target.value)
  delete targetDrafts[id]
  event.target.value = targetText(id)
}
function updateQuick(id, event) {
  actions.toggleQuickCraft(id)
  event.target.checked = state.settings.quickCrafts.includes(id)
}
const condenseStatus = computed(() => {
  if (!state.settings.autoCraftOn) return '凝灵诀 · 总开关已暂停'
  if (!state.upgrades.qiLiquid) return '凝灵诀 · 需凝气化液'
  const liquid = state.resources.spiritLiquid ?? ZERO
  const target = craftTarget(state, derived, 'condenseLiquid')
  if (target.gt(0) && moneyGte(liquid, target)) return '凝灵诀 · 目标已达'
  if (moneyGte(liquid, derived.max.spiritLiquid ?? MONEY_INFINITY)) return '凝灵诀 · 灵液满仓'
  const qiCost = craftCost(derived, CRAFTS.find(c => c.id === 'condenseLiquid')).qi
  if (moneyLt(state.resources.qi ?? ZERO, qiCost ?? ZERO)) return '凝灵诀 · 缺灵气暂停'
  return '凝灵诀 · 节气满仓自凝灵液'
})
</script>

<template>
  <div class="box" :class="compact ? 'craft-quick' : 'craft-full'">
    <div class="box-head">
      <HoverTip :label="compact ? '快捷炼制' : '炼制'">
        <template #tip>
          <p>手动制作立即扣料入库。批量按钮按现有材料可做的份数计算。</p>
          <p>在炼制页勾选「快捷」，即可从资源栏直接制作。</p>
          <p>自动炼制需开启总开关并勾选配方。库存达标后暂停，消耗后补回，目标为 0 时不限量。</p>
          <p v-if="modeOptions.length > 1">在高级设置调整工位批量，同一工位的配方共用档位。</p>
        </template>
      </HoverTip>
      <span v-if="!compact" class="hint">制作加成 +{{ fmtPercent(derived.craftBonus) }}</span>
      <button v-if="compact" class="craft-open" @click="actions.setTab('craft'); emit('open-full')">全部配方 →</button>
    </div>
    <div class="box-body">
      <section v-if="!compact" class="craft-automation">
        <div class="craft-settings small">
          <HoverTip title="自动炼制">
            <label class="sw"><input type="checkbox" :checked="state.settings.autoCraftOn" @change="actions.setSetting('autoCraftOn', $event.target.checked)" />自动炼制总开关</label>
            <template #tip>
              <p>开启后按时制作已勾选的配方。手动制作仍可使用预留材料，也不受库存目标限制。</p>
              <p v-if="!derived.autoCraftUnlocked">参悟《心有灵犀》或取得首颗道果后，可勾选自动配方。</p>
            </template>
          </HoverTip>
          <HoverTip title="全部自动" description="选择全部已开放配方；不受筛选影响，总开关保持不变。">
            <label class="sw"><input type="checkbox" aria-label="全部自动" :checked="allAuto" :indeterminate.prop="someAuto && !allAuto" :disabled="!derived.autoCraftUnlocked" @change="actions.setAllAutoCraft($event.target.checked)" />全部自动</label>
          </HoverTip>
          <span :class="state.settings.autoCraftOn ? 'dim' : 'warn'">{{ state.settings.autoCraftOn ? `已选 ${allRows.filter(row => row.auto).length} 个自动配方` : '总开关已暂停' }}</span>
        </div>
        <div v-if="derived.craftTargetsUnlocked" class="craft-settings small">
          <button class="btn" :aria-expanded="!!advice" @click="toggleAdvice">{{ advice ? '收起建议' : '挂机建议' }}</button>
          <label v-if="derived.daoAutomation">材料保留
            <StableSelect label="自动炼制材料保留" :model-value="state.settings.craftReservePercent" :options="reserveOptions" @update:model-value="actions.setSetting('craftReservePercent', $event)" />
          </label>
          <details>
            <summary>逐项保留材料</summary>
            <p class="dim">自动炼制会留下这些材料，填 0 取消该项保留。</p>
            <label v-for="id in reserveResources" :key="id">{{ resourceName(id) }}
              <input type="number" min="0" step="any" :aria-label="`${resourceName(id)}保留数量`"
                :value="reserveDrafts[id] ?? reserveText(id)"
                @input="reserveDrafts[id] = $event.target.value" @change="updateReserve(id, $event)" />
            </label>
          </details>
        </div>
        <section v-if="advice && derived.craftTargetsUnlocked" class="craft-advice small" aria-label="挂机建议预览">
          <p>只配置已勾选的自动配方，不会开启产线。已有设置默认保留，勾选后才覆盖；应用后可继续手动修改。</p>
          <p v-if="!advice.targets.length">先选择需要自动炼制的配方。</p>
          <template v-else>
            <p>材料保留：按最大单次下游耗料的5倍建议；库存目标：按10份产出建议，中层至少覆盖有效保留量和一份补货。</p>
            <div v-if="advice.reserves.length" class="box-sub">材料保留</div>
            <label v-for="row in advice.reserves" :key="`reserve-${row.id}`" class="craft-advice-row">
              <input type="checkbox" :checked="adviceReserves.includes(row.id)" :aria-label="`应用${resourceName(row.id)}保留建议`" @change="selectAdviceReserve(row.id, $event.target.checked)" />
              <span>{{ resourceName(row.id) }}：当前 {{ fmtStock(row.current) }} → 建议 {{ fmtStock(row.amount) }}<small class="dim">供{{ row.recipes.join('、') }}使用</small></span>
            </label>
            <div class="box-sub">成品库存目标</div>
            <label v-for="row in advice.targets" :key="`target-${row.id}`" class="craft-advice-row">
              <input type="checkbox" :checked="adviceTargets.includes(row.id)" :aria-label="`应用${row.name}库存目标建议`" @change="selectAdviceTarget(row.id, $event.target.checked)" />
              <span>{{ row.name }}：当前 {{ row.current.isZero() ? '不限' : fmtStock(row.current) }} → 建议 {{ fmtStock(row.amount) }}</span>
            </label>
          </template>
          <p v-if="adviceNotice" role="status" class="warn">{{ adviceNotice }}</p>
          <button class="btn" :disabled="!advice.targets.length || !(adviceReserves.length || adviceTargets.length)" @click="applyAdvice">应用所选建议</button>
          <button class="btn" @click="refreshAdvice(); adviceNotice = ''">刷新建议</button>
        </section>
        <details class="craft-advanced">
          <summary>{{ modeOptions.length > 1 ? '工位批量与高级设置' : '高级设置' }} · 加工速度 ×{{ fmt(derived.craftSpeed) }}</summary>
          <div v-if="modeOptions.length > 1" class="processing-overview small" aria-label="工位批量">
            <span>冷却 {{ fmt(derived.processingCoolingCapacity) }} 点</span>
            <div v-for="station in stationRows" :key="station.id">
              <span>{{ station.name }}</span>
              <StableSelect :label="station.name + '批量'" :model-value="stationMode(station.id)"
                :options="modeOptions" @update:model-value="actions.setProcessingMode(station.id, $event)" />
            </div>
          </div>
          <div v-if="state.buildings.polarizeArray?.count" class="processing-overview small" aria-label="双极供料状态">
            <div><HoverTip label="双极分流"><template #tip><p>正负灵子同时分流，任一侧满仓时只补下游实际用量；断供则降载。</p></template></HoverTip> · 负荷 {{ fmtPercent(derived.buildingSupply.polarizeArray || 0) }}</div>
            <div v-for="id in ['yangParticle', 'yinParticle', 'qiEnergy']" :key="id"><span>{{ resourceName(id) }} {{ fmtStock(state.resources[id]) }} / {{ fmtStock(derived.max[id]) }}</span><span class="dim">产出 {{ perMinute(derived.rates[id]) }}/分 · 设施消耗 {{ expensePerMinute(derived.expense[id]) }}/分</span></div>
          </div>
          <div v-if="derived.autoCondenseLiquidUnlocked && !state.upgrades.qiLiquid" class="small dim">凝灵诀 · 需凝气化液</div>
        </details>
      </section>
      <div v-if="!compact" class="filters">
        <StableSelect class="craft-filter-select" label="筛选配方" :options="filterOptions"
          :model-value="filter" @update:model-value="state.ui.craftFilter = $event" />
        <button v-for="f in FILTERS" :key="f.id" class="filter" :class="{ on: filter === f.id }" :aria-pressed="filter === f.id" @click="state.ui.craftFilter = f.id">{{ f.name }}</button>
        <input v-model.trim="search" type="search" class="panel-search" placeholder="查配方或材料" aria-label="搜索配方或材料" @keydown.esc="search = ''">
      </div>
      <div v-if="!rows.length" class="empty">
        {{ compact ? '在全部配方中勾选「快捷」即可加入。' : '此筛选下没有可用配方。' }}
        <button v-if="!compact && (search || filter !== 'all')" class="text-action" @click="search = ''; state.ui.craftFilter = 'all'">查看全部</button>
      </div>

      <template v-for="(row, index) in rows" :key="row.meta.id">
      <div v-if="!compact && (index === 0 || craftGroup(rows[index - 1].meta) !== craftGroup(row.meta))" class="box-sub craft-group-title">
        {{ CRAFT_GROUPS.find(group => group.id === craftGroup(row.meta))?.name || '其他炼制' }}
      </div>
      <HoverTip
        tag="div"
        class="craft-row"
        :data-craft="row.meta.id"
        :width="330"
        @show="highlightCost(row.cost)"
        @hide="clearHighlight"
      >
        <div v-if="!compact" class="craft-line craft-heading">
          <span class="craft-name">{{ row.meta.name }}</span>
          <span class="have">{{ resourceName(row.meta.out) }} {{ fmtStock(row.have) }}<template v-if="!compact"> / {{ fmtStock(row.max) }}</template></span>
          <label v-if="!compact" class="craft-pin small"><input type="checkbox" :checked="state.settings.quickCrafts.includes(row.meta.id)" :aria-label="`${row.meta.name}快捷炼制`" @change="updateQuick(row.meta.id, $event)" />快捷</label>
        </div>
        <div v-if="!compact" class="craft-cost small">
          <template v-for="(amount, res, index) in row.cost" :key="res"><span v-if="index" class="dim"> + </span><span :class="{ bad: !enoughOf(state, res, amount) }">{{ resourceName(res) }} {{ fmtCost(amount) }}</span></template>
          <span class="dim"> → </span><span class="good">{{ resourceName(row.meta.out) }} {{ fmt(row.yield) }}</span>
          <span v-if="derived.craftBonusByResource[row.meta.out]" class="dim"> · 专业加成 +{{ fmtPercent(derived.craftBonusByResource[row.meta.out]) }}</span>
        </div>
        <details v-if="!compact && row.autoStatus.line" class="craft-detail small">
          <summary>批量与用料</summary>
          <div class="processing-line" :data-processing="row.meta.id">
            <span>{{ row.autoStatus.line.name }} · 每 {{ fmt(row.autoStatus.step) }} 秒，最多 {{ row.autoStatus.line.batch }} 份</span>
            <span v-if="row.autoStatus.line.reason" class="dim">{{ row.autoStatus.line.reason }}</span>
            <span v-for="(amount, res) in row.autoStatus.line.materials" :key="res" class="dim">
              {{ resourceName(res) }} {{ fmtCost(amount) }}／批
            </span>
            <span v-if="row.autoStatus.line.fuelCost.gt(0)" class="dim">
              动力 {{ fmtCost(row.autoStatus.line.fuelCost) }} {{ resourceName(row.autoStatus.line.fuel) }}／批
            </span>
          </div>
        </details>
        <div v-if="!compact" class="craft-status small">
          <span v-if="row.auto && !state.settings.autoCraftOn && !row.autoStatus.on" class="warn">总开关已暂停</span>
          <span v-else-if="row.autoStatus.on && row.autoStatus.ready" class="good">
            {{ row.autoStatus.orderRemaining && !row.autoStatus.orderPaused ? '订单加工中' : '自动中' }} · 下一批 {{ row.autoStatus.wait.toFixed(2) }}秒
          </span>
          <span v-else-if="row.autoStatus.on" class="small warn">{{ row.autoStatus.reason }}</span>
          <span v-if="row.autoStatus.on && row.autoStatus.reason.startsWith('保留')" class="dim">
            <template v-for="input in row.autoStatus.protectedInputs" :key="input.res">{{ resourceName(input.res) }}保留{{ fmtStock(input.reserve) }}，本次需{{ fmtStock(input.cost) }}，可用{{ fmtStock(input.available) }}，尚缺{{ fmtStock(input.deficit) }}；</template>
          </span>
          <span
            v-else-if="row.meta.id === 'condenseLiquid' && derived.autoCondenseLiquidUnlocked"
            class="small dim"
          >
            {{ condenseStatus }}
          </span>
          <span v-if="!row.affordable && !row.autoStatus.on && !(row.auto && !state.settings.autoCraftOn) && !(row.meta.id === 'condenseLiquid' && derived.autoCondenseLiquidUnlocked)" class="dim">{{ outputFull(row) ? '成品满仓' : '材料不足' }}</span>
          <span v-if="row.autoStatus.on && row.autoStatus.ready" class="dim">{{ fmt(row.autoStatus.outputPerMinute) }} {{ resourceName(row.meta.out) }}/分</span>
          <span v-if="row.autoStatus.on && row.autoStatus.ready && bottlenecks[row.meta.id]?.inputs.length" class="warn">供料不足，正在消耗库存</span>
          <span v-if="row.autoStatus.orderRemaining" :class="row.autoStatus.orderPaused ? 'warn' : 'dim'">订单剩余 {{ row.autoStatus.orderRemaining }} 份{{ row.autoStatus.orderPaused ? ' · 已暂停' : '' }}</span>
        </div>
        <div class="craft-line craft-controls">
          <span v-if="compact" class="craft-name">{{ resourceName(row.meta.out) }}</span>
          <span v-if="compact" class="have">{{ fmtStock(row.have) }}</span>
          <button
            class="btn primary"
            :disabled="!row.affordable"
            @click="actions.craft(row.meta.id)"
          >
            制作
          </button>
          <button
            v-for="b in row.batches.filter(batch => !compact || batch.frac !== 0.25)"
            :key="b.label"
            class="btn"
            :disabled="!b.count.gt(0)"
            @click="actions.craftBatch(row.meta.id, b.frac)"
          >
            {{ b.label }}
          </button>
          <label class="sw">
            <input
              type="checkbox"
              :checked="row.auto"
              :disabled="!derived.autoCraftUnlocked"
              @change="actions.toggleAutoCraft(row.meta.id)"
            />
            自动
          </label>
          <HoverTip v-if="!compact && derived.autoCraftUnlocked" title="优先生产" description="优先处理此配方，仍需勾选自动并备齐材料。">
            <button class="btn" :class="{ on: prioritySelected(row) }" :aria-pressed="prioritySelected(row)" :aria-label="`${row.meta.name}优先生产`" @click="prioritize(row)">{{ prioritySelected(row) ? '已优先' : '优先生产' }}</button>
          </HoverTip>
          <template v-if="!compact && row.autoStatus.orderRemaining">
            <button class="btn" :aria-label="`${row.meta.name}${row.autoStatus.orderPaused ? '恢复' : '暂停'}订单`" @click="actions.manageCraftOrder(row.meta.id, row.autoStatus.orderPaused ? 'resume' : 'pause')">{{ row.autoStatus.orderPaused ? '恢复订单' : '暂停订单' }}</button>
            <button class="btn" :aria-label="`${row.meta.name}取消订单`" @click="actions.manageCraftOrder(row.meta.id, 'cancel')">取消订单</button>
          </template>
          <label v-if="!compact && derived.craftTargetsUnlocked" class="small">目标
            <input class="qty" type="number" min="0" step="any" :value="targetDrafts[row.meta.id] ?? targetText(row.meta.id)"
              :aria-label="`${row.meta.name}库存目标`"
              @input="targetDrafts[row.meta.id] = $event.target.value"
              @change="updateTarget(row.meta.id, $event)" />
          </label>
        </div>

        <template #heading>
          {{ row.meta.name }}
                        <span class="tip-right">{{ resourceName(row.meta.out) }} ×{{ row.meta.amount }}</span>
        </template>
      <template #tip>
          <div class="tip-desc">{{ row.meta.desc }}</div>

          <CostRows :cost="row.cost" />

          <div class="tip-section">产出</div>
          <div class="tip-row">
            <span class="k">现有</span>
            <span class="v">{{ resourceName(row.meta.out) }} {{ fmtStock(row.have) }}</span>
          </div>
          <div class="tip-row">
            <span class="k">每次得到</span>
            <span class="v good">{{ fmt(row.yield) }}</span>
          </div>
          <div class="tip-row">
            <span class="k">这批能做</span>
            <span class="v">
              <template v-for="(b, i) in row.batches.filter(batch => !compact || batch.frac !== 0.25)" :key="b.label">
                <template v-if="i"> · </template>{{ b.label }} {{ fmtStock(b.count) }} 份
              </template>
            </span>
          </div>
          <div v-if="derived.craftBonusByResource[row.meta.out]" class="tip-row">
            <span class="k">专业制作加成</span>
            <span class="v good">+{{ fmtPercent(derived.craftBonusByResource[row.meta.out]) }}</span>
          </div>
          <div class="tip-section">自动制作</div>
          <div class="craft-auto-tip">
            <div v-if="compact" class="tip-row">
              <span class="k">状态</span>
              <span class="v" :class="row.autoStatus.on && !row.autoStatus.ready ? 'warn' : 'dim'">
                <template v-if="row.autoStatus.on">{{ row.autoStatus.ready ? '自动中 · 下一批 ' + row.autoStatus.wait.toFixed(2) + '秒' : row.autoStatus.reason }}</template>
                <template v-else-if="row.meta.id === 'condenseLiquid' && derived.autoCondenseLiquidUnlocked">{{ condenseStatus }}</template>
                <template v-else>{{ outputFull(row) ? '成品满仓' : row.affordable ? '可制作' : '材料不足' }}</template>
                <template v-if="row.autoStatus.orderRemaining"> · 订单剩余 {{ row.autoStatus.orderRemaining }} 份{{ row.autoStatus.orderPaused ? ' · 已暂停' : '' }}</template>
              </span>
            </div>
            <div v-if="row.meta.id === 'condenseLiquid' && derived.autoCondenseLiquidUnlocked" class="tip-row">
              <span class="k">凝灵诀</span>
              <span class="v">每 {{ CALENDAR.DAYS_PER_TERM * CALENDAR.DAY_SECONDS }} 秒检查满仓</span>
            </div>
            <div v-if="row.meta.id === 'condenseLiquid' && derived.autoCondenseLiquidUnlocked" class="craft-auto-note">最多转化 {{ fmtPercent(CONFIG.AUTO_CONDENSE_RATIO) }} 灵气；受总开关、库存目标、仓储与道果保留量约束，无需勾选常驻自动。</div>
            <div v-if="derived.craftTargetsUnlocked" class="tip-row">
              <span class="k">库存目标</span><span class="v">{{ targetLabel(row.meta.id) }}</span>
            </div>
            <template v-if="row.autoStatus.reason.startsWith('保留')">
              <div v-for="input in row.autoStatus.protectedInputs" :key="input.res" class="craft-auto-note">{{ resourceName(input.res) }}现有{{ fmtStock(input.have) }}，保留{{ fmtStock(input.reserve) }}，本次需{{ fmtStock(input.cost) }}，可用{{ fmtStock(input.available) }}，尚缺{{ fmtStock(input.deficit) }}。</div>
            </template>
            <div v-if="derived.craftTargetsUnlocked" class="craft-auto-note">达到目标后暂停，用掉后补回；0 表示不限。手动制作不受限制，一份制作的加成可能超过目标。</div>
            <div class="tip-row">
              <span class="k">节奏</span>
              <span class="v">每 {{ fmt(row.autoStatus.step) }} 秒，最多 {{ row.autoStatus.line?.batch ?? 1 }} 份</span>
            </div>
            <div class="tip-row">
              <span class="k">还能做</span>
              <span class="v">{{ row.autoStatus.canMake }} 份（受材料与仓储限制）</span>
            </div>
            <div v-if="row.autoStatus.on" class="tip-row">
              <span class="k">本轮已做</span>
              <span class="v good">{{ row.autoStatus.made }} 份</span>
            </div>
          </div>
          <div class="tip-flavor">
            {{
              derived.autoCraftUnlocked
                ? '勾上「自动」后一份一份常驻做下去，材料、仓储或保留量不允许时先歇着；挂着游戏时也照做（总开关在炼制页或设置页）。'
                : '参悟《心有灵犀》或取得首颗道果后才能勾选自动制作。'
            }}
          </div>
        </template>
      </HoverTip>
      </template>

      <details class="fold" v-if="!compact && !search && locked.length">
        <summary>尚未解锁的配方（{{ locked.length }} 个）</summary>
        <table class="grid">
          <tbody>
            <tr v-for="row in locked" :key="row.meta.id">
              <td class="nowrap dim"><HoverTip :label="row.meta.name" :description="row.meta.desc" /></td>
              <td class="small dim">{{ row.needs }}</td>
            </tr>
          </tbody>
        </table>
      </details>
    </div>
  </div>
</template>

<style scoped>
.craft-automation { padding-bottom: 10px; border-bottom: 1px solid var(--line-soft); }
.craft-filter-select { display: none; }
.craft-status:empty { display: none; }
@container content (max-width: 720px) {
  .craft-full .filters .filter { display: none; }
  .craft-filter-select { display: block; min-height: 34px; }
  .craft-full .panel-search { flex: 1; width: auto; }
}
.craft-advanced > summary, .craft-detail > summary { cursor: pointer; color: var(--dim); }
.craft-controls .btn.on { color: var(--link); border-color: var(--link); }
.craft-group-title { margin-top: 4px; padding: 6px 0; border-bottom: 1px solid var(--line); font-weight: 600; }
.craft-auto-tip {
  display: grid;
  gap: 4px;
}
.craft-auto-tip .tip-row {
  display: grid;
  grid-template-columns: 5em minmax(0, 1fr);
  align-items: baseline;
  gap: 12px;
}
.craft-auto-tip .k {
  white-space: nowrap;
}
.craft-auto-tip .v {
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.craft-auto-note {
  margin-bottom: 4px;
  color: var(--dim);
  font-size: 12px;
  line-height: 1.6;
  text-align: left;
}
.craft-advice {
  padding: 10px;
  border: 1px solid var(--line-2);
  border-radius: 6px;
  margin: 8px 0;
  overflow-wrap: anywhere;
}
.craft-advice-row {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 8px 0;
}
.craft-advice-row span { min-width: 0; }
.craft-advice-row small { display: block; }
.craft-advice .btn { margin: 4px 6px 0 0; }
</style>
