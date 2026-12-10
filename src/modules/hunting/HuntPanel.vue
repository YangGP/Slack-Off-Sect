<script setup>
/**
 * 猎杀页：只选择有猎杀加成的弟子，普通弟子自动补位；点击后立即结算，不占用岗位。
 * 自动重复按固定间隔执行；间隔是猎杀频率，不是弟子占用时长。
 */
import { computed, onBeforeUnmount } from 'vue'
import { state, derived, actions, highlightCost, clearHighlight } from '@/game/store'
import { HUNT, HUNT_FIELDS, HUNT_FIELD_MAP, HUNT_CULTIVATION_CRAFTS, HUNT_SIDEBAR_DEFAULTS, HUNT_SIDEBAR_RESOURCES } from './data.js'
import { REALMS } from '@/data/realms'
import { resourceName } from '@/data/resources'
import { canDepart, huntPreview, resolveHuntTeam, huntCost, maxCraftableMoney, isHuntUnlocked, isHuntPageAvailable } from '@/game/engine'
import { hasHuntTalent, talentBonus, TALENT_MAP } from '@/data/talents'
import { ZERO, moneyGt } from '@/game/decimal'
import { fmtAmount, fmtFixed, fmtPercent, fmtStock, fmtTime } from '@/game/format'
import HoverTip from '@/components/HoverTip.vue'
import StableSelect from '@/components/StableSelect.vue'

const visibleFields = computed(() => HUNT_FIELDS.filter(f => isHuntUnlocked(state, f.id)))
const fieldId = computed(() => visibleFields.value.find(f => f.id === state.hunting.settings.selectedFieldId)?.id || visibleFields.value[0]?.id)
const field = computed(() => HUNT_FIELD_MAP[fieldId.value] || HUNT_FIELDS[0])
const unlocked = computed(() => visibleFields.value.length > 0)
const settings = computed(() => state.hunting.settings)
const bonusMembers = computed(() => state.disciples.members
  .filter(member => member.realm >= (field.value.minDiscipleRealm || 0) && hasHuntTalent(member)))
const selectedIds = computed(() => {
  const eligible = new Set(bonusMembers.value.map(member => member.id))
  return [...new Set(settings.value.teamIds || [])].filter(id => eligible.has(id)).slice(0, HUNT.TEAM_MAX)
})
const selectedSet = computed(() => new Set(selectedIds.value))
const members = computed(() => bonusMembers.value.map(member => ({ ...member,
  selected: selectedSet.value.has(member.id),
  successBonus: talentBonus(member, 'huntSuccess'),
  yieldBonus: talentBonus(member, 'huntYield'),
})))
const teamIds = computed(() => resolveHuntTeam(state, derived, fieldId.value))
const preview = computed(() => huntPreview(state, derived, fieldId.value, teamIds.value))
const selectedRows = computed(() => (preview.value?.rows || []).filter(row => selectedSet.value.has(row.id)))
// 与同一阵容不计猎杀天赋时比较，包含成功率封顶，避免把人数或境界变化算作天赋加成。
const baselinePreview = computed(() => {
  const ids = new Set(teamIds.value)
  const baseline = { ...state, disciples: { ...state.disciples,
    members: state.disciples.members.filter(member => ids.has(member.id)).map(member => ({ ...member,
      talents: (member.talents || []).filter(entry => !['huntSuccess', 'huntYield'].includes(TALENT_MAP[entry.id]?.category)),
    })),
  } }
  return huntPreview(baseline, derived, fieldId.value, teamIds.value)
})
const departCheck = computed(() => canDepart(state, derived, fieldId.value, teamIds.value))
const cost = computed(() => huntCost(derived))
const lastOutcome = computed(() => state.hunting.lastOutcome)
const interval = computed(() => settings.value.autoIntervalSeconds || HUNT.AUTO_INTERVAL_DEFAULT)
const intervalOptions = [60, 120, 300, 600].map(value => ({ value, label: `${value} 秒` }))
const remain = computed(() => Math.max(0, interval.value - (settings.value.elapsedSeconds || 0)))
const expectedGainRows = computed(() => Object.entries(preview.value?.expectedGains || {})
  .map(([res, amount]) => ({ res, name: resourceName(res), text: fmtFixed(amount),
    bonus: fmtFixed(amount.minus(baselinePreview.value?.expectedGains?.[res] ?? ZERO)),
  })))
