<script setup>
import { computed, ref } from 'vue'
import { state, derived, actions } from '@/game/store'
import { worldItemQuote } from '@/game/engine'
import { WORLD_RECIPES } from '@/data/worldFacilities'
import { resourceName, RESOURCE_MAP } from '@/data/resources'
import { fmtAmount } from '@/game/format'

const props = defineProps({ facility: String, member: Object })
const talent = ref('')
const rows = computed(() => Object.entries(WORLD_RECIPES)
  .filter(([id, recipe]) => props.member ? state.resources[id]?.gte(1) : recipe.facility === props.facility)
  .map(([id, recipe]) => {
    const key = id === 'wisdomFruit' && props.member ? talent.value : null
    return { id, recipe, key, ...worldItemQuote(state, derived, id, props.member?.id ?? null, key) }
  }))
function submit(row) {
  const who = props.member
  const title = who ? who.name + ' #' + who.id + ' 使用' : '合炼'
  if (!window.confirm(title + resourceName(row.id) + ' ×1？\n' + row.detail)) return
  if (who) actions.samsara('useWorldItem', row.id, who.id, row.key, row.quote)
  else actions.samsara('makeWorldItem', row.id, row.quote)
}
</script>
<template>
  <div v-if="rows.length" class="items small">
    <strong v-if="member">小界珍品 · 手动使用</strong>
    <div v-for="r in rows" :key="r.id" class="item">
      <b>{{ resourceName(r.id) }} ×{{ fmtAmount(state.resources[r.id]) }}</b>
      <span>{{ r.detail || r.recipe.desc }}</span>
      <select v-if="member && r.id === 'wisdomFruit'" v-model="talent" aria-label="提升天赋">
        <option value="">选择天赋</option>
        <option v-for="t in member.talentRows" :key="t.id" :disabled="t.level >= 3" :value="t.id">{{ t.name }} Lv.{{ t.level }}</option>
      </select>
      <template v-if="!member">
        <div v-for="b in r.budget" :key="b.key" class="dim" :title="RESOURCE_MAP[b.key].desc">
          {{ resourceName(b.key) }} 需 {{ b.amount }} · 实存 {{ fmtAmount(b.stock) }} · 保留 {{ fmtAmount(b.keep) }}
          · 可用 {{ fmtAmount(b.stock.gt(b.keep) ? b.stock.minus(b.keep) : 0) }}
          <span v-if="b.stock.gte(b.amount)"> · 余 {{ fmtAmount(b.stock.minus(b.amount)) }}</span>
        </div>
      </template>
      <button class="btn" :disabled="!!r.reason" @click="submit(r)">{{ member ? '使用' : '合炼' }}一份</button>
      <span class="dim">{{ r.reason }}</span>
    </div>
    <button v-if="!member" class="btn" @click="actions.openWorldRoster()">去弟子名册 · 选人使用</button>
  </div>
</template>
<style scoped>
.items { padding: .5rem 0; line-height: 1.8; }
.item { border-left: 2px solid var(--line-soft); padding-left: .65rem; margin: .5rem 0; }
.item > * { margin-right: .5rem; }
</style>
