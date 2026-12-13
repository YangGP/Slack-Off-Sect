<script setup>
/**
 * 宗门外交页：五家邻宗，关系等级强化互市，机缘骰给额外掉落。
 * 信符与猎杀共用同一池子：各宗报价独立，备猎与互市抢同一份凭信。
 * 本组件属于「宗门外交」可选模块，由 src/modules/diplomacy/ui.js 导出。
 */
import { computed } from 'vue'
import { state, derived, actions } from '@/game/store'
import { DIPLOMACY, DIPLOMACY_SECTS, RELATION_TIERS } from './data.js'
import { resourceName } from '@/data/resources'
import { REALMS } from '@/data/realms'
import { fortuneChance, isDiplomacyUnlocked, tradePreview } from '@/game/engine'
import { ZERO } from '@/game/decimal'
import { fmtAmount, fmtPercent } from '@/game/format'
import HoverTip from '@/components/HoverTip.vue'
import StableSelect from '@/components/StableSelect.vue'

const unlocked = computed(() => isDiplomacyUnlocked(state))
const fortunePct = computed(() => fmtPercent(fortuneChance(state, derived)))
const warrant = computed(() => state.resources.warrant ?? ZERO)
const warrantMax = computed(() => derived.max.warrant ?? ZERO)
const visibleSects = computed(() => DIPLOMACY_SECTS.filter(sect => previewOf(sect.id)?.unlocked))
const selectedSect = computed(() => visibleSects.value.some(sect => sect.id === state.diplomacy.settings.sectId)
  ? state.diplomacy.settings.sectId : '')
const sectOptions = computed(() => {
  const options = visibleSects.value.map(sect => ({ value: sect.id, label: sect.name }))
  return selectedSect.value ? options : [{ value: '', label: '请选择已解锁宗门', disabled: true }, ...options]
})
const batchOptions = [1, 10, 100].map(value => ({ value, label: `每回${value}次` }))

function previewOf(sectId) {
  return tradePreview(state, derived, sectId)
}

/** 关系等级文案：等级名 + 当前点数；非顶级另加「距下一级」。 */
function relationText(sectId) {
  const relation = previewOf(sectId)?.relation
  if (!relation) return ''
  const next = RELATION_TIERS[relation.tier.id + 1]
  const base = `${relation.tier.name} ${relation.points}`
  return next ? `${base}（下一级 ${next.name} 需 ${next.min}）` : `${base}（已满）`
}

function costText(cost) {
  return Object.entries(cost).map(([res, amount]) => `${resourceName(res)} ×${fmtAmount(amount)}`).join('、')
}

function fortuneText(options) {
  const parts = []
  for (const [res, amount] of Object.entries(options || {})) {
    parts.push(`${resourceName(res)} ≈${fmtAmount(amount)}`)
  }
  return parts.join(' 或 ')
}

function trade(sectId) {
  actions.diplomacyTrade(sectId)
}
</script>

