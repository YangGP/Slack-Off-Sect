<script setup>
/**
 * 宗门页：筛选行 + 建筑按钮网格。
 *
 * 吸取天地灵气是开局的手动来源，原料由弟子采集。
 */
import { computed, ref } from 'vue'
import { state, derived, view, actions } from '@/game/store'
import { BUILDINGS, BUILDING_GROUPS, BUILDING_DISPLAY_ORDER, BUILDING_MAP } from '@/data/buildings'
import {
  isBuildingUnlocked,
  canAfford,
  buildingCost,
  buildingMeta,
  countOf,
  clickGain,
  craftYield,
  maxCraftable,
} from '@/game/engine'
import { CRAFT_MAP } from '@/data/crafts'
import { fmt } from '@/game/format'
import { MONEY_INFINITY, ZERO } from '@/game/decimal'
import StableSelect from './StableSelect.vue'
import BuildingButton from './BuildingButton.vue'
import HoverTip from './HoverTip.vue'

/**
 * 催生灵木的入口数据：与炼制页取的是同一配方、同一套判据。
 * 它既在炼制页里（可自动、可批量），也在建筑列表这里（开局顺手点）。
 */
const grow = computed(() => {
  const meta = CRAFT_MAP.growWood
  const canMake = maxCraftable(state, derived, 'growWood')
  return {
    meta,
    canMake,
    affordable: canMake >= 1,
    yield: craftYield(derived, meta),
    have: state.resources.wood ?? ZERO,
    max: derived.max.wood ?? MONEY_INFINITY,
  }
})

const FILTERS = [
  { id: 'all', name: '全部' },
  { id: 'affordable', name: '可建造' },
  { id: 'owned', name: '已建成' },
  { id: 'toggle', name: '可切换' },
]

const search = ref('')
const groups = view.buildingsByGroup
const filter = computed(() => state.ui.sectFilter || 'all')
const buildingOrder = new Map(BUILDING_DISPLAY_ORDER.map((id, index) => [id, index]))

/** 核心按钮只在「全部 / 可建造」里出现 */
const showCore = computed(() => !search.value && (filter.value === 'all' || filter.value === 'affordable'))

const gain = computed(() => clickGain(state, derived))
/** 聚灵阵对点击的加成说明：每座按其每秒基础产出叠加，数值与建筑数据同源 */
const fieldClickHint = computed(() => {
  const perField = BUILDING_MAP.spiritField.effects.prod.qi
  return `每座聚灵阵 +${fmt(perField)}（其每秒基础产出），多座线性叠加`
})
/** 已解锁的建筑（未解锁的还没露面） */
const unlocked = computed(() => BUILDINGS.filter((b) => isBuildingUnlocked(state, b.id)))

const list = computed(() => {
  const f = filter.value
  let items = unlocked.value
  if (search.value) items = items.filter(b => buildingMeta(state, b.id).name.includes(search.value))
  if (f === 'affordable') {
    items = items.filter((b) => canAfford(state, buildingCost(state, b.id, 1)))
  } else if (f === 'toggle') {
    items = items.filter(b => {
      const meta = buildingMeta(state, b.id)
      return countOf(state, b.id) > 0 && (meta.upkeep || meta.upkeepQi != null || meta.upkeepEnergy != null)
    })
  } else if (f === 'owned') {
    items = items.filter((b) => countOf(state, b.id) > 0)
  } else if (f !== 'all') {
    items = items.filter((b) => b.group === f)
  }
  // 新建筑未指定展示顺序时放在末尾；价格、库存和数量不影响位置。
  return [...items].sort((a, b) => (buildingOrder.get(a.id) ?? Infinity) - (buildingOrder.get(b.id) ?? Infinity))
})

const categories = computed(() => [
  { value: 'all', label: '全部类别' },
  ...BUILDING_GROUPS.filter(g => groups.value[g.id]?.length).map(g => ({ value: g.id, label: g.name })),
])
const compactOptions = computed(() => [
  ...FILTERS.map(t => ({ value: t.id, label: t.name })),
  ...categories.value.slice(1),
])
function resetFilters() {
  search.value = ''
  state.ui.sectFilter = 'all'
}
</script>

