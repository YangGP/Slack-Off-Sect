<script setup>
import { SECT_STORY } from '@/data/narrative'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { state, derived, view, ui, actions, toast } from '@/game/store'
import { fmtCost, fmtAmount, fmtPercent, fmtTime } from '@/game/format'
import { costCapBlocked, enough } from '@/game/pricing'
import { resourceName } from '@/data/resources'
import { money, moneyIsPositive, ZERO } from '@/game/decimal'
import { breakthroughPreview, canAfford, idleDisciples, nextArrivalIn } from '@/game/engine'
import { REALMS } from '@/data/realms'
import { IS_DEV_PREVIEW } from '@/game/deployment'
import { isModuleEnabled } from '@/data/modules'
import { MODULE_UI } from '@/modules/uiRegistry'
import { memorialUnlocked, isHuntPageAvailable, isDiplomacyUnlocked } from '@/game/engine'
import ResourcePanel from './components/ResourcePanel.vue'
import TabNav from './components/TabNav.vue'
import SectPanel from './components/SectPanel.vue'
import DisciplePanel from './components/DisciplePanel.vue'
import JobPanel from './components/JobPanel.vue'
import CultivationPanel from './components/CultivationPanel.vue'
import SkillPanel from './components/SkillPanel.vue'
import TreasurePanel from './components/TreasurePanel.vue'
import CraftPanel from './components/CraftPanel.vue'
import RealmPanel from './components/RealmPanel.vue'
import FaithPanel from './components/FaithPanel.vue'
import KarmaPanel from './components/KarmaPanel.vue'
import WorldPanel from './components/WorldPanel.vue'
import MemorialPanel from './components/MemorialPanel.vue'
import AchievementPanel from './components/AchievementPanel.vue'
import SettingsPanel from './components/SettingsPanel.vue'
import DebugPanel from './components/DebugPanel.vue'
import LogPanel from './components/LogPanel.vue'
import CalendarPanel from './components/CalendarPanel.vue'
import TotalsPanel from './components/TotalsPanel.vue'
import BuffBar from './components/BuffBar.vue'
import OfflineModal from './components/OfflineModal.vue'
import ChangelogModal from './components/ChangelogModal.vue'
import AnalyticsModal from './components/AnalyticsModal.vue'
import EventModal from './components/EventModal.vue'
import HabitabilityTip from './components/HabitabilityTip.vue'
import HoverTip from './components/HoverTip.vue'

const corePanels = {
  sect: SectPanel,
  disciples: DisciplePanel,
  jobs: JobPanel,
  cultivation: CultivationPanel,
  skills: SkillPanel,
  treasures: TreasurePanel,
  craft: CraftPanel,
  faith: FaithPanel,
  karma: KarmaPanel,
  worlds: WorldPanel,
  memorial: MemorialPanel,
  realm: RealmPanel,
  achievements: AchievementPanel,
  settings: SettingsPanel,
}

/** 核心面板 + 已启用模块贡献的面板（模块关闭时不挂载） */
const panels = computed(() => {
  const out = { ...corePanels }
  if (!memorialUnlocked(state)) delete out.memorial
  for (const m of MODULE_UI) {
    if (m.id === 'hunting' && !isHuntPageAvailable(state)) continue
    if (m.id === 'diplomacy' && !isDiplomacyUnlocked(state)) continue
    if (isModuleEnabled(state, m.id)) out[m.tab.id] = m.panel
  }
  return out
})