const lastGainRows = computed(() => Object.entries(lastOutcome.value?.gains || {})
  .map(([res, amount]) => ({ res, name: resourceName(res), text: fmtAmount(amount), positive: moneyGt(amount, ZERO) })))
const lastGainAny = computed(() => lastGainRows.value.some(row => row.positive))
const cultivationRecipes = computed(() => HUNT_CULTIVATION_CRAFTS.map(recipe => {
  const input = Object.keys(recipe.cost)[0]
  return { recipe, input, copies: maxCraftableMoney(state, derived, recipe.id) }
}))

onBeforeUnmount(clearHighlight)

function toggleMember(id) {
  const cur = new Set(selectedIds.value)
  if (cur.has(id)) cur.delete(id)
  else if (cur.size < HUNT.TEAM_MAX) cur.add(id)
  actions.huntSetTeam([...cur])
}

function selectField(id) {
  actions.huntSetField(id)
}

function setInterval(value) {
  actions.huntSetAutoInterval(Number(value))
}
</script>

<template>
  <div class="box activity-panel hunt-panel">
    <div class="box-head">
      <HoverTip label="妖兽猎杀"><template #tip>
          <p>猎场供宜居兽材、培养原料与猎杀补给。内丹可在本页合成培养品；受伤暂不能出征，但仍能自然修炼。</p>
          <p>可选择有猎杀天赋的弟子参与，普通弟子自动补足至多 {{ HUNT.TEAM_MAX }} 人；每次消耗 {{ cost }} 枚信符，不占用岗位、不改变生产。</p>
          <p>自动重复按固定间隔执行；间隔只改变频率，不改变单次奖励。</p>
          <p>外交互市也会消耗信符。</p>
          <p>兽材按实际数量入库，受仓容限制。</p>
        </template></HoverTip>
      <span class="hint">普通三猎场随境界开放，高级三猎场需道果资格</span>
    </div>
    <div class="box-body">
      <label v-if="unlocked" class="small hunt-supply"><input type="checkbox" :checked="settings.useSupply" @change="actions.huntSetSupply($event.target.checked)" /> <HoverTip label="使用活力丹" description="每趟一份，全队受伤率减半；山麓跳过用药。" /></label>
      <label v-if="unlocked" class="small hunt-supply"><input type="checkbox" :checked="settings.useCharm" @change="actions.huntSetCharm($event.target.checked)" /> <HoverTip label="使用猎神符" description="每趟一份，全队成功率增加10个百分点。" /></label>
      <div v-if="!unlocked" class="empty">
        尚未开放猎杀：需掌握《山野猎法》，并启用执符堂（筑基期）。
      </div>
      <template v-else>
        <div class="box-sub">猎场</div>
        <div class="hunt-fields">
          <button
            v-for="f in visibleFields"
            :key="f.id"
            class="btn"
            :class="{ primary: f.id === fieldId }"
            @click="selectField(f.id)"
          >
            <HoverTip :label="f.name" :description="f.desc" />
            <span class="dim">（宗门 ≥ {{ REALMS[f.entryRealm].name }}）</span>
          </button>
        </div>

        <div class="box-sub"><HoverTip label="猎杀加成" description="仅列出有猎杀天赋的弟子。普通弟子自动补位，未勾选的加成弟子不参与。" />（已选 {{ selectedIds.length }} / {{ HUNT.TEAM_MAX }}）</div>
        <div v-if="!members.length" class="small dim">暂无有猎杀加成的弟子，仍可由普通弟子猎杀。</div>
        <div v-else class="hunt-members">
          <label v-for="m in members" :key="m.id" class="hunt-member" :class="{ on: m.selected }">
            <input type="checkbox" :checked="m.selected" :disabled="!m.selected && selectedIds.length >= HUNT.TEAM_MAX" @change="toggleMember(m.id)">
            <span>{{ m.name }}</span>
            <span class="dim">{{ REALMS[m.realm]?.name || '凡体' }}</span>
            <span v-if="m.successBonus > 0">准头 +{{ fmtFixed(m.successBonus * 100, 0) }} 个百分点</span>
            <span v-if="m.yieldBonus > 0">收获 +{{ fmtPercent(m.yieldBonus) }}</span>
          </label>
        </div>

        <div v-if="selectedRows.length" class="hunt-bonus-results">
          <div v-for="row in selectedRows" :key="row.id" class="small">
            {{ row.name }}：实际成功率 {{ fmtPercent(Math.min(1, row.p), 1) }} · 收获倍率 ×{{ fmtFixed(row.y * (1 + Math.min(HUNT.OVERFLOW_YIELD_CAP, Math.max(0, row.p - 1)))) }}
          </div>
        </div>

        <table v-if="preview" class="grid">
          <tbody>
            <tr>
              <td class="dim nowrap">参与人数</td>
              <td class="num" colspan="3">{{ teamIds.length }} 人（加成弟子 {{ selectedIds.length }} 人，普通弟子 {{ teamIds.length - selectedIds.length }} 人）</td>
            </tr>
            <tr>
              <td class="dim nowrap">单次费用</td>
              <td class="num">{{ cost }} 信符<span v-if="teamIds.length && preview.supplies.vitality"> ＋ 活力丹 1</span><span v-if="teamIds.length && preview.supplies.charm"> ＋ 猎神符 1</span></td>
              <td class="dim nowrap">预计成功</td>
              <td class="num">{{ preview.expectedSuccess.toFixed(2) }} 人</td>
            </tr>
            <tr>
              <td class="dim nowrap">期望收获</td>
              <td class="num" colspan="3">
                <span v-for="row in expectedGainRows" :key="row.res" style="margin-right: 12px">
                  {{ row.name }} ≈ {{ row.text }}
                </span>
                <span v-if="!expectedGainRows.length" class="dim">—</span>
              </td>
            </tr>
            <tr v-if="selectedRows.length">
              <td class="dim nowrap">
                <HoverTip label="天赋额外收获"><template #tip>与相同阵容不计个人猎杀天赋时比较，已计入成功率溢出收益。</template></HoverTip>
              </td>
              <td class="num" colspan="3">
                <span v-for="row in expectedGainRows" :key="row.res" style="margin-right: 12px">{{ row.name }} +{{ row.bonus }}</span>
              </td>
            </tr>
          </tbody>
        </table>

        <div class="hunt-actions">
          <button class="btn primary" :disabled="!departCheck.ok" @click="actions.huntDepart(fieldId)">
            猎杀一次
          </button>
          <span v-if="!departCheck.ok" class="bad small">{{ departCheck.reason }}</span>
          <label class="small hunt-repeat">
            <input type="checkbox" :checked="settings.autoRepeat" @change="actions.huntSetAutoRepeat($event.target.checked)">
            <HoverTip label="自动重复" description="按固定间隔执行；失败周期跳过，不补发。" />
          </label>
        </div>
        <div v-if="settings.autoRepeat" class="hunt-autocfg">
          <label class="small">每
            <StableSelect label="自动猎杀间隔" :model-value="interval" :options="intervalOptions" @update:model-value="setInterval($event)" />
            <input type="number" min="30" max="3600" step="30" :value="interval" style="width: 5.5em" @change="setInterval($event.target.value)">
            猎杀一次
          </label>
          <span class="small dim">下次约 {{ fmtTime(remain) }} 后</span>
        </div>
      </template>
    </div>
  </div>

  <div v-if="isHuntPageAvailable(state)" class="box activity-panel">
    <div class="box-head">培养材料合成</div>
    <div class="box-body hunt-materials">
      <div v-for="{ recipe, input, copies } in cultivationRecipes" :key="recipe.id" class="hunt-material">
        <HoverTip :label="recipe.name" @show="highlightCost(recipe.cost)" @hide="clearHighlight">
          <template #tip>{{ resourceName(input) }} 1 → {{ resourceName(recipe.out) }} 1</template>
        </HoverTip>
        <span class="small dim">{{ resourceName(input) }} {{ fmtStock(state.resources[input]) }} · {{ resourceName(recipe.out) }} {{ fmtStock(state.resources[recipe.out]) }}</span>
        <div class="hunt-material-actions">
          <button class="btn" :aria-label="recipe.name + '一份'" :disabled="copies.lt(1)" @click="actions.craft(recipe.id)">合成 1 份</button>
          <button class="btn" :aria-label="recipe.name + '全部可用原料'" :disabled="copies.lt(1)" @click="actions.craftBatch(recipe.id)">全部（{{ fmtStock(copies) }}）</button>
        </div>
      </div>
      <details>
        <summary class="small">左侧资源栏显示</summary>
        <div class="hunt-material-options">
          <label v-for="id in HUNT_SIDEBAR_RESOURCES" :key="id" class="small hunt-supply">
            <input type="checkbox" :checked="state.ui.huntResourceVisibility[id] ?? HUNT_SIDEBAR_DEFAULTS.has(id)"
              @change="actions.setHuntResourceVisibility(id, $event.target.checked)" />
            {{ resourceName(id) }}
          </label>
        </div>
      </details>
    </div>
  </div>

  <div class="box activity-panel hunt-history" v-if="unlocked">
    <div class="box-head">上次猎杀</div>
    <div class="box-body">
      <div v-if="!lastOutcome" class="empty">还没有猎杀记录。</div>
      <template v-else-if="lastOutcome.cancelled">
        <div class="small dim">旧任务已迁移结算。</div>
      </template>
      <template v-else>
        <div class="small">
          {{ HUNT_FIELD_MAP[lastOutcome.fieldId]?.name || lastOutcome.fieldId }} ·
          队伍 {{ lastOutcome.teamSize }} 人，成功
          <b :class="lastOutcome.successCount > 0 ? 'good' : 'bad'">{{ lastOutcome.successCount }}</b> 人
        </div>
        <table class="grid">
          <tbody>
            <tr>
              <td class="dim nowrap">入库</td>
              <td class="num">
                <span v-for="row in lastGainRows" :key="row.res" style="margin-right: 12px">
                  {{ row.name }} ×{{ row.text }}
                </span>
                <span v-if="!lastGainAny" class="dim">本轮无整数入库</span>
              </td>
            </tr>
          </tbody>
        </table>
      </template>
      <div class="small dim" style="padding-top: 6px">
        累计猎杀 {{ state.hunting.statistics.departures }} 次 ·
        完成 {{ state.hunting.statistics.completedMissions }} 次 ·
        猎杀成功 {{ state.hunting.statistics.successfulHunters }} 人次
      </div>
    </div>
  </div>
