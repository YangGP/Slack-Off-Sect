<script setup>
import { computed, ref, watch } from 'vue'
import { state, actions } from '@/game/store'
import { marrowWashPreview } from '@/game/engine'
import { MARROW_PATH } from '@/data/discipleProgression'
import { SPIRITUAL_ROOT_MAP } from '@/data/disciples'
import { RESOURCE_MAP } from '@/data/resources'
import { fmtAmount } from '@/game/format'
import { moneyNonNegative } from '@/game/decimal'
import StableSelect from './StableSelect.vue'

const props = defineProps({ ids: { type: Array, required: true }, batch: Boolean })
const target = ref('heaven')
const keep = ref('0')
const targetOptions = MARROW_PATH.map((id, index) => ({ value: id, label: SPIRITUAL_ROOT_MAP[id]?.name || id }))
const ownLabel = id => SPIRITUAL_ROOT_MAP[id]?.name || id
const keepAmount = computed(() => moneyNonNegative(keep.value))
const preview = computed(() => marrowWashPreview(state, props.ids, target.value, keepAmount.value))
const canPay = computed(() => preview.value.entries.length > 0)
const washNotice = ref('')
watch([target, keep, () => props.ids], () => { washNotice.value = '' })
function confirmWash(shownQuote) {
  const result = actions.washMarrow(props.ids, target.value, keepAmount.value, shownQuote)
  washNotice.value = result === 'changed'
    ? '洗髓计划已变化，请按最新预览重新确认。'
    : result === 'invalid' ? '当前条件或材料已变化，请按最新预览确认。' : ''
}
</script>

<template>
  <div class="marrow-wash">
    <strong class="small">洗髓易筋</strong>
    <div class="marrow-controls">
      <StableSelect v-model="target" label="目标灵根" :options="targetOptions" />
      <label class="small marrow-keep">保留量<input :value="keep" @input="keep = $event.target.value" type="number" min="0" step="any" :aria-label="`洗髓${RESOURCE_MAP.clearMarrow.name}保留量`" /></label>
    </div>
    <p class="small dim">
      当前{{ RESOURCE_MAP.clearMarrow.name }}库存 {{ fmtAmount(state.resources.clearMarrow) }} · 保留 {{ fmtAmount(preview.keep) }} · 本次可用额度 {{ fmtAmount(preview.available) }} · 折扣 {{ Math.round(preview.discount * 5) }}%<template v-if="preview.discount > 0">（小数照付）</template>
    </p>
    <template v-if="preview.unlocked">
      <ul v-if="preview.entries.length" class="marrow-list small">
        <li v-for="entry in preview.entries" :key="entry.id">
          {{ entry.name }} · {{ ownLabel(entry.from) }} → {{ ownLabel(entry.to) }}
          <span class="dim">（{{ entry.complete ? '已达目标' : '预算不足，停在此档' }} · {{ fmtAmount(entry.cost) }}）</span>
        </li>
      </ul>
      <p v-else class="small dim">{{ preview.reason }}</p>
      <p v-if="preview.entries.length" class="small">
        共 {{ preview.entries.length }} 人，可完成至最高{{ ownLabel(preview.entries.reduce((best, entry) => MARROW_PATH.indexOf(entry.to) > MARROW_PATH.indexOf(best) ? entry.to : best, 'five')) }}，
        消耗{{ RESOURCE_MAP.clearMarrow.name }} {{ fmtAmount(preview.total) }}，剩余库存 {{ fmtAmount(preview.remaining) }}；可用额度尚余 {{ fmtAmount(preview.unspent) }}。<template v-if="preview.skipped">另有 {{ preview.skipped }} 人已达标或无法提升。</template>
      </p>
      <p class="small dim">每步必成；跨越多档时按五→四→三→双→异→天逐档付费，不跳档、不降级、不借料。原灵根快照不变。</p>
      <button class="btn" :disabled="!canPay" :data-quote="preview.quote" @click="confirmWash($event.currentTarget.dataset.quote)">确认洗髓{{ preview.entries.length ? ` · ${fmtAmount(preview.total)}` : '' }}</button>
      <p v-if="washNotice" class="small bad" role="alert">{{ washNotice }}</p>
    </template>
    <p v-else class="small dim">{{ preview.reason }}</p>
  </div>
</template>

<style scoped>
.marrow-wash { display: grid; gap: 8px; min-width: 0; }
.marrow-controls { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.marrow-controls select { min-width: 0; max-width: 100%; }
.marrow-keep { display: inline-flex; align-items: center; gap: 6px; }
.marrow-keep input { width: 88px; min-width: 0; }
.marrow-wash p { margin: 0; overflow-wrap: anywhere; }
.marrow-list { margin: 0; padding-left: 18px; }
.marrow-wash > .btn { justify-self: start; margin: 0; }
</style>