const activePanel = computed(() => ui.debug && ui.debugPage ? DebugPanel : panels.value[state.ui.tab] || SectPanel)
// 窄屏切换侧栏时保留面板实例和未提交的输入。
const pane = ref('main')
const panel = ref(null)
watch(activePanel, () => {
  pane.value = 'main'
  if (panel.value) panel.value.scrollTop = 0
})
function visit(tab) {
  pane.value = 'main'
  actions.setTab(tab)
}
const idle = computed(() => idleDisciples(state))
const nextRealm = computed(() => REALMS[state.realm + 1] || null)
// 顶栏仅预览未选额外护道材料的方案，不读取境界面板内的临时选择。
const breakthroughSummary = computed(() => nextRealm.value ? breakthroughPreview(state, derived, {}) : null)
const breakthroughReady = computed(() => breakthroughSummary.value ? canAfford(state, breakthroughSummary.value.cost) : false)
const materials = computed(() => Object.entries(breakthroughSummary.value?.cost || {}).map(([id, cost]) => ({
  id, name: resourceName(id), cost,
  ready: enough(state, id, cost),
  blocked: costCapBlocked(state, derived, id, cost),
  gap: money(cost).minus(state.resources[id] ?? ZERO),
})))
const karmaPositive = computed(() => moneyIsPositive(state.karma))
/** 有空房时顶栏显示「下一位弟子还有多久」 */
const waitNext = computed(() => nextArrivalIn(state, derived))
// 最近一次操作提示，4 秒后自行消失。
const status = computed(() => ui.toast?.text || '')
/** 离线进度是有界比例（Number），取整只在脚本里做 */
const offlinePercent = computed(() => Math.floor(ui.offlineProgress.percent))
const analyticsDialogOpen = computed(() => !ui.rulesetBlock && !ui.offlineLoading && !ui.offlineReport && !ui.saveLoadError
  && (ui.analyticsConsent === 'unknown' || ui.analyticsFailureOpen))

// 可信操作开启活跃窗口，窗口内随机延迟展示事件，点击本身不直接触发弹窗。
const externalBlocked = computed(() => !!ui.rulesetBlock || !!ui.saveLoadError || ui.offlineLoading
  || !!ui.offlineReport || ui.analyticsConsent === 'unknown' || ui.analyticsFailureOpen || ui.changelogOpen)

