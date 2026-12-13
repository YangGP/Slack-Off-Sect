<script setup>
import { computed, ref } from 'vue'
import { state, derived, view, ui, actions } from '@/game/store'
import { fmtRate, fmtCost, fmtResource, fmtStock } from '@/game/format'
import { MONEY_INFINITY, ZERO } from '@/game/decimal'
import { RESOURCE_MAP, RESOURCE_GROUPS } from '@/data/resources'
import { HUNT_SIDEBAR_DEFAULTS, HUNT_SIDEBAR_RESOURCES } from '@/modules/hunting/data'
import { resourceFlow } from '@/game/engine'
import HoverTip from './HoverTip.vue'
import SourceBreakdown from './SourceBreakdown.vue'

const resources = computed(() => {
  const visible = new Set(view.visibleResources.value.map(resource => resource.id))
  for (const id of HUNT_SIDEBAR_RESOURCES) {
    const preference = state.ui.huntResourceVisibility[id]
    if (preference === true || isNeeded(id)) visible.add(id)
    else if (preference === false || !HUNT_SIDEBAR_DEFAULTS.has(id)) visible.delete(id)
  }
  return [...visible].map(id => RESOURCE_MAP[id])
})
const mode = ref('all')
const modes = [
  { id: 'all', label: '全部' },
  { id: 'drain', label: '净耗' },
  { id: 'full', label: '满仓' },
]
function matches(id) {
  if (mode.value === 'drain') return netNegative(id)
  if (mode.value === 'full') return hasMax(id) && maxOf(id).gt(0) && amountOf(id).gte(maxOf(id))
  return true
}

const groups = computed(() => {
  const visible = new Set(resources.value.filter(r => matches(r.id) || isNeeded(r.id)).map(r => r.id))
  return RESOURCE_GROUPS.map(group => {
    const rows = group.resources.filter(id => visible.has(id)).map(id => RESOURCE_MAP[id])
    const collapsed = !!state.ui.collapsedResourceGroups?.[group.id]
    const temporary = collapsed && rows.some(resource => isNeeded(resource.id))
    return { ...group, rows, temporary, expanded: !collapsed || temporary || mode.value !== 'all' }
  }).filter(group => group.rows.length)
})

/** 悬停购买项时，左栏把相关资源行染出来；不够的再重一档 */
function isNeeded(id) {
  return ui.highlight.need.includes(id)
}

function isLacking(id) {
  return ui.highlight.lack.includes(id)
}

/** 存量与仓容都是金额：缺省分别是 0 与「无上限」哨兵，不能退回 Number */
function amountOf(id) {
  return state.resources[id] ?? ZERO
}

function maxOf(id) {
  return derived.max[id] ?? MONEY_INFINITY
}

/** 第三列是净额（进项 − 出项），带正负号 */
const resourceFlows = computed(() => Object.fromEntries(resources.value.map(resource =>
  [resource.id, resourceFlow(derived, resource.id)])))

function netOf(id) {
  return resourceFlows.value[id].net
}

function netNegative(id) {
  return netOf(id).lt(0)
}

function netZero(id) {
  return netOf(id).isZero()
}

/** 零净额留空（左栏不写 0/秒），非零才带正负号 */
function netText(id) {
  const net = netOf(id)
  if (net.isZero()) return ''
  return fmtRate(net)
}

function amountText(id) {
  return fmtResource(id, amountOf(id))
}

function maxLabel(id) {
  const max = maxOf(id)
  return max.isFinite() ? '/' + fmtCost(max) : ''
}

function hasMax(id) {
  return maxOf(id).isFinite()
}
</script>

<template>
  <div class="box resource-box">
    <div class="box-head">
      资源
      <div class="resource-filters" role="group" aria-label="筛选资源">
        <button v-for="m in modes" :key="m.id" class="filter" :aria-pressed="mode === m.id"
          :class="{ on: mode === m.id }" @click="mode = m.id">{{ m.label }}</button>
      </div>
    </div>
    <div class="resource-scroll">
      <div v-if="!groups.length" class="empty">暂无{{ mode === 'drain' ? '净消耗' : '满仓' }}资源。</div>
      <table class="res-table" aria-label="资源库存、上限与每秒净额">
        <template v-for="group in groups" :key="group.id">
          <tbody class="res-group-heading" :data-resource-group="group.id">
            <tr>
              <th colspan="4" scope="colgroup">
                <span v-if="mode !== 'all'" class="res-group-label">{{ group.name }}</span>
                <button v-else class="res-group-toggle" :aria-expanded="group.expanded" :aria-controls="`res-group-${group.id}`"
                  :aria-label="`${group.name}分组`" @click="actions.toggleResourceGroup(group.id)">
                  <span class="res-group-arrow" aria-hidden="true">{{ group.expanded ? '▾' : '▸' }}</span>
                  <span>{{ group.name }}</span>
                  <span class="res-group-count">{{ group.rows.length }}项</span>
                  <span v-if="group.temporary" class="res-group-preview">查看用料</span>
                </button>
              </th>
            </tr>
          </tbody>
          <tbody :id="`res-group-${group.id}`" class="res-group-rows">
            <template v-if="group.expanded">
              <HoverTip
                v-for="r in group.rows"
                :key="r.id"
                tag="tr"
                tabindex="0"
                :width="350"
                :description="r.desc"
                :class="{ 'res-hl': isNeeded(r.id), 'res-lack': isLacking(r.id) }"
              >
                <td class="res-name">{{ r.name }}</td>
                <td class="num res-amount">{{ amountText(r.id) }}</td>
                <td class="num res-max">{{ maxLabel(r.id) }}</td>
                <td class="num res-rate" :class="{ neg: netNegative(r.id), zero: netZero(r.id) }">
                  {{ netText(r.id) }}
                </td>
                <template #heading>
                  {{ r.name }}<span class="tip-right">{{ fmtStock(amountOf(r.id)) }}<template v-if="hasMax(r.id)"> / {{ fmtCost(maxOf(r.id)) }}</template></span>
                </template>
                <template #tip>
                  <SourceBreakdown :res-id="r.id" />
                </template>
              </HoverTip>
            </template>
          </tbody>
        </template>
      </table>
    </div>
  </div>
</template>
