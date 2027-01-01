<script setup>
import { computed } from 'vue'
import { state, view, actions, ui } from '@/game/store'
import StableSelect from './StableSelect.vue'
import { ACHIEVEMENTS } from '@/data/achievements'
import { canAfford, faithUnlocked, idleDisciples, isCostRevealed, karmaShopUnlocked, researchCost } from '@/game/engine'
import { UPGRADE_MAP } from '@/data/upgrades'
import { isModuleEnabled, insertAfter } from '@/data/modules'
import { MODULE_UI } from '@/modules/uiRegistry'
import { memorialUnlocked, isHuntPageAvailable, isDiplomacyUnlocked } from '@/game/engine'

const pane = defineModel('pane', { default: 'main' })
const current = computed(() => ui.debug && ui.debugPage ? 'debug' : state.ui.tab)
const CORE_TABS = [
  { id: 'sect', name: '宗门' },
  { id: 'realm', name: '境界' },
  { id: 'jobs', name: '岗位' },
  { id: 'disciples', name: '弟子' },
  { id: 'cultivation', name: '修真' },
  { id: 'skills', name: '技艺' },
  { id: 'treasures', name: '藏宝阁' },
  { id: 'craft', name: '炼制' },
  { id: 'faith', name: '香火' },
  { id: 'karma', name: '仙途商店' },
  { id: 'worlds', name: '万千世界' },
  { id: 'memorial', name: '门人名录' },
  { id: 'achievements', name: '成就' },
  { id: 'settings', name: '设置' },
]

function readyCount(ids) {
  return ids.filter(id => {
    const cost = researchCost(state, UPGRADE_MAP[id])
    return isCostRevealed(state, cost) && canAfford(state, cost)
  }).length
}

const badges = computed(() => ({
  jobs: idleDisciples(state),
  cultivation: readyCount(view.researchableCultivation.value),
  skills: readyCount(view.researchableSkills.value),
  treasures: readyCount(view.researchableTreasures.value),
  achievements: `${Object.keys(state.achievements).length}/${ACHIEVEMENTS.length}`,
}))
/** 核心标签 + 已启用模块标签（按各自锚点插回，关闭则不显示） */
const tabs = computed(() => {
  let list = [...CORE_TABS]
  if (!faithUnlocked(state)) list = list.filter(t => t.id !== 'faith')
  if (!karmaShopUnlocked(state)) list = list.filter(t => t.id !== 'karma')
  if (state.realm < 7) list = list.filter(t => t.id !== 'worlds')
  if (!memorialUnlocked(state)) list = list.filter(t => t.id !== 'memorial')
  for (const m of MODULE_UI) {
    if (m.id === 'hunting' && !isHuntPageAvailable(state)) continue
    if (m.id === 'diplomacy' && !isDiplomacyUnlocked(state)) continue
    if (!isModuleEnabled(state, m.id)) continue
    list = insertAfter(list, m.tab.after, [m.tab])
  }
  return ui.debug ? [...list, { id: 'debug', name: '调试' }] : list
})

const options = computed(() => tabs.value.map(tab => ({
  value: tab.id,
  label: tab.name + (badges.value[tab.id] ? ' (' + badges.value[tab.id] + ')' : ''),
})))

function openTab(id) {
  pane.value = 'main'
  actions.setTab(id)
}
</script>

<template>
  <nav class="tabs" aria-label="主功能导航">
    <div class="tab-list">
      <button v-for="t in tabs" :key="t.id" class="tab" :class="{ active: current === t.id }"
        :aria-current="current === t.id ? 'page' : undefined" @click="openTab(t.id)">
        {{ t.name }}<span v-if="badges[t.id]" class="badge">{{ badges[t.id] }}</span>
      </button>
    </div>
    <StableSelect class="tab-select" label="切换功能" :model-value="current" :options="options" @update:model-value="openTab" />
    <button class="pane-switch resources-switch" :aria-pressed="pane === 'resources'" @click="pane = pane === 'resources' ? 'main' : 'resources'">
      {{ pane === 'resources' ? '返回' : '资源' }}
    </button>
    <button class="pane-switch log-switch" :aria-pressed="pane === 'journal'" @click="pane = pane === 'journal' ? 'main' : 'journal'">
      {{ pane === 'journal' ? '返回' : '纪事' }}
    </button>
  </nav>
</template>
