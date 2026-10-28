<script setup>
import HoverTip from '@/components/HoverTip.vue'
/**
 * D7 香火页：香火 → 愿力 → 道心，本世仪轨与永久道心修持。
 * 只做展示与动作入口；报价、门槛与结算都在 systems/faith.js。
 */
import { computed, ref } from 'vue'
import { state, actions } from '@/game/store'
import { fmt, fmtPercent, fmtCost } from '@/game/format'
import { ZERO, money, moneyAvailable, moneyMax, moneyToNumber } from '@/game/decimal'
import { RITUALS, CULTIVATION, FAITH_UPGRADE_MAP, DAO_HEART_TIER_THRESHOLDS } from '@/data/faith'
import { UPGRADE_MAP } from '@/data/upgrades'
import { RESOURCE_MAP } from '@/data/resources'
import { CONFIG } from '@/data/config'
import {
  canAfford, canAttest, canCondense, daoHeartAttuneFactor, daoHeartGuardFactor, daoHeartTier,
  faithNeedsMet, faithNeedsText, faithQuote, faithRatioBonus,
  faithStorageRatio, isCostRevealed, isTreasureForged, isUpgradeUnlocked, learned, refineCost,
  totalDaoHeart, treasureLevel, treasureMult, vowGainFactor,
} from '@/game/engine'

const condenseDraft = ref('')
const attestDraft = ref('')
const quote = computed(() => faithQuote(state))
const reserve = computed(() => money(state.settings.craftReserves?.faith ?? ZERO))
const faithAvailable = computed(() => moneyAvailable(state.resources.faith ?? ZERO, reserve.value))
const vowBalance = computed(() => state.resources.vow ?? ZERO)
const daoHeartBalance = computed(() => state.resources.daoHeart ?? ZERO)
const daoHeartTotal = computed(() => totalDaoHeart(state))
const condenseReady = computed(() => canCondense(state))
const attestReady = computed(() => canAttest(state))
/** 道心阶梯：累计证心定级，每级证心所得 +10%、护持上限 +2 个百分点；跨轮回保留。 */
const daoTier = computed(() => daoHeartTier(state))
const daoTierNext = computed(() => DAO_HEART_TIER_THRESHOLDS[daoTier.value] ?? null)
const daoTierFactor = computed(() => daoHeartAttuneFactor(state))
/** 道心护持：按道心余额被动降低突破失败后的身死概率，由《道心长明》开启，存量生效、不消耗。 */
const daoGuard = computed(() => daoHeartGuardFactor(state))
const illuminationLearned = computed(() => learned(state, 'daoHeartIllumination'))
/** 香火产出汇总只用于显示：大乘愿典走中央研究效果，仪轨走本世等级，两者不重复结算。 */
const scriptureBonus = computed(() => (learned(state, 'greatVowScripture') ? 1.2 : 0))

function fillCondense(frac) {
  condenseDraft.value = faithAvailable.value.times(frac).toString()
}
function fillAttest(frac) {
  attestDraft.value = moneyMax(ZERO, vowBalance.value.times(frac)).toString()
}
function doCondense() {
  if (actions.condenseVow(condenseDraft.value || '0')) condenseDraft.value = ''
}
function doAttest() {
  if (actions.attestDaoHeart(attestDraft.value || '0')) attestDraft.value = ''
}

/** 完整费用：一次性研究可能同时收香火/愿力/灵机/符箓/灵石，不能只列三种。 */
function costText(cost) {
  return Object.entries(cost || {})
    .map(([id, amount]) => (RESOURCE_MAP[id]?.name || id) + ' ' + fmtCost(amount))
    .join(' + ')
}
function missingText(missing) {
  return missing && missing.length ? '需' + missing.join('、') : ''
}