<template>
  <div class="box activity-panel diplomacy-panel">
    <div class="box-head">
      <HoverTip label="宗门外交"><template #tip>
          <p>与邻宗互市：付出富余资源与信符，换回紧缺物资。信符费用见各宗报价信符——与猎杀出征共用同一池子。</p>
          <p>当前通用机缘概率{{ fortunePct }}，包含山门与法宝加成；各宗交情另加概率，合计封顶35%，以各宗行内显示为准。每次成功互市交情+1，触发机缘再+1，即使掉落满仓也计入交情。</p>
          <p>机缘命中时额外取得高阶资源，实际入库受仓容限制。</p>
        </template></HoverTip>
      <span class="hint">信符 {{ fmtAmount(warrant) }} / {{ fmtAmount(warrantMax) }}</span>
    </div>
    <div class="box-body">
      <div v-if="!unlocked" class="empty">
        尚未与邻宗建立往来：需参悟《邻宗往来》，且宗门达到{{ REALMS[DIPLOMACY.MIN_REALM].name }}。
      </div>
      <template v-else>
        <div v-if="state.upgrades.tradeRoutes" class="small diplomacy-auto">
          <label><input type="checkbox" :checked="state.diplomacy.settings.auto" @change="actions.diplomacyAuto('auto', $event.target.checked)" /> <HoverTip label="自动互市（每60秒）" description="自动交易遵守炼制页逐项材料保留与信符保留，缺料跳过；长离线按关系档位合并支付，机缘收益按期望估算，机缘次数的小数余量跨段保留，不积压交易欠账。" /></label>
          <StableSelect label="自动互市宗门" :model-value="selectedSect" :options="sectOptions" @update:model-value="actions.diplomacyAuto('sectId', $event)" />
          <StableSelect label="自动互市批量" :model-value="state.diplomacy.settings.batch" :options="batchOptions" @update:model-value="actions.diplomacyAuto('batch', $event)" />
          <label>信符保留 <input class="qty" type="number" min="0" max="100000" :value="state.diplomacy.settings.warrantReserve" @change="actions.diplomacyAuto('warrantReserve', $event.target.value)" /></label>
        </div>
        <div v-for="sect in visibleSects" :key="sect.id" class="diplomacy-sect">
          <div class="diplomacy-head">
            <HoverTip :label="sect.name" :description="sect.desc" />
            <span class="small dim">交情：{{ relationText(sect.id) }}</span>
          </div>
          <table class="grid">
            <tbody>
              <tr>
                <td class="dim nowrap">付出</td>
                <td class="num">{{ costText(sect.pays) }} + 信符 ×{{ fmtAmount(previewOf(sect.id)?.warrantCost) }}</td>
                <td class="dim nowrap">换得</td>
                <td class="num">{{ costText(previewOf(sect.id)?.gains || sect.gains) }}</td>
              </tr>
              <tr>
                <td class="dim nowrap">机缘</td>
                <td class="num" colspan="3">
                  {{ fortuneText(previewOf(sect.id)?.fortuneOptions) }}
                  <span class="dim">（每次 {{ fmtPercent(previewOf(sect.id)?.fortuneChance || 0) }}）</span>
                </td>
              </tr>
              <tr v-if="sect.extra">
                <td class="dim nowrap">额外判定</td>
                <td class="num" colspan="3">{{ fmtPercent(sect.extra.chance) }} 获得{{ resourceName(sect.extra.resource) }} {{ sect.extra.min }}～{{ sect.extra.max }}，可与机缘叠加</td>
              </tr>
              <tr v-if="Object.keys(previewOf(sect.id)?.sample || {}).length">
                <td class="dim nowrap">本世样品</td>
                <td class="num" colspan="3">{{ costText(previewOf(sect.id).sample) }} <span class="dim">（仓位足够时发放）</span></td>
              </tr>
            </tbody>
          </table>
          <div class="diplomacy-actions">
            <button
              class="btn primary"
              :disabled="!previewOf(sect.id)?.unlocked || !previewOf(sect.id)?.warrantEnough || !previewOf(sect.id)?.affordable || !previewOf(sect.id)?.hasRoom"
              @click="trade(sect.id)"
            >
              互市
            </button>
            <button class="btn" :disabled="!previewOf(sect.id)?.unlocked" @click="actions.diplomacyBatch(sect.id, 10)">互市×10</button>
            <button class="btn" :disabled="!previewOf(sect.id)?.unlocked" @click="actions.diplomacyBatch(sect.id, 'max')">尽量互市（最多100）</button>
            <span v-if="!previewOf(sect.id)?.unlocked" class="dim small">需{{ REALMS[sect.realm || 3].name }}</span>
            <span v-if="!previewOf(sect.id)?.warrantEnough" class="bad small">信符不足</span>
            <span v-else-if="!previewOf(sect.id)?.affordable" class="bad small">材料不足</span>
            <span v-else-if="!previewOf(sect.id)?.hasRoom" class="bad small">仓储已满</span>
            <span v-else-if="!previewOf(sect.id)?.fixedRoom" class="warn small">基础回报满仓，可能仅消耗材料</span>
            <span v-else-if="previewOf(sect.id)?.overflow" class="warn small">部分回报超出仓容，超出部分不入库</span>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.diplomacy-sect {
  padding: 12px 0;
  border-top: 1px solid var(--line-soft);
}
.diplomacy-sect:first-of-type {
  border-top: none;
}
.diplomacy-head {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px 12px;
  margin-bottom: 6px;
}
.diplomacy-description { min-width: 0; line-height: 1.6; }
.diplomacy-auto { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 12px; padding-bottom: 10px; }
.diplomacy-auto label { display: inline-flex; align-items: center; gap: 6px; }
.diplomacy-auto input.qty { width: 7em; }
.diplomacy-auto p { flex-basis: 100%; margin: 0; line-height: 1.6; }
.diplomacy-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
  margin-top: 6px;
}
@container content (max-width: 480px) {
  .diplomacy-sect tr { display: grid; grid-template-columns: 4em minmax(0, 1fr); }
  .diplomacy-description { flex-basis: 100%; }
}
</style>
