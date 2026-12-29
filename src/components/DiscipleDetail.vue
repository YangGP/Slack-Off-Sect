<script setup>
import WorldItems from './WorldItems.vue'
import { computed } from 'vue'
import { state, derived, actions } from '@/game/store'
import { JOBS } from '@/data/jobs'
import { REALMS } from '@/data/realms'
import { TALENT_TIER_MAP } from '@/data/talents'
import { RESOURCE_MAP } from '@/data/resources'
import { SPIRITUAL_ROOT_MAP, contributionBase, effectiveContribution } from '@/data/disciples'
import { effectiveHeritage, HERITAGE_TIERS } from '@/data/discipleProgression'
import { loyaltyCost, FINAL_PREPARATION_COST } from '@/data/samsara'
import { canAfford } from '@/game/engine'
import { costLabel } from '@/game/pricing'
import { fmt, fmtCost, fmtFixed, fmtRate, fmtTime } from '@/game/format'
import { money } from '@/game/decimal'
import StableSelect from './StableSelect.vue'
import DiscipleCultivation from './DiscipleCultivation.vue'
import DiscipleMarrow from './DiscipleMarrow.vue'

const props = defineProps({ member: { type: Object, required: true }, roles: { type: Array, required: true } })
defineEmits(['dismiss'])
const loyalty = computed(() => loyaltyCost(props.member))
const progress = computed(() => props.member.preview.required
  ? Math.min(1, props.member.cultivation / props.member.preview.required) : 0)
const costText = cost => Object.entries(cost).map(([id, amount]) => `${RESOURCE_MAP[id].name} ${costLabel(state, derived, id, amount)}`).join('；')
const rootName = id => SPIRITUAL_ROOT_MAP[id]?.name || '三灵根'
const heritage = computed(() => effectiveHeritage(state, Math.min(10, props.member.realm + 1)))
const baseContribution = computed(() => contributionBase(props.member))
const contribution = computed(() => effectiveContribution(props.member))
const failuresUntilPity = computed(() => Math.max(0, props.member.preview.pity - 1 - (props.member.preview.failCount || 0)))
const peakPercent = computed(() => Math.min(1, Math.max(0, Number(props.member.peakProgress) || 0)) * 100)
</script>