/** 一次性条目：凝愿法/聚愿鼎走普通研究，其余走香火专属购买；未露出的新条目先不展示。 */
const oneTime = computed(() => {
  const rows = Object.values(FAITH_UPGRADE_MAP).map(meta => {
    const owned = learned(state, meta.id)
    const missing = faithNeedsMet(state, meta.needs) ? [] : faithNeedsText(state, meta.needs)
    return {
      meta, owned, cost: meta.cost, action: () => actions.buyFaithUpgrade(meta.id),
      missing, reveal: owned || isCostRevealed(state, meta.cost),
    }
  })
  for (const id of ['vowPower', 'vowCauldron']) {
    const meta = UPGRADE_MAP[id]
    if (!meta) continue
    const owned = learned(state, id)
    const missing = isUpgradeUnlocked(state, meta) ? [] : faithNeedsText(state, meta.needs)
    rows.push({
      meta, owned, cost: meta.cost, action: () => actions.research(id),
      missing, reveal: owned || isCostRevealed(state, meta.cost),
    })
  }
  return rows
    .filter(row => row.owned || (row.reveal && row.missing.length === 0))
    .map(row => {
      const row2 = {
        ...row,
        affordable: canAfford(state, row.cost || {}),
        locked: row.missing.length > 0,
        costText: costText(row.cost),
      }
      if (row.meta.id === 'vowCauldron' && row.owned) {
        const cost = refineCost(state, 'vowCauldron')
        row2.treasure = {
          level: treasureLevel(state, 'vowCauldron'),
          mult: treasureMult(state, row.meta),
          nextMult: treasureMult(state, row.meta) + CONFIG.TREASURE_REFINE_STEP,
          costText: costText(cost),
          canRefine: isTreasureForged(state, 'vowCauldron') && !!cost && canAfford(state, cost),
        }
      }
      return row2
    })
})

const ritualRows = computed(() => RITUALS.map(meta => {
  const info = quote.value.rituals[meta.id]
  const missing = faithNeedsMet(state, meta.needs) ? [] : faithNeedsText(state, meta.needs)
  return {
    meta, level: info.level, cap: info.cap, cost: info.cost,
    affordable: canAfford(state, { vow: info.cost }), missing,
    ready: missing.length === 0,
    reveal: info.level > 0 || isCostRevealed(state, { vow: info.cost }),
  }
}).filter(row => row.level > 0 || (row.reveal && row.ready)))

const cultivationRows = computed(() => CULTIVATION.map(meta => {
  const info = quote.value.cultivation[meta.id]
  const missing = faithNeedsMet(state, meta.needs) ? [] : faithNeedsText(state, meta.needs)
  return {
    meta, level: info.level, cost: info.cost,
    affordable: canAfford(state, { daoHeart: info.cost }), missing,
    ready: missing.length === 0,
    reveal: info.level > 0 || isCostRevealed(state, { daoHeart: info.cost }),
  }
}).filter(row => row.level > 0 || (row.reveal && row.ready)))
</script>