<template>
  <div class="mobile-stock small">
    <span>灵气 <b>{{ fmt(state.resources.qi) }}</b></span>
    <span>灵木 <b>{{ fmt(grow.have) }}</b></span>
  </div>
  <div class="filters building-filters" aria-label="建筑筛选">
    <StableSelect class="compact-filter" label="筛选建筑" :options="compactOptions" :model-value="filter"
      @update:model-value="state.ui.sectFilter = $event" />
    <button v-for="t in FILTERS" :key="t.id" class="filter" :class="{ on: filter === t.id }"
      :aria-pressed="filter === t.id" @click="state.ui.sectFilter = t.id">{{ t.name }}</button>
    <StableSelect v-if="categories.length > 1" label="按建筑类别筛选" :options="categories"
      :model-value="FILTERS.some(f => f.id === filter) ? 'all' : filter" @update:model-value="state.ui.sectFilter = $event" />
    <input v-if="unlocked.length > 5 || search" v-model.trim="search" type="search" class="panel-search"
      aria-label="搜索建筑" placeholder="搜索建筑" @keydown.esc="search = ''">
  </div>

  <div class="build-grid">
    <!-- 核心按钮 1：吸取天地灵气，放在建筑列表最前面 -->
    <div v-if="showCore" class="build-item">
      <HoverTip :width="300">
        <button class="build-btn gather" @click="actions.drawQi()">
          吸取天地灵气 <span class="build-note">每次 +{{ fmt(gain) }} 灵气</span>
        </button>
        <template #heading>吸取天地灵气</template>
        <template #tip>
          <div class="tip-desc">
            伸手一引，天地间游散的灵气自会入体。开局什么都没有时，这是唯一的进项。
          </div>
          <div class="tip-section">收益</div>
          <div class="tip-row">
            <span class="k">每次点击</span>
            <span class="v good">灵气 +{{ fmt(gain) }}</span>
          </div>
          <div class="tip-row">
            <span class="k">聚灵阵加持</span>
            <span class="v">{{ fieldClickHint }}</span>
          </div>
          <div class="tip-row">
            <span class="k">已吸取</span>
            <span class="v">{{ state.stats.clicks || 0 }} 次</span>
          </div>
          <div class="tip-flavor">点击手不停，灵气自然来。</div>
        </template>
      </HoverTip>
    </div>

    <!-- 核心按钮 2：催生灵木（与炼制页同一配方，这里给一个开局顺手的入口） -->
    <div v-if="showCore" class="build-item">
      <HoverTip :width="300">
        <button
          class="build-btn"
          :class="{ poor: !grow.affordable }"
          :disabled="!grow.affordable"
          @click="actions.craft('growWood')"
        >
          催生灵木
          <span class="build-note">{{ grow.have.gte(grow.max) ? '灵木已满仓' : fmt(grow.meta.cost.qi) + ' 灵气 → ' + fmt(grow.yield) + ' 灵木' }}</span>
        </button>
        <template #heading>催生灵木</template>
        <template #tip>
          <div class="tip-desc">{{ grow.meta.desc }}</div>
          <div class="tip-section">价格与收益</div>
          <div class="tip-row">
            <span class="k">每份</span>
            <span class="v">灵气 {{ fmt(grow.meta.cost.qi) }} → 灵木 {{ fmt(grow.yield) }}</span>
          </div>
          <div class="tip-row">
            <span class="k">本次可做</span>
            <span class="v" :class="{ bad: !grow.affordable }">{{ grow.canMake }} 份</span>
          </div>
          <div class="tip-row">
            <span class="k">灵木现有</span>
            <span class="v">{{ fmt(grow.have) }} / {{ fmt(grow.max) }}</span>
          </div>
          <div class="tip-flavor">点一下立刻出一份；满仓自然停下。炼制页里也能连续或自动催生。</div>
        </template>
      </HoverTip>
    </div>

    <BuildingButton v-for="meta in list" :key="meta.id" :meta="meta" />
  </div>

  <p v-if="showCore && !state.buildings.spiritField?.count && !state.buildings.hut?.count" class="small dim">
    先吸取灵气，建聚灵阵自动产气。再催生灵木，建茅屋接纳弟子。
  </p>
  <div v-if="!list.length && !showCore" class="empty">
    没有符合条件的建筑。<button class="text-action" @click="resetFilters">查看全部</button>
  </div>
</template>