</template>

<style scoped>
.hunt-fields { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; padding: 6px 0; }
.hunt-fields .btn { margin: 0; padding: 5px 8px; text-align: left; font-weight: 400; }
.hunt-fields .btn.primary { color: var(--link); border-color: var(--link); }
.hunt-fields .btn > span { display: block; margin-top: 2px; font-size: 12px; }
.hunt-supply, .hunt-repeat { display: inline-flex; align-items: baseline; gap: 4px; }
.hunt-field-note { padding: 4px 0 8px; line-height: 1.6; }
.hunt-autocfg { display: flex; align-items: center; gap: 6px 12px; flex-wrap: wrap; padding: 4px 0; }
.hunt-members { display: flex; flex-direction: column; padding: 2px 0; }
.hunt-member { display: flex; align-items: baseline; flex-wrap: wrap; gap: 4px 10px; padding: 6px 0; border-bottom: 1px solid var(--line-soft); font-size: 13px; }
.hunt-member > span:first-of-type { min-width: 5em; }
.hunt-member.on { color: var(--link); }
.hunt-bonus-results { display: grid; gap: 4px; padding: 6px 0; }
.hunt-actions { display: flex; align-items: center; gap: 6px 12px; padding: 10px 0 4px; flex-wrap: wrap; }
.hunt-materials, .hunt-material { display: grid; gap: 6px; }
.hunt-material { padding: 4px 0; }
.hunt-material-actions, .hunt-material-options { display: flex; flex-wrap: wrap; gap: 4px 12px; }
.hunt-material-options { padding-top: 6px; }
@container content (max-width: 560px) {
  .hunt-fields { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .hunt-panel .grid tr { display: grid; grid-template-columns: 6em minmax(0, 1fr); }
}
@container content (max-width: 320px) {
  .hunt-fields { grid-template-columns: 1fr; }
}
</style>