<template>
  <div class="faith-panel activity-panel">
    <div v-if="state.samsara.automation" class="box">
      <div class="box-head"><HoverTip label="仙途开启"><template #tip>以道心发愿，永久开放仙途商店道果区。</template></HoverTip></div>
      <div class="box-body"><button class="btn" :disabled="state.samsara.shopOpen || !canAfford(state, { daoHeart: 1 })" @click="actions.samsara('openDaoShop')">{{ state.samsara.shopOpen ? '已永久开启' : '开启 · 道心1' }}</button></div>
    </div>
    <div class="box faith-overview">
      <div class="box-head"><HoverTip label="香火修持"><template #tip>香火 → 愿力 → 道心。愿力随本世清空；道心与永久修持跨轮回保留。</template></HoverTip></div>
      <div class="box-body">

        <div class="faith-balances">
          <div class="faith-balance">
            <HoverTip label="香火" description="本世余额，凝愿后减少" />
            <b>{{ fmt(state.resources.faith || ZERO) }}</b>

          </div>
          <div v-if="condenseReady || vowBalance.gt(0)" class="faith-balance">
            <HoverTip label="愿力" description="本世积累，转世／飞升清空" />
            <b>{{ fmt(vowBalance) }}</b>

          </div>
          <div v-if="attestReady || daoHeartBalance.gt(0) || daoHeartTotal.gt(0) || cultivationRows.some(row => row.level > 0)" class="faith-balance">
            <HoverTip label="道心" description="跨轮回保留" />
            <b>{{ fmt(daoHeartBalance) }}</b>
            <span class="small dim">累计 {{ fmt(daoHeartTotal) }}</span>
          </div>
        </div>
        <p class="small dim faith-note">
          香火保留量 {{ fmt(reserve) }}；香火产出加成 +{{ fmtPercent(faithRatioBonus(state) + scriptureBonus) }}（仪轨 +{{ fmtPercent(faithRatioBonus(state)) }}、大乘愿典 +{{ fmtPercent(scriptureBonus) }}），仓容加成 +{{ fmtPercent(faithStorageRatio(state)) }}。
        </p>
      </div>
    </div>

    <div v-if="condenseReady || attestReady" class="faith-convert">
      <div v-if="condenseReady" class="box faith-card">
        <div class="box-head"><HoverTip label="凝愿"><template #tip>香火按当前《凝愿真解》等级转换为愿力；当前增益 +{{ fmtPercent(moneyToNumber(vowGainFactor(state))) }}。</template></HoverTip></div>
        <div class="box-body">

          <div class="btn-row faith-actions">
            <input v-model="condenseDraft" class="qty" inputmode="decimal" aria-label="凝愿投入香火" placeholder="投入香火">
            <button class="btn" :disabled="!condenseReady" @click="fillCondense(0.25)">25%</button>
            <button class="btn" :disabled="!condenseReady" @click="fillCondense(0.5)">50%</button>
            <button class="btn" :disabled="!condenseReady" @click="fillCondense(1)">全部</button>
            <button class="btn primary" :disabled="!condenseReady" @click="doCondense">凝愿</button>
          </div>
        </div>
      </div>

      <div v-if="attestReady" class="box faith-card">
        <div class="box-head"><HoverTip label="证心"><template #tip>愿力按 10000 : 1 证为道心，再乘道心阶梯加成；只扣当前余额，不重置宗门与仪轨。</template></HoverTip></div>
        <div class="box-body">

          <div class="btn-row faith-actions">
            <input v-model="attestDraft" class="qty" inputmode="decimal" aria-label="证心投入愿力" placeholder="投入愿力">
            <button class="btn" :disabled="!attestReady" @click="fillAttest(0.25)">25%</button>
            <button class="btn" :disabled="!attestReady" @click="fillAttest(0.5)">50%</button>
            <button class="btn" :disabled="!attestReady" @click="fillAttest(1)">全部</button>
            <button class="btn primary" :disabled="!attestReady" @click="doAttest">证心</button>
          </div>
          <p class="small dim faith-note">
            <HoverTip label="道心阶梯" description="以累计证心定级（跨轮回保留、不消耗）：每级证心所得 +10%，护持上限 +2 个百分点。" /> 第 {{ daoTier }}/{{ DAO_HEART_TIER_THRESHOLDS.length }} 级，证心所得 ×{{ daoTierFactor.toFixed(1) }}<template v-if="daoTierNext !== null">；下一级需累计道心 {{ fmt(money(daoTierNext)) }}</template><template v-else>；已至最高级</template>。<template v-if="illuminationLearned && daoGuard > 0">道心护持：突破失败后身死概率 −{{ fmtPercent(daoGuard) }}（余额生效，不消耗）。</template><template v-else-if="illuminationLearned">道心护持已开启，余额生效、不消耗。</template><template v-else>研究《道心长明》后，道心余额将护持道体、降低突破失败后的身死概率。</template>
          </p>
        </div>
      </div>
    </div>

    <div v-if="ritualRows.length" class="box faith-card">
      <div class="box-head">本世仪轨</div>
      <div class="box-body">
        <div v-for="row in ritualRows" :key="row.meta.id" class="small faith-entry">
          <div class="faith-entry-head"><HoverTip :label="row.meta.name" :description="row.meta.desc || row.meta.effectDesc" /> {{ row.level }}/{{ row.cap }}</div>
          <div class="btn-row faith-actions">
            <span class="small">下一级 {{ fmt(row.cost) }} 愿力</span>
            <button class="btn" :disabled="row.level >= row.cap || !row.affordable || !row.ready" @click="actions.buyRitual(row.meta.id)">升级</button>
            <span v-if="row.missing.length" class="small bad">{{ missingText(row.missing) }}</span>
          </div>
        </div>
      </div>
    </div>

    <div v-if="cultivationRows.length" class="box faith-card">
      <div class="box-head">道心修持</div>
      <div class="box-body">
        <div v-for="row in cultivationRows" :key="row.meta.id" class="small faith-entry">
          <div class="faith-entry-head"><HoverTip :label="row.meta.name" :description="row.meta.desc || row.meta.effectDesc" /> {{ row.level }}/{{ row.meta.max }}</div>
          <div class="btn-row faith-actions">
            <span class="small">下一级 {{ fmt(row.cost) }} 道心</span>
            <button class="btn" :disabled="row.level >= row.meta.max || !row.affordable || !row.ready" @click="actions.buyCultivation(row.meta.id)">升级</button>
            <span v-if="row.missing.length" class="small bad">{{ missingText(row.missing) }}</span>
          </div>
        </div>
      </div>
    </div>

    <div v-if="oneTime.length" class="box faith-card">
      <div class="box-head">护道与法器</div>
      <div class="box-body">
        <div v-for="row in oneTime" :key="row.meta.id" class="small faith-entry">
          <div class="faith-entry-head">
            <HoverTip :label="row.meta.name" :description="row.meta.desc || row.meta.effectDesc" />
            <span v-if="row.owned" class="good">已掌握</span>
          </div>

          <template v-if="row.owned && row.treasure">
            <div class="small dim faith-note">
              祭炼 {{ row.treasure.level }} 级 · 当前效果 ×{{ row.treasure.mult.toFixed(2) }} → 下级 ×{{ row.treasure.nextMult.toFixed(2) }}
            </div>
            <div class="btn-row faith-actions">
              <span class="small">下级祭炼 {{ row.treasure.costText }}</span>
              <button class="btn" :disabled="!row.treasure.canRefine" @click="actions.refineTreasure('vowCauldron')">祭炼</button>
            </div>
          </template>

          <div v-else-if="!row.owned" class="btn-row faith-actions">
            <span class="small">费用 {{ row.costText }}</span>
            <button class="btn" :disabled="!row.affordable || row.locked" @click="row.action()">
              {{ row.meta.id === 'vowPower' || row.meta.id === 'vowCauldron' ? '参悟' : '修持' }}
            </button>
            <span v-if="row.locked" class="small bad">{{ missingText(row.missing) }}</span>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.faith-panel {
  display: flex;
  flex-direction: column;
  gap: 0;
  min-width: 0;
}
.faith-balances {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 20px;
  margin: 4px 0 8px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--line-soft);
}
.faith-balance {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: baseline;
  flex: 1 1 130px;
  gap: 2px 10px;
  min-width: 0;
  padding: 2px 0;
}
.faith-balance .k { font-size: 13px; color: var(--dim); }
.faith-balance b { font-size: 15px; font-weight: 500; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.faith-balance > .small { grid-column: 1 / -1; }
.faith-convert {
  display: block;
  margin-bottom: 14px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--line-soft);
}
.faith-convert > .faith-card { display: grid; grid-template-columns: 5em minmax(0, 1fr); gap: 4px 12px; }
.faith-convert .box-head { padding-top: 4px; }
.faith-card { min-width: 0; }
.faith-entry { display: grid; grid-template-columns: 8em minmax(0, 1fr); align-items: baseline; gap: 2px 14px; padding: 8px 0; border-top: 1px solid var(--line-soft); min-width: 0; }
.faith-entry:first-of-type { border-top: 0; }
.faith-entry-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 8px; }
.faith-entry > .faith-note, .faith-entry > .faith-actions { grid-column: 2; }
.faith-actions { padding: 4px 0; }
.faith-note { margin: 2px 0; line-height: 1.6; overflow-wrap: anywhere; }
.faith-panel :deep(.btn-row) {
  flex-wrap: wrap;
  white-space: normal;
  gap: 6px 10px;
}
.faith-panel :deep(input.qty) {
  width: min(9em, 100%);
  min-width: 0;
}
.faith-panel :deep(.btn) { min-height: 28px; }
.faith-panel :deep(.btn:focus-visible) { outline: 2px solid var(--link); outline-offset: 2px; }
@container content (max-width: 480px) {
  .faith-entry, .faith-convert > .faith-card { grid-template-columns: 1fr; }
  .faith-entry > .faith-note, .faith-entry > .faith-actions { grid-column: 1; }
  .faith-panel :deep(.btn) { min-height: 32px; }
}
</style>
