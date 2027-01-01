<script setup>
import { computed, ref } from 'vue'
import { state, derived, actions } from '@/game/store'
import { discipleCultivationPreview, discipleCultivationAutoPreview, daoLevel } from '@/game/engine'
import { CULTIVATION_ITEMS, cultivationRequired } from '@/data/disciples'
import { RESOURCE_MAP } from '@/data/resources'
import { fmt } from '@/game/format'
import StableSelect from './StableSelect.vue'

const props = defineProps({ ids: { type: Array, required: true }, batch: Boolean, focused: Boolean })
const title = computed(() => props.focused ? '重点弟子服丹' : props.batch ? '所选弟子服丹' : '服丹补修为')
const resource = ref('pill')
const amount = ref(1)
const itemOptions = computed(() => [
  ...(daoLevel(state, 'gradualPills') > 0 ? [{ value: 'auto', label: '自动选丹' }] : []),
  ...CULTIVATION_ITEMS.map(item => ({ value: item.id, label: RESOURCE_MAP[item.id].name })),
])
const autoMode = computed(() => resource.value === 'auto')
const resourceName = computed(() => autoMode.value ? '自动选丹' : RESOURCE_MAP[resource.value].name)
const amountOptions = computed(() => [
  { value: 1, label: props.batch ? '每人 1 份' : '服用 1 份' },
  { value: 10, label: props.batch ? '每人 10 份' : '服用 10 份' },
  { value: 'fill', label: props.batch ? '逐人补满本境' : '补满本境' },
])
const preview = computed(() => autoMode.value
  ? discipleCultivationAutoPreview(state, derived, props.ids)
  : discipleCultivationPreview(state, derived, props.ids, resource.value, amount.value))
const recipients = computed(() => {
  const names = new Map(state.disciples.members.map(member => [member.id, member.name]))
  return preview.value.allocations.map(({ id, quantity, items }) => ({ id, name: names.get(id), quantity, items }))
})
const after = computed(() => {
  if (autoMode.value || props.batch || props.ids.length !== 1) return null
  const member = state.disciples.members.find(member => member.id === props.ids[0])
  if (!member) return null
  const required = cultivationRequired(member.realm)
  return { before: member.cultivation, after: Math.min(required, member.cultivation + preview.value.gain), required }
})
</script>

<template>
  <div class="cultivation-items" role="group" :aria-label="title">
    <strong class="small">{{ title }}</strong>
    <div class="item-controls">
      <StableSelect v-model="resource" :label="batch ? '批量修炼物品' : '修炼物品'" :options="itemOptions" />
      <StableSelect v-if="!autoMode" v-model="amount" :label="batch ? '每名所选弟子服用数量' : '服用数量'" :options="amountOptions" />
    </div>
    <p v-if="autoMode" class="small dim">按各项预留后的库存自动选丹，逐人补修本境<template v-if="daoLevel(state, 'pillRetention') > 0"> · 末份溢出留存 {{ Math.round(preview.retentionRatio * 100) }}%</template>。</p>
    <p v-else class="small dim">库存 {{ fmt(state.resources[resource]) }}<template v-if="preview.value"> · 每份 +{{ fmt(preview.value) }} 修为</template><template v-if="preview.reserve.gt(0)"> · 宗门预留 {{ fmt(preview.reserve) }}</template></p>
    <p v-if="preview.applied" class="small">
      消耗 {{ resourceName }} {{ preview.quantity }} 份，{{ preview.applied }} 人合计 +{{ fmt(preview.gain) }} 修为<template v-if="preview.retained > 0">，留存药力 {{ fmt(preview.retained) }}</template>。
      <span v-if="after">{{ fmt(after.before) }} → {{ fmt(after.after) }} / {{ fmt(after.required) }}</span>
    </p>
    <p v-else class="small dim">{{ preview.reason }}</p>
    <p v-if="preview.carryBlocked" class="small bad">{{ preview.reason }}</p>
    <details v-if="(focused || autoMode) && preview.applied" class="small">
      <summary>查看服用人选和用量</summary>
      <ul><li v-for="recipient in recipients" :key="recipient.id">{{ recipient.name }} · {{ recipient.quantity }} 份<template v-if="recipient.items?.length">（{{ recipient.items.map(entry => `${RESOURCE_MAP[entry.itemId].name}×${entry.quantity}`).join('、') }}）</template></li></ul>
    </details>
    <p v-if="preview.limited && preview.applied" class="small dim">可用物品不足，按重点名单优先分配，余下人选等待。</p>
    <button class="btn" :disabled="!preview.applied" @click="autoMode ? actions.feedDisciplesAuto(ids) : actions.feedDisciples(ids, resource, amount)">确认服用{{ preview.applied ? ` · ${preview.quantity} 份` : '' }}</button>
    <p class="small dim">修满即停，仅最后一份溢出的部分可留存药力；失败不叠加，突破成功后转入下一境一次。突破另行结算。</p>
  </div>
</template>

<style scoped>
.cultivation-items { display: grid; gap: 8px; min-width: 0; }
.cultivation-items p { margin: 0; overflow-wrap: anywhere; }
.item-controls { display: flex; flex-wrap: wrap; gap: 6px; }
.item-controls select { min-width: 0; max-width: 100%; flex: 1 1 120px; margin: 0; }
.cultivation-items > .btn { justify-self: start; margin: 0; }
</style>
