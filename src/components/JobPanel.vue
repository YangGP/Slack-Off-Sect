<script setup>
import { computed, reactive } from 'vue'
import { state, derived, actions } from '@/game/store'
import { JOBS } from '@/data/jobs'
import { RESOURCE_MAP } from '@/data/resources'
import { idleDisciples, jobOutputs } from '@/game/engine'
import { describeNeeds } from '@/game/effectsText'
import { money } from '@/game/decimal'
import { fmt, fmtRate } from '@/game/format'
import HoverTip from './HoverTip.vue'

const idle = computed(() => idleDisciples(state))
const jobDrafts = reactive({})
const upkeepPerDisciple = computed(() => money(derived.upkeep).div(Math.max(1, state.disciples.total)))
const rows = computed(() =>
  JOBS.map((job) => {
    const unlocked = derived.unlockedJobs.includes(job.id)
    const count = state.disciples.jobs[job.id] || 0
    const outputs = jobOutputs(state, job, derived.buildingSupply).map(({ resource, base }) => {
      const average = count > 0 ? (derived.discipleJobWeights?.[job.id] || count) / count : 1
      // 基础产出是数据层 Number，专业/弟子/来源因子逐层相乘；来源因子是 Decimal（随全局倍率增长），
      // 整条链都在金额域算，最后才交给 fmtRate 显示。
      const perDisciple = money(base)
        .times(average)
        .times(1 + (derived.jobRatio?.[job.id] || 0))
        .times(derived.discipleMult)
        .times(derived.sourceFactor[resource] ?? 1)
      return { resource, name: RESOURCE_MAP[resource].name, perDisciple, total: perDisciple.times(count) }
    })
    return {
      ...job,
      unlocked,
      count,
      outputs,
      needsText: describeNeeds(job.needs).join('，'),
    }
  }),
)

function editJob(jobId, event) {
  const value = event.target.value
  jobDrafts[jobId] = value
  // 原生增减按钮首先发 input；立即结算，避免等待 change 时被实时刷新改回。
  if (value.trim() === '') return
  const n = Number(value)
  if (Number.isFinite(n)) actions.setJob(jobId, n)
}

function commitJob(jobId, event) {
  const value = event.target.value
  if (value.trim() !== '' && Number.isFinite(Number(value))) actions.setJob(jobId, Number(value))
  delete jobDrafts[jobId]
  event.target.value = String(state.disciples.jobs[jobId] || 0)
}
</script>

<template>
  <div class="box job-panel">
    <div class="box-head job-head">
      <HoverTip label="岗位分工" description="分配岗位不影响自然修炼。闲散弟子不产出，驻守弟子暂不能改派。" />
      <span class="small dim">可分配 {{ idle }} 人 · 人均口粮 {{ fmt(upkeepPerDisciple) }} 灵气/秒</span>
    </div>
    <div class="box-body">
      <div v-if="derived.autoTalentJobsUnlocked" class="auto-talent-jobs small">
        <label class="sw"><input type="checkbox" :checked="state.settings.autoTalentJobs" @change="actions.setSetting('autoTalentJobs', $event.target.checked)" />按天赋自动分工</label>
        <span class="dim">仅调配有岗位专长的弟子；手动改派前请暂停。</span>
      </div>
      <div v-if="state.disciples.total > derived.maxDisciples" class="small dim">
        现有弟子超过居所容量，原有弟子与分工保留；扩建出空位后继续收徒。
      </div>
      <table class="grid job-grid">
        <thead>
          <tr>
            <th>职位</th>
            <th>人均产出</th>
            <th>总产出</th>
            <th>分配</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="job in rows" :key="job.id" :class="{ off: !job.unlocked }">
            <td class="nowrap"><HoverTip :label="job.name" :description="job.desc" /></td>
            <td class="num good">
              <div v-for="output in job.outputs" :key="output.resource">
                {{ output.name }} {{ fmtRate(output.perDisciple) }}
              </div>
            </td>
            <td class="num">
              <div v-for="output in job.outputs" :key="output.resource">
                <span v-if="job.outputs.length > 1">{{ output.name }} </span>{{ job.count > 0 ? fmtRate(output.total) : '—' }}
              </div>
            </td>
            <td class="btn-row" :aria-label="job.name + '人数分配'">
              <template v-if="job.unlocked">
                <button class="btn" :disabled="job.count <= 0" @click="actions.shiftJob(job.id, -10)">
                  -10
                </button>
                <button class="btn" :disabled="job.count <= 0" @click="actions.shiftJob(job.id, -1)">
                  -1
                </button>
                <input
                  class="qty"
                  type="number"
                  min="0"
                  step="1"
                  :max="job.count + idle"
                  :aria-label="`${job.name}分配人数`"
                  :value="jobDrafts[job.id] ?? job.count"
                  @input="editJob(job.id, $event)"
                  @change="commitJob(job.id, $event)"
                  @blur="commitJob(job.id, $event)"
                />
                <button class="btn" :disabled="idle <= 0" @click="actions.shiftJob(job.id, 1)">
                  +1
                </button>
                <button class="btn" :disabled="idle <= 0" @click="actions.shiftJob(job.id, 10)">
                  +10
                </button>
                <button class="btn" :disabled="idle <= 0" @click="actions.fillJob(job.id)">满</button>
              </template>
              <span v-else class="small dim">未解锁 · {{ job.needsText }}</span>
            </td>
          </tr>
        </tbody>
      </table>

      <div class="btn-row">
        <HoverTip title="一键自动分工" description="按已解锁的岗位专长分配弟子，没有岗位专长的弟子转为闲散，驻守弟子及专长岗位未解锁者保持原分工。">
          <button class="btn" type="button" :disabled="!state.disciples.total" @click="actions.assignTalentJobsOnce()">一键自动分工</button>
        </HoverTip>
        <HoverTip title="全员休息" description="把弟子全部退回闲散。">
          <button class="btn" @click="actions.clearJobs()">全员休息</button>
        </HoverTip>
      </div>

      <div v-if="derived.leaveChance > 0" class="small bad">当前每次检查离开概率 {{ fmt(derived.leaveChance * 100) }}%。</div>
    </div>
  </div>
</template>

<style scoped>
.job-panel { min-width: 0; }
.job-head { display: flex; align-items: center; flex-wrap: wrap; justify-content: space-between; gap: 8px; }
.job-head .small { font-weight: 400; }
.auto-talent-jobs { display: flex; flex-wrap: wrap; gap: 4px; margin: 6px 0; }
.job-grid { margin-bottom: 12px; }
.job-grid tbody tr { border-bottom: 1px solid var(--line-soft); }
.job-grid .num { font-size: 14px; }
.job-grid .btn-row { min-width: 280px; flex-wrap: nowrap; gap: 4px; }
.job-grid .btn-row .btn { padding: 4px 8px; }
.job-grid .btn-row .qty { flex: 0 0 56px; }
@container content (max-width: 660px) {
  .job-grid thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .job-grid tbody tr { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; padding: 10px 0; border-bottom: 1px solid var(--line-soft); }
  .job-grid td { min-width: 0; padding: 0; }
  .job-grid td:first-child { grid-column: 1 / -1; font-weight: 600; }
  .job-grid td:nth-child(2)::before { content: '人均产出'; color: var(--dim); }
  .job-grid td:nth-child(3)::before { content: '总产出'; color: var(--dim); }
  .job-grid td:nth-child(3) { text-align: right; }
  .job-grid .btn-row .btn { flex: 1; min-height: 34px; }
  .job-grid td.btn-row { grid-column: 1 / -1; min-width: 0; flex-wrap: wrap; }
}
</style>