const promptShown = new Set()
let promptTimer = null
let promptMuteUntil = 0
let confirmDepth = 0
let lastConfirmAt = 0
let restoreConfirm = null
let promptRevision = 0
let composing = false
let lastActivityAt = 0
const PROMPT_ACTIVE_MS = 30000
const PROMPT_DELAY_MIN_MS = 4000
const PROMPT_DELAY_MAX_MS = 12000
const PROMPT_MIN_INTERVAL_MS = 90000
function cancelPrompt() {
  globalThis.clearTimeout(promptTimer)
  promptTimer = null
  promptRevision += 1
}
function isEditing(target) {
  if (!target) return false
  if (target.isContentEditable || target.closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return true
  return !!target.closest?.('label')?.control
}
function choiceKey(pending) { return pending ? 'choice:' + pending.id + ':' + pending.at : '' }
function promptContextOk(ignoreMute = false) {
  return typeof document !== 'undefined' && document.visibilityState === 'visible'
    && document.hasFocus() && !externalBlocked.value && !ui.eventModal
    && !composing && !isEditing(document.activeElement)
    && confirmDepth === 0 && Date.now() - lastConfirmAt >= 300 && (ignoreMute || Date.now() >= promptMuteUntil)
}
function promptActivityOk() {
  return lastActivityAt > 0 && Date.now() - lastActivityAt < PROMPT_ACTIVE_MS
}
function hasPromptCandidate() {
  const pending = state.pendingChoice
  if (pending && !promptShown.has(choiceKey(pending))) return true
  const notice = ui.eventNotice
  return !!notice && Date.now() - notice.receivedAt <= 60000 && !promptShown.has(notice.instanceId)
}
function tryOpenPrompt() {
  if (!promptActivityOk() || !promptContextOk()) return
  const pending = state.pendingChoice
  const key = choiceKey(pending)
  if (pending && !promptShown.has(key)) {
    promptShown.add(key)
    actions.openEventModal({ kind: 'choice', instanceId: key, eventId: pending.id, at: pending.at })
    return
  }
  const notice = ui.eventNotice
  if (!notice) return
  if (Date.now() - notice.receivedAt > 60000 || promptShown.has(notice.instanceId)) {
    ui.eventNotice = null
    return
  }
  promptShown.add(notice.instanceId)
  ui.eventNotice = null
  actions.openEventModal({
    kind: 'notice', instanceId: notice.instanceId, eventId: notice.eventId,
    level: notice.level, title: notice.title, text: notice.summary || notice.text,
  })
}
function armPrompt() {
  // 连续操作只延长活跃窗口，不反复重置随机计时，也不增加展示次数。
  if (promptTimer !== null || !promptActivityOk() || !hasPromptCandidate() || !promptContextOk(true)) return
  const revision = promptRevision
  const delay = PROMPT_DELAY_MIN_MS + Math.random() * (PROMPT_DELAY_MAX_MS - PROMPT_DELAY_MIN_MS)
  promptTimer = globalThis.setTimeout(() => {
    promptTimer = null
    if (revision === promptRevision) tryOpenPrompt()
  }, Math.max(0, promptMuteUntil - Date.now()) + delay)
}
function schedulePrompt(event) {
  if (!event?.isTrusted) return
  if (event.type === 'keyup' && (event.isComposing || event.repeat)) return
  if (event.target?.closest?.('[role="dialog"], .mask') || externalBlocked.value || ui.eventModal) return
  if (document.visibilityState !== 'visible' || !document.hasFocus()) return
  lastActivityAt = Date.now()
  // 输入也算活跃，但编辑、组合输入期间不抢焦点。
  if (isEditing(event.target)) { cancelPrompt(); return }
  armPrompt()
}
function hidePrompt() {
  lastActivityAt = 0
  cancelPrompt()
  if (ui.eventModal) actions.closeEventModal()
}
function onFocusIn(event) {
  if (isEditing(event.target)) cancelPrompt()
  else armPrompt()
}
function onCompositionStart() {
  composing = true
  cancelPrompt()
}
function onCompositionEnd() { composing = false; armPrompt() }
function onVisibilityChange() {
  if (document.visibilityState !== 'visible') hidePrompt()
}
onMounted(() => {
  watch([externalBlocked, () => ui.versionUpdate], ([blocked, message]) => {
    if (blocked || !message) return
    ui.versionUpdate = ''
    toast(message)
  }, { immediate: true })
  // 原生 confirm 没有事件可监听：临时包一层，确认期间与确认后短时间内不弹事件框。
  const nativeConfirm = window.confirm
  if (typeof nativeConfirm === 'function') {
    const wrapped = (...args) => {
      cancelPrompt()
      confirmDepth += 1
      try { return nativeConfirm.apply(window, args) }
      finally { confirmDepth -= 1; lastConfirmAt = Date.now() }
    }
    try {
      window.confirm = wrapped
      restoreConfirm = () => { if (window.confirm === wrapped) window.confirm = nativeConfirm }
    } catch { restoreConfirm = null }
  }
  window.addEventListener('pointerup', schedulePrompt, true)
  window.addEventListener('click', schedulePrompt, true)
  window.addEventListener('keyup', schedulePrompt, true)
  window.addEventListener('wheel', schedulePrompt, { capture: true, passive: true })
  window.addEventListener('blur', hidePrompt)
  document.addEventListener('visibilitychange', onVisibilityChange)
  document.addEventListener('focusin', onFocusIn)
  document.addEventListener('compositionstart', onCompositionStart)
  document.addEventListener('compositionend', onCompositionEnd)
})
onBeforeUnmount(() => {
  cancelPrompt()
  restoreConfirm?.()
  window.removeEventListener('pointerup', schedulePrompt, true)
  window.removeEventListener('click', schedulePrompt, true)
  window.removeEventListener('keyup', schedulePrompt, true)
  window.removeEventListener('wheel', schedulePrompt, true)
  window.removeEventListener('blur', hidePrompt)
  document.removeEventListener('visibilitychange', onVisibilityChange)
  document.removeEventListener('focusin', onFocusIn)
  document.removeEventListener('compositionstart', onCompositionStart)
  document.removeEventListener('compositionend', onCompositionEnd)
})
watch(externalBlocked, (blocked) => { if (blocked) hidePrompt() }, { flush: 'sync' })
watch(() => ui.eventPromptEpoch, () => {
  lastActivityAt = 0
  cancelPrompt()
  promptShown.clear()
}, { flush: 'sync' })
watch(() => ui.eventPromptRevision, () => {
  lastActivityAt = 0
  cancelPrompt()
}, { flush: 'sync' })
// 身死重开也是换世：清掉旧局提示资格与已排队通知。
watch(() => state.stats.breakthroughDeaths || 0, (next, prev) => {
  if (next === prev) return
  promptShown.clear()
  actions.clearEventPrompt()
})
// 从展示时刻计算最小间隔；关闭弹窗不重新开始计时。
watch(() => ui.eventModal, (value, oldValue) => {
  if (value) {
    cancelPrompt()
    promptMuteUntil = Date.now() + PROMPT_MIN_INTERVAL_MS
  }
  else if (oldValue) {
    armPrompt()
  }
})
// 事件在活跃操作期间出现时自行排入随机计时，不必等下一次点击“领取”弹窗。
watch(() => ui.eventNotice, armPrompt)
watch(() => choiceKey(state.pendingChoice), (key) => {
  if (!key) {
    if (ui.eventModal?.kind === 'choice') actions.closeEventModal()
    return
  }
  // 待决选择优先于普通提示，仍经过随机等待及关闭冷却。
  if (ui.eventModal && (ui.eventModal.kind !== 'choice' || ui.eventModal.instanceId !== key)) actions.closeEventModal()
  armPrompt()
})

/** D7 大版本提示：导出的是旧键原始载荷，不是内存里的空白新状态。 */
function downloadLegacy() {
  const text = actions.exportLegacySave()
  if (!text) return
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = '摸鱼宗门-旧规则存档备份.json'
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
</script>

<template>
  <div v-if="ui.rulesetBlock" class="offline-loading" role="alertdialog" aria-modal="true" aria-label="规则代际提示">
    <div class="offline-loading-content">
      <div class="offline-loading-head">规则代际更新：需要开始新宗门</div>
      <div class="box-body">
        <p class="small">检测到旧规则存档（D7 之前的代际）。新规则不继承资源、建筑、弟子、研究、仙缘、道果、成就及累计统计；旧存档保留为原始备份，不会被删除或覆盖。</p>
        <div class="btn-row">
          <button class="btn" @click="downloadLegacy">导出旧存档</button>
          <button class="btn primary" @click="actions.startNewGeneration()">开始新宗门</button>
        </div>
      </div>
    </div>
  </div>
  <div v-if="ui.offlineLoading" class="offline-loading" role="status" aria-live="polite">
    <div class="offline-loading-content">
      <div class="offline-loading-head">
        <span class="loading-spinner" aria-hidden="true"></span>
        <span>正在结算挂机收益…</span>
        <span class="offline-loading-percent">{{ offlinePercent }}%</span>
      </div>
      <progress class="offline-progress" aria-label="离线结算进度" :value="ui.offlineProgress.percent" max="100">{{ offlinePercent }}%</progress>
      <div class="offline-loading-detail">
        <template v-if="ui.offlineProgress.totalSeconds">已结算 {{ fmtTime(ui.offlineProgress.completedSeconds) }} / {{ fmtTime(ui.offlineProgress.totalSeconds) }}</template>
        <template v-else>正在准备结算…</template>
      </div>
    </div>
  </div>
  <div class="wrap" :inert="!!ui.rulesetBlock || ui.offlineLoading || analyticsDialogOpen || !!ui.eventModal || ui.changelogOpen" :aria-busy="ui.offlineLoading">
    <div v-if="ui.saveLoadError" class="update-notice bad" role="alert">
      <strong>本地存档读取失败，游戏与保存已暂停，原存档未被覆盖。</strong>
      <span>请在设置中导入有效备份。错误：{{ ui.saveLoadError }}</span>
    </div>
    <div v-if="ui.saveRecoveryNotice" class="update-notice" role="status">{{ ui.saveRecoveryNotice }}</div>
    <header class="title-line">
      <HoverTip label="摸鱼宗门" :description="SECT_STORY.vow" />
      <span v-if="IS_DEV_PREVIEW" class="small warn">开发预览版 · dev1</span>
      <div class="stat-group">
        <button class="text-action" @click="visit('disciples')">弟子 <b>{{ state.disciples.total }}/{{ derived.maxDisciples }}</b></button>
        <span v-if="waitNext !== null">下一位 {{ fmtTime(waitNext) }}</span>
        <button v-if="idle > 0" class="text-action warn" @click="visit('jobs')">闲散 {{ idle }} · 分工</button>
        <HabitabilityTip />
        <span v-if="derived.discipleMult < 1" class="bad">弟子产出减半</span>
        <span v-if="derived.leaveChance > 0" class="bad">有离开风险</span>
        <span>全局 <b>×{{ derived.globalMult.toFixed(2) }}</b></span>
        <span v-if="karmaPositive">仙缘 <b>{{ fmtAmount(state.karma) }}</b></span>
      </div>
      <div class="title-tools">
        <span class="play-time">挂机 {{ fmtTime(state.stats.playTime) }}</span>
        <ChangelogModal />
        <a class="github-link" href="https://github.com/YangGP/Slack-Off-Sect" target="_blank" rel="noopener noreferrer" aria-label="在新标签页打开项目 GitHub 仓库">GitHub ↗</a>
      </div>
    </header>

    <div v-if="IS_DEV_PREVIEW" class="update-notice" role="note" aria-label="开发预览提示">
      开发预览版使用独立存档，可能随开发调整规则；游玩数据采集已关闭。
    </div>
    <div class="stat-line">
      <button class="realm-link" @click="visit('realm')">
        {{ view.realmName.value }}<template v-if="nextRealm"> → {{ nextRealm.name }}</template>
        <span>{{ nextRealm ? '查看突破' : '前往境界' }} ›</span>
      </button>
      <template v-if="breakthroughSummary">
        <div class="stat-materials">
          <HoverTip title="基础材料" :width="340">
            <span class="tip-label" tabindex="0" :class="breakthroughReady ? 'good' : 'warn'">{{ breakthroughReady ? '材料已备齐' : '待备齐' }}</span>
            <template #tip>
              <div v-for="row in materials" :key="row.id" class="tip-row">
                <span>{{ row.name }}</span>
                <span :class="{ bad: !row.ready }">{{ fmtAmount(state.resources[row.id]) }} / {{ fmtCost(row.cost) }}{{ row.blocked ? ' · 需扩仓' : '' }}</span>
              </div>
              <p>按基础费用预览，护道材料在境界页选择。</p>
            </template>
          </HoverTip>
          <template v-for="row in materials" :key="row.id">
            <span v-if="!row.ready" class="bad">{{ row.name }}{{ row.blocked ? '需扩仓至' : '差' }} {{ row.blocked ? fmtCost(row.cost) : fmtAmount(row.gap) }}</span>
          </template>
        </div>
        <div class="stat-risk">
          <span>未选护道成功率 <b>{{ fmtPercent(breakthroughSummary.chance) }}</b></span>
          <span v-if="breakthroughSummary.deathRisk > 0" class="bad">身死 {{ fmtPercent(breakthroughSummary.deathRisk) }}</span>
          <span v-if="breakthroughSummary.regressionRisk > 0" class="bad">退境 {{ fmtPercent(breakthroughSummary.regressionRisk) }}</span>
        </div>
      </template>
      <span v-else>已至此界尽头</span>
    </div>

    <div class="status-line" role="status" :data-kind="ui.toast?.kind">{{ status }}</div>

    <TabNav v-model:pane="pane" />

    <div class="cols" :data-pane="pane">
      <!-- 左列：资源明细与常用快捷；完整操作在炼制页 -->
      <aside class="left" aria-label="资源与快捷炼制">
        <ResourcePanel />
        <CraftPanel compact @open-full="pane = 'main'" />
      </aside>

      <!-- 中列：唯一的一层边框容器，建筑网格/面板从顶部直接开始 -->
      <main class="main">
        <div ref="panel" class="panel" :class="{ 'panel-craft': !(ui.debug && ui.debugPage) && state.ui.tab === 'craft' }">
          <component :is="activePanel" />
        </div>
      </main>

      <!-- 右列：天象 + 历法 + 累计 + 宗门纪事 -->
      <aside class="right" aria-label="历法与纪事">
        <BuffBar />
        <CalendarPanel />
        <TotalsPanel />
        <LogPanel />
      </aside>
    </div>

    <OfflineModal />
  </div>
  <AnalyticsModal />
  <EventModal />
</template>