<template>
  <aside class="disciple-detail" aria-label="弟子个人详情" tabindex="-1">
    <div class="detail-heading"><strong>{{ member.name }}</strong><span v-if="member.focus" class="good small">重点弟子</span></div>
    <p class="small dim">#{{ member.id }} · {{ REALMS[member.realm].name }} · {{ member.root?.name || '三灵根' }}</p>
    <WorldItems :key="member.id" :member="member" />
    <p v-if="member.pendingTribulationRealm" class="good small">护劫丹已预付 · 下次冲击{{ REALMS[member.pendingTribulationRealm].name }}时消耗，含自动突破</p>
    <p class="small dim">入宗境界 {{ REALMS[member.entryRealm ?? 0].name }} · 原始灵根 {{ rootName(member.entryRoot ?? member.spiritualRoot) }} · 当前灵根 {{ rootName(member.spiritualRoot) }}（原始灵根快照不随洗髓改写）</p>
    <section class="detail-section">
      <strong class="small">分工与天赋</strong>
      <StableSelect :key="member.id" :model-value="member.roleId || 'idle'" label="当前弟子岗位" :options="roles" :disabled="!!member.onMission" @update:model-value="actions.assignDisciples([member.id], $event === 'idle' ? null : $event)" />
      <p v-if="member.onMission" class="small dim">{{ member.assignment }}中，暂不能改派岗位。</p>
      <p class="small dim">岗位系数 ×{{ member.jobFactor.toFixed(2) }} · 口粮 {{ fmtRate(money(member.upkeep).negated()) }}</p>
      <p v-if="member.realm > state.realm" class="small dim">个人境界保留，岗位与口粮暂按宗门境界计算。</p>
      <p v-if="!member.talentRows.length" class="small dim">无天赋</p>
      <div v-for="talent in member.talentRows" :key="talent.id" class="small">
        <span>{{ talent.name }} · {{ TALENT_TIER_MAP[talent.tier]?.name }}级 Lv.{{ talent.level }}</span>
        <p class="dim">{{ talent.description }}</p>
        <p v-if="talent.jobId && talent.jobId !== member.roleId" class="bad">当前岗位未生效 · 适合{{ JOBS.find(job => job.id === talent.jobId)?.name }}</p>
      </div>
    </section>
    <section class="detail-section">
      <strong class="small">修炼与突破</strong>
      <p>{{ member.preview.ready && !member.preview.affordable ? '突破缺料' : member.preview.status }}</p>
      <template v-if="member.preview.required">
        <progress class="detail-progress" :value="progress" max="1" aria-label="本境修炼进度" />
        <p class="small dim">修为 {{ fmt(member.cultivation) }} / {{ fmt(member.preview.required) }} · {{ Math.floor(progress * 100) }}% · {{ fmt(member.rate) }}/秒（含传承速度 ×{{ (1 + heritage.speed).toFixed(2) }}）</p>
        <p class="small dim">本境历史最高进度 {{ fmtFixed(peakPercent, 0) }}% · 待结转药力 {{ fmt(member.pendingPill || 0) }}</p>
      </template>
      <p v-if="member.cooldown > 0" class="small dim">调息剩余 {{ fmtTime(member.cooldown) }}</p>
      <p v-else-if="member.preview.status === '修炼中' && member.rate > 0" class="small dim">预计 {{ fmtTime((member.preview.required - member.cultivation) / member.rate) }} 后修满本境</p>
      <template v-if="member.realm < REALMS.length - 1">
        <p class="small">突破至{{ REALMS[member.preview.target].name }} · 成功率 {{ fmt(member.preview.chance * 100) }}%</p>
        <p class="small dim">合成基础 {{ fmt(member.preview.baseChance * 100) }}%（本境传承 +{{ fmt(member.preview.heritageBonus * 100) }}、连续失败 {{ member.preview.failCount }} 次 +{{ fmt(member.preview.failBonus * 100) }} 个百分点）→ 明心破障后 {{ fmt(member.preview.normalChance * 100) }}%<template v-if="member.preview.pityReady"> → 连败保底 100%</template></p>
        <p class="small dim">保底阈值：每世连续失败 {{ member.preview.pity }} 次；<template v-if="member.preview.pityReady">本次必成。</template><template v-else>还差 {{ failuresUntilPity }} 次失败后触发必成（只读本世次数，跨世重置）</template></p>
        <p class="small dim">{{ costText(member.preview.cost) }}</p>
        <div class="member-actions">
          <button class="btn" :disabled="!member.preview.ready || !member.preview.affordable" @click="actions.breakthroughDisciples([member.id])">突破</button>
          <button v-if="derived.discipleTrainingUnlocked" class="btn" :disabled="member.aid.pending || !member.aid.affordable" @click="actions.applyDiscipleAid([member.id])">{{ member.aid.pending ? '已护道' : '个人护道' }}</button>
        </div>
        <p v-if="derived.discipleTrainingUnlocked" class="small dim">护道：{{ costText(member.aid.cost) }} · 成功率 +{{ fmt(member.aid.bonus * 100) }} 个百分点，作用于下一次突破。</p>
        <p class="small dim">失败扣料、损失 {{ fmt(member.preview.lossRatio * 100) }}% 本境修为，并调息60秒；失败次数与已用护道不退还。</p>
      </template>
    </section>
    <section class="detail-section">
      <strong class="small">灵根洗髓</strong>
      <p class="small dim">五→四→三→双→异→天共六档（五最低）；每档一步、必成、不跳档。本世目标{{ REALMS[heritage.target].name }}传承实际 {{ heritage.actualCount }} 人 → {{ heritage.actualTier }}档；典籍保底 {{ heritage.bookTier }}档；实际生效 {{ HERITAGE_TIERS[heritage.tier].count }} 人档（修炼速度 +{{ Math.round(heritage.speed * 100) }}%，突破率 +{{ Math.round(heritage.breakthrough * 100) }} 个百分点）。</p>
      <DiscipleMarrow :ids="[member.id]" />
    </section>
    <section class="detail-section"><DiscipleCultivation :ids="[member.id]" /></section>
    <section class="detail-section">
      <strong class="small">培养与记录</strong>
      <p class="small">同心 {{ Math.round((member.loyalty ?? 1) * 100) }}% · 个人贡献 {{ fmt(contribution) }}（基础 {{ fmt(baseContribution) }} × 同心系数）<span v-if="member.injury > 0"> · 伤后恢复 {{ fmtTime(member.injury) }}</span></p>
      <div class="member-actions">
        <button v-if="member.injury > 0" class="btn" :disabled="!canAfford(state, { huntRecovery: 1 })" @click="actions.healHuntInjury(member.id)">使用回复丹 ×1</button>
        <button class="btn" :aria-pressed="member.focus" @click="actions.setDiscipleFocus([member.id], !member.focus)">{{ member.focus ? '取消重点' : '标为重点' }}</button>
        <button class="btn" :disabled="member.loyalty >= 1 || !canAfford(state, loyalty)" @click="actions.samsara('cultivateLoyalty', member.id)">同心培养</button>
        <button v-if="member.realm >= 10" class="btn" :disabled="member.finalReady || !canAfford(state, FINAL_PREPARATION_COST)" @click="actions.samsara('finalPreparation', member.id)">{{ member.finalReady ? '终极准备就绪' : '终极准备' }}</button>
      </div>
      <p v-if="member.loyalty < 1" class="small dim">同心培养：{{ costText(loyalty) }}</p>
      <p v-if="member.realm >= 10" class="small dim">终极准备：{{ costText(FINAL_PREPARATION_COST) }}</p>
      <p class="small dim">已在宗门 {{ fmtTime(member.residenceSeconds) }}（满 {{ member.residenceYears }} 年） · 入宗后累计修为 {{ fmt(member.lifetimeCultivation || 0) }}</p>
      <p class="small dim">累计灵气消耗 {{ fmt(member.totalQiConsumed) }} · 每年基础口粮 {{ fmt(member.annualBaseUpkeep) }}</p>
      <details>
        <summary class="small dim">逐出师门</summary>
        <p class="small dim">费用按当前每年基础口粮 ×（已满年数＋1）计算，移除个人成长与岗位。</p>
        <button class="btn danger" :disabled="state.challenge.active || member.onMission || !member.dismissalAffordable" @click="$emit('dismiss', [member.id])">逐出 · 灵气 {{ fmtCost(member.dismissalCost) }}</button>
      </details>
    </section>
  </aside>
</template>

<style scoped>
.disciple-detail { min-width: 0; padding: 14px; border: 1px solid var(--line-soft); background: var(--bg); overflow-wrap: anywhere; }
.detail-heading, .member-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.disciple-detail p { margin: 0; }
.detail-section { display: grid; gap: 8px; margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--line-soft); }
.detail-section select { min-width: 0; max-width: 100%; margin: 0; }
.detail-progress { width: 100%; accent-color: var(--accent); }
.member-actions .btn { margin: 0; }
summary { cursor: pointer; }
</style>
