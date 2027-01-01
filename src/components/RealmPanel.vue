<script setup>
import { SECT_STORY } from '@/data/narrative'
import { computed, reactive, ref, watch } from 'vue'
import { state, derived, view, actions, highlightCost, clearHighlight } from '@/game/store'
import { REALMS, ASCEND_REALM_INDEX, REINCARNATE_REALM_INDEX, realmProductionBase } from '@/data/realms'
import { DAO_HEART_DIVISOR } from '@/data/faith'
import { breakthroughPreview, canAfford, realmProductionMultiplier, permanentMultipliers, baseKarmaForPopulation, canAttest, bookPurchaseInfo } from '@/game/engine'
import { fmt, fmtAmount, fmtCost, fmtInt, fmtPercent } from '@/game/format'
import { ZERO, money, moneyToNumber } from '@/game/decimal'
import { enough as enoughOf } from '@/game/pricing'
import { aidExtraText } from '@/game/effectsText'
import { resourceName } from '@/data/resources'
import { CONFIG } from '@/data/config'
import HoverTip from './HoverTip.vue'
import CostRows from './CostRows.vue'
import ChallengePanel from './ChallengePanel.vue'
import { daoReward, daoContributions, discipleSpeed } from '@/data/samsara'

const next = computed(() => REALMS[state.realm + 1] || null)
const aids = reactive({})
watch(() => state.realm, () => {
  for (const id of Object.keys(aids)) delete aids[id]
}, { flush: 'sync' })
const preview = computed(() => breakthroughPreview(state, derived, aids))
const cost = computed(() => next.value ? preview.value.cost : null)

/** 破境后的口粮倍率：口粮随境界倍率上涨，破境既升产能也升成本（§5.4） */
const ratio = computed(() => {
  const now = realmProductionBase(REALMS[state.realm]?.mult ?? 1)
  const after = next.value ? realmProductionBase(next.value.mult) : now
  return now > 0 ? after / now : 1
})
/** 当前每名弟子每秒吃多少灵气（含境界倍率与减耗，取实际值）；金额 ÷ 人数，全程 Decimal */
const perPersonUpkeep = computed(() =>
  state.disciples.total > 0
    ? money(derived.upkeep).div(state.disciples.total)
    : money(derived.discipleUpkeep ?? ZERO),
)
/** 破境后的每人口粮与涨幅（涨跌是有界比例，转 Number 后再格式化） */
const upkeepAfter = computed(() => perPersonUpkeep.value.times(ratio.value))
const upkeepRise = computed(() => fmtPercent(ratio.value - 1))
/** 破境后的有效生产倍率之比：含万民归心，口粮使用削减后的基础生产倍率。 */
const productionRatio = computed(() => {
  const nowMult = derived.realmProductionMult || 1
  const afterMult = next.value ? realmProductionMultiplier(state, next.value.mult) : nowMult
  return nowMult > 0 ? afterMult / nowMult : 1
})
/** 当前勾选护道的材料加成合计（预览 chance 已含）。 */
const selectedAidBonus = computed(() =>
  preview.value.availableAids.reduce((sum, aid) => sum + (aids[aid.id] ? aid.bonus : 0), 0),
)
/** 仙缘仓储加成：倍率减 1 留在 Decimal 域，转百分比前才转 Number */
const karmaStorageBonus = computed(() => moneyToNumber(derived.karmaStorageMult.minus(1)))
const affordable = computed(() => (cost.value ? canAfford(state, cost.value) : false))
const baseKarma = computed(() => baseKarmaForPopulation(state.disciples.total))
const firstKarmaPopulation = CONFIG.KARMA_DISCIPLE_THRESHOLD + 1
const gain = computed(() => view.ascendGain.value)
const gainText = computed(() => fmtAmount(gain.value))
const daoGain = computed(() => daoReward(state))
const contributionPage = ref(0)
const contributions = computed(() => daoContributions(state))
const contributionPages = computed(() => Math.max(1, Math.ceil(contributions.value.length / 30)))
const contributionRows = computed(() => contributions.value.slice(Math.min(contributionPage.value, contributionPages.value - 1) * 30, (Math.min(contributionPage.value, contributionPages.value - 1) + 1) * 30))
/** 飞升结算预览：与 daoReward/daoContributions 共用同一份纯计算，不改变状态。 */
const daoPreview = computed(() => {
  const rows = contributions.value
  const totalBase = rows.reduce((n, row) => n + row.base, 0)
  const totalEffective = rows.reduce((n, row) => n + row.effective, 0)
  const totalWeighted = rows.reduce((n, row) => n.plus(row.weighted), ZERO)
  const cultivationReward = daoGain.value.minus(1)
  const shareOf = weighted => totalWeighted.gt(0) ? weighted.div(totalWeighted).toNumber() : 0
  const realmMap = new Map()
  for (const row of rows) {
    const entry = realmMap.get(row.realm) || { realm: row.realm, name: REALMS[row.realm]?.name || `第${row.realm}境`, count: 0, base: 0, effective: 0, weighted: ZERO }
    entry.count += 1
    entry.base += row.base
    entry.effective += row.effective
    entry.weighted = entry.weighted.plus(row.weighted)
    realmMap.set(row.realm, entry)
  }
  const realms = [...realmMap.values()].sort((a, b) => b.realm - a.realm).map(entry => ({
    ...entry,
    baseShare: totalBase > 0 ? entry.base / totalBase : 0,
    weightedShare: shareOf(entry.weighted),
    bonus: totalWeighted.gt(0) ? cultivationReward.times(entry.weighted).div(totalWeighted) : ZERO,
  }))
  const top = [...rows].sort((a, b) => b.weighted.comparedTo(a.weighted) || a.id - b.id).slice(0, 8)
  return { rows, realms, top, totalBase, totalEffective, totalWeighted, cultivationReward }
})
const daoBooks = computed(() => Array.from({ length: 10 }, (_, i) => bookPurchaseInfo(state, i + 1)))
const bookUnlockedCount = computed(() => daoBooks.value.filter(book => state.samsara.heritage?.first?.[book.realm]).length)
const bookOwnedCount = computed(() => daoBooks.value.filter(book => book.owned).length)
const canAscend = computed(() => view.canAscend.value)
const reincarnateGain = computed(() => view.reincarnateGain.value)
const reincarnateGainText = computed(() => fmtAmount(reincarnateGain.value))
const canReincarnate = computed(() => view.canReincarnate.value)
const reincarnationEffects = computed(() => ({
  before: permanentMultipliers(state),
  after: permanentMultipliers(state, money(state.karma).plus(reincarnateGain.value)),
}))
const unusedDaoHeart = computed(() => canAttest(state) && money(state.resources.vow).gte(DAO_HEART_DIVISOR))
const karmaEffectText = value => '+' + fmtPercent(moneyToNumber(value.minus(1)), 2)
/** 身死结算的仙缘也是金额 */
const deathKarmaText = computed(() => fmtAmount(preview.value.deathKarma))

/** 飞升的唯一条件是渡劫期（转世不是门槛，只是常见路线） */
const ascendRealmOk = computed(() => state.realm >= ASCEND_REALM_INDEX)

function ascend() {
  const ok = window.confirm(
    `${SECT_STORY.ascension}\n\n飞升归来会重置资源、弟子、建筑、修真、技艺·法宝与境界，并获得 ${gainText.value} 点仙缘与 ${fmtAmount(daoGain.value)} 颗道果（基础 1 颗 + 培养 ${fmtAmount(daoPreview.value.cultivationReward)} 颗，都是永久的）。道果按当前在宗弟子的本世境界进度贡献 × 同心度结算，离册者不参与。本世香火 ${fmt(state.resources.faith || ZERO)}、愿力 ${fmt(state.resources.vow || ZERO)} 与本世仪轨会清空；道心与永久修持保留，不会自动证心。首颗道果解锁自动炼制、配方优先与材料保留。确定吗？`,
  )
  if (ok) actions.ascend()
}

/**
 * 转世：化神期起可做，清空范围与飞升**完全一样**（连修真/技艺·法宝也不保留），
 * 只结算仙缘；按重开前在宗弟子人数及仙缘加成计算。
 */
function reincarnate() {
  const ok = window.confirm(
    `转世会重置资源、弟子、建筑、修真、技艺·法宝与境界（与飞升相同），并获得 ${reincarnateGainText.value} 点仙缘。本世香火 ${fmt(state.resources.faith || ZERO)}、愿力 ${fmt(state.resources.vow || ZERO)} 与本世仪轨会清空；道心与永久修持保留，不会自动证心。\n继续修到渡劫期可选择飞升：道果 = 基础 1 颗 + 0.20 × √（在宗弟子本世境界进度贡献 × 同心度之和），个人只分培养部分；仙缘仍按届时在宗人数及加成结算。确定转世吗？`,
  )
  if (ok) actions.reincarnate()
}
</script>

<template>
  <div class="box">
    <div class="box-head">
      <HoverTip label="修行境界"><template #tip>
          <p>{{ REALMS[state.realm].desc }}</p>
          <p>当前宗门境界提供全局产出倍率，口粮也随倍率增加。化神期起可转世，渡劫期可飞升。</p>
          <p>前{{ CONFIG.POPULATION_UPKEEP_FREE }}名弟子按基础口粮供养，此后规模越大，全体口粮越高，最多增至{{ 1 + CONFIG.POPULATION_UPKEEP_EXTRA_CAP }}倍；当前规模额外口粮 +{{ Math.round(((derived.populationUpkeepMult || 1) - 1) * 1000) / 10 }}%。灵气明细可查看额外开销。</p>
        </template></HoverTip>
    </div>
    <div class="box-body">
      <!-- 境界阶梯：已达（灰）/ 当前（黑）/ 未达（淡）。两个里程碑写在头顶的提示里 -->
      <div class="realm-track">
        <template v-for="(r, i) in REALMS" :key="r.name">
          <span :class="{ done: i < state.realm, now: i === state.realm, faint: i > state.realm }">{{
            r.name
          }}</span>
          <span v-if="i < REALMS.length - 1" class="faint">→</span>
        </template>
      </div>

      <table class="grid realm-summary">
        <tbody>
          <tr>
            <td class="dim nowrap">当前境界</td>
            <td class="num good">{{ view.realmName.value }}</td>
            <td class="dim nowrap">境界倍率</td>
            <td class="num">×{{ derived.realmProductionMult.toFixed(2) }}</td>
            <td class="dim nowrap">本世灵机</td>
            <td class="num">{{ fmtAmount(state.stats.lifeInsight ?? ZERO) }}</td>
          </tr>
          <tr>
            <td class="dim nowrap">仙缘</td>
            <td class="num">
              <HoverTip :width="320">
                <span>{{ fmtAmount(state.karma) }} <span class="dim">×{{ derived.karmaMult.toFixed(2) }}</span></span>
                <template #heading>仙缘<span class="tip-right">永久加成</span></template>
                <template #tip>
                  <div class="tip-desc">转世与飞升时，从第 {{ firstKarmaPopulation }} 名在宗弟子起，每人贡献 1 点基础仙缘。空房和历史人数峰值不计入。</div>
                  <div class="tip-section">仙缘加成 · 道树与燃缘另计</div>
                  <div class="tip-desc">余额与累计修持投入的前 {{ fmtAmount(CONFIG.KARMA_SPENT_PRODUCTION_CAP) }} 点合计提供基础产出加成。仓储只计余额。</div>
                  <div class="tip-row">
                    <span class="k">每点</span><span class="v good">全局产出 +{{ fmtPercent(CONFIG.KARMA_BONUS_PER_POINT) }}</span>
                  </div>
                  <div class="tip-row">
                    <span class="k">软上限</span>
                    <span class="v">
                      +{{ fmtPercent(CONFIG.KARMA_BONUS_CAP) }}（
                      {{ Math.round(CONFIG.KARMA_BONUS_CAP * 0.75 / CONFIG.KARMA_BONUS_PER_POINT) }}
                      点之后递减）
                    </span>
                  </div>
                  <div class="tip-row">
                    <span class="k">当前</span><span class="v">×{{ derived.karmaMult.toFixed(2) }}</span>
                  </div>
                  <div class="tip-section">仓储加成</div>
                  <div class="tip-row">
                    <span class="k">每点</span><span class="v good">适用资源有限容量 +{{ fmtPercent(CONFIG.KARMA_STORAGE_PER_POINT, 2) }}（信符除外）</span>
                  </div>
                  <div class="tip-row">
                    <span class="k">增长方式</span><span class="v">先线性后递减，渐近 +{{ fmtPercent(CONFIG.KARMA_STORAGE_CAP) }}；加工品无需仓容</span>
                  </div>
                  <div class="tip-row">
                    <span class="k">当前仓储</span><span class="v good">+{{ fmtPercent(karmaStorageBonus) }}</span>
                  </div>
                </template>
              </HoverTip>
            </td>
            <td class="dim nowrap">道果</td>
            <td class="num">
              <HoverTip :width="320">
                <span>{{ fmtAmount(state.dao ?? ZERO) }}</span>
                <template #heading>道果<span class="tip-right">只有飞升给</span></template>
                <template #tip>
                  <div class="tip-desc">{{ SECT_STORY.dao }}</div>
                  <p>用于仙途商店永久培养修持与高级猎场资格，余额不提高全局产出或仙缘结算。首颗道果的自动化永久保留。</p>
                </template>
              </HoverTip>
            </td>
            <td class="dim nowrap">破境折扣</td>
            <td class="num">{{ fmtPercent(derived.breakthroughDiscount) }}</td>
          </tr>
        </tbody>
      </table>

    </div>
  </div>

  <div class="box">
    <div class="box-head">
      <HoverTip label="破境"><template #tip>
          <p>辅助方案可叠加，须备齐整组材料，费用另加于基础材料，换境后需重新选择。每次尝试均消耗全部投料，失败不退回。</p>
          <p v-if="!preview.tribulation">失败无额外惩罚，不损失修为。</p>
          <p v-else>突破失败后：身死 {{ fmtPercent(preview.deathOnFailure) }}、退境 {{ fmtPercent(preview.regressionOnFailure) }}、保境 {{ fmtPercent(preview.holdOnFailure) }}（合计 100%，以本次突破失败为前提；单次总风险见下方概率）。身死清空范围同转世，保留已有仙缘、燃缘、道果、道心、永久修持、成就与累计统计；本次仙缘保留 {{ fmtPercent(preview.deathKeepRatio) }}，不结道果。存活则另扣突破所用库存材料的 2%，全局产出降低 5% 持续 120 秒（重复失败只刷新时间）。</p>
        </template></HoverTip><span class="hint">{{ next ? '下一境：' + next.name : '已至此界尽头' }}</span>
    </div>
    <div class="box-body">
      <template v-if="next">
        <div style="padding: 6px 0">
          {{ preview.tribulation ? '渡劫成功率' : '突破成功率' }}
          <b class="good">{{ fmtPercent(preview.chance) }}</b>
          <span class="dim">（基础 {{ fmtPercent(preview.baseChance) }}，材料护道 +{{ fmtPercent(selectedAidBonus) }}，应劫正愿 +{{ fmtPercent(preview.vowBonus) }}，上限 {{ fmtPercent(preview.chanceCap) }}）</span>
        </div>
        <div class="small" style="display: flex; gap: 16px; flex-wrap: wrap; padding-bottom: 6px">
          <label v-for="aid in preview.availableAids" :key="aid.id">
            <input v-model="aids[aid.id]" type="checkbox">
            {{ aid.name }} +{{ fmtPercent(aid.bonus) }}{{ aidExtraText(aid) }}：
            <span v-for="(amount, res) in aid.cost" :key="res" :class="{ lack: !enoughOf(state, res, amount) }" style="margin-right: 6px">{{ resourceName(res) }} {{ fmtCost(amount) }}</span>
          </label>
        </div>
        <div v-if="preview.deathOnFailure" class="small bad" style="padding-bottom: 6px">
          本次总退境概率 {{ fmtPercent(preview.regressionRisk) }}，本次总身死概率 {{ fmtPercent(preview.deathRisk) }}，本次总保境概率 {{ fmtPercent(preview.holdRisk) }}。
          身死立即重开，本次仙缘保留 {{ fmtPercent(preview.deathKeepRatio) }}，获得 {{ deathKarmaText }} 点，不结道果。
        </div>
        <div style="padding: 4px 0">
          全局产出 ×{{ derived.realmProductionMult.toFixed(2) }} →
          <span class="good">×{{ realmProductionMultiplier(state, next.mult).toFixed(2) }}</span>
          <span class="dim">（生产 ×{{ productionRatio.toFixed(2) }}，口粮 ×{{ ratio.toFixed(2) }}）</span>
        </div>
        <table class="grid">
          <tbody>
            <tr @mouseenter="highlightCost(cost)" @mouseleave="clearHighlight()">
              <td class="dim nowrap">花费</td>
              <!-- 花费列只写需求值；明细按建筑（宗门）的排版放进悬停提示 -->
              <td class="cost realm-cost">
                <HoverTip :width="380">
                  <span class="cost-line">
                    <span
                      v-for="(amount, res) in cost"
                      :key="res"
                      :class="{ lack: !enoughOf(state, res, amount) }"
                    >
                      {{ resourceName(res) }} {{ fmtCost(amount) }}
                    </span>
                  </span>
                  <template #heading>
                    {{ next.name }}
                    <span class="tip-right">基础境界倍率 ×{{ realmProductionBase(next.mult).toFixed(2) }}</span>
                  </template>
                  <template #tip>
                    <div class="tip-desc">{{ next.desc }}</div>

                    <CostRows :cost="cost" />

                    <div class="tip-section">效果</div>
                    <div class="tip-row">
                      <span class="k">破境后</span>
                      <span class="v good">全局产出 ×{{ realmProductionMultiplier(state, next.mult).toFixed(2) }}</span>
                    </div>
                    <div class="tip-row">
                      <span class="k">现在</span>
                      <span class="v">全局产出 ×{{ derived.realmProductionMult.toFixed(2) }}</span>
                    </div>
                    <!-- 口粮随境界倍率上涨（§5.4）：破境是一次「产能升级」，也是一次「养人涨价」，
                         不写出来玩家会在破境那一刻突然发现灵气净额变负 -->
                    <div class="tip-row">
                      <span class="k">每人口粮</span>
                      <span class="v warn">
                        {{ perPersonUpkeep.toFixed(2) }}/秒 → {{ upkeepAfter.toFixed(2) }}/秒（↑{{
                          upkeepRise
                        }}）
                      </span>
                    </div>
                  </template>
                </HoverTip>
              </td>
              <td class="right">
                <button class="btn primary" :disabled="!affordable" @click="actions.breakthrough(aids)">
                  冲击 {{ next.name }}
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </template>
      <div v-else class="empty">已经达到渡劫期，可以选择飞升。</div>
    </div>
  </div>

  <div class="box">
    <div class="box-head">
      <HoverTip label="转世与飞升"><template #tip>
          <p>{{ SECT_STORY.ascension }}</p>
          <p>两者清空范围相同，都结算仙缘；飞升另结道果：基础 1 颗 + 0.20 × √(Σ 个人有效贡献)。个人基础贡献 = S[实际境界] − S[入宗境界] + 下一境权重 × 本境历史最高进度，重修不重复计算；有效贡献 = 基础贡献 × 当前同心度。仅计当前在宗弟子。转世并非飞升门槛。</p>
          <p>重置：资源、弟子、建筑、修真、技艺·法宝（含祭炼等级）、制作进度、境界。保留：成就、仙缘、燃缘、道果、道心与永久修持、累计统计与宗门纪事。</p>
        </template></HoverTip>
    </div>
    <div class="box-body">
      <table class="grid realm-summary">
        <tbody>
          <tr>
            <td class="dim nowrap">已转世</td>
            <td class="num">{{ state.stats.reincarnations }} 次</td>
            <td class="dim nowrap">已飞升</td>
            <td class="num">{{ state.stats.ascensions }} 次</td>
            <td class="dim nowrap">永久加成</td>
            <td class="num">
              仙缘 ×{{ derived.karmaMult.toFixed(2) }} <span class="dim">·</span> 培养 ×{{ fmt(discipleSpeed(state)) }}
              <span class="dim">·</span> 仓储 +{{ fmtPercent(karmaStorageBonus) }}
            </td>
          </tr>
        </tbody>
      </table>


      <div class="tip-row">
        <span class="k">在宗弟子 {{ fmtInt(state.disciples.total) }} / {{ fmtInt(derived.maxDisciples) }}</span>
        <span class="v" :class="baseKarma.isZero() ? 'dim' : 'good'">基础仙缘 {{ fmtAmount(baseKarma) }} 点</span>
      </div>
      <p class="small dim">
        结算时从第 {{ firstKarmaPopulation }} 名在宗弟子起，每人贡献 1 点基础仙缘。
        <template v-if="baseKarma.isZero()">
          <span v-if="derived.maxDisciples < firstKarmaPopulation">居所还差 {{ firstKarmaPopulation - derived.maxDisciples }} 个名额，扩建后招到 {{ firstKarmaPopulation }} 人即可获得首点仙缘。</span>
          <span v-else>再招 {{ firstKarmaPopulation - state.disciples.total }} 人可得首点仙缘。</span>
        </template>
        <template v-else-if="derived.maxDisciples > state.disciples.total">住满可得 {{ fmtAmount(baseKarmaForPopulation(derived.maxDisciples)) }} 点基础仙缘。</template>
      </p>
      <div class="box-sub">转世</div>
      <div class="tip-row">
        <span class="k">门槛</span>
        <span class="v" :class="canReincarnate ? 'good' : 'dim'">
          {{ canReincarnate ? '已达成' : '需修到 ' + REALMS[REINCARNATE_REALM_INDEX].name }}
        </span>
      </div>
      <div class="tip-row">
        <span class="k">可得仙缘</span>
        <span v-if="canReincarnate" class="v good">{{ reincarnateGainText }} 点</span>
        <span v-else class="v dim">待修到 {{ REALMS[REINCARNATE_REALM_INDEX].name }} 结算</span>
      </div>
      <div style="padding: 8px 0">
        <template v-if="canReincarnate">
          <div class="tip-row">
            <span class="k">仙缘产出加成</span>
            <span class="v">{{ karmaEffectText(reincarnationEffects.before.karmaMult) }} → {{ karmaEffectText(reincarnationEffects.after.karmaMult) }}</span>
          </div>
          <div class="tip-row">
            <HoverTip label="仙缘仓储加成" description="仓储加成仅作用于有上限资源，加工品不受仓容限制。包含道树、燃缘与因果田，仅比较永久加成；境界、建筑与研究需要重修，道心和永久修持保留。" />
            <span class="v">{{ karmaEffectText(reincarnationEffects.before.karmaStorageMult) }} → {{ karmaEffectText(reincarnationEffects.after.karmaStorageMult) }}</span>
          </div>
          <p v-if="unusedDaoHeart" class="small">已有愿力可证心；请先前往香火页处理。转世会清空愿力，不会自动证心。</p>
        </template>
        <button class="btn" :disabled="!canReincarnate" @click="reincarnate">转世</button>
      </div>

      <div class="box-sub">
        飞升
      </div>
      <div class="tip-row">
        <span class="k">境界</span>
        <span class="v" :class="ascendRealmOk ? 'good' : 'dim'">
          {{ ascendRealmOk ? '已达成' : '需修到 ' + REALMS[ASCEND_REALM_INDEX].name }}
        </span>
      </div>
      <div class="tip-row">
        <span class="k">可得</span>
        <!-- 渡劫期再展示飞升可得的仙缘与道果。 -->
        <span v-if="ascendRealmOk" class="v good">{{ gainText }} 点仙缘 + {{ fmtAmount(daoGain) }} 颗道果</span>
        <span v-else class="v dim">待修到 {{ REALMS[ASCEND_REALM_INDEX].name }} 结算</span>
      </div>
      <div style="padding: 8px 0">
        <button class="btn danger" :disabled="!canAscend" @click="ascend">飞升</button>
      </div>
    </div>
  </div>
  <div v-if="ascendRealmOk" class="box">
    <div class="box-head"><HoverTip label="本次飞升结算预览" description="只结算当前在宗成员：个人有效贡献 = 本世境界进度贡献 × 当前同心度；离册者仅留名录，出征和驻守中的在册成员照计。基础 1 颗另计，个人分摊只分培养部分。" /></div>
    <div class="box-body">
      <div class="tip-row">
        <span class="k">仙缘</span>
        <span class="v good">{{ gainText }} 点</span>
      </div>
      <div class="tip-row">
        <span class="k">道果</span>
        <span class="v good">{{ fmtAmount(daoGain) }} 颗（基础 {{ fmtAmount(1) }} + 培养 {{ fmtAmount(daoPreview.cultivationReward) }}）</span>
      </div>
      <div class="tip-row">
        <span class="k">贡献</span>
        <span class="v">加权前 {{ fmtAmount(daoPreview.totalBase) }} → 同心加权后 {{ fmtAmount(daoPreview.totalWeighted) }}</span>
      </div>
      <p class="small dim">培养道果 = 0.20 × √同心加权总量；个人分摊 = 培养道果 × 个人有效贡献 ÷ 加权总量（下列份额仅分培养部分）。飞升全额领取；普通转世不产生道果；挑战失败按合计道果（含基础 1 颗）的 25% 结算；主动重置为 0。已消费道果不影响本预览。</p>
      <div v-for="row in daoPreview.realms" :key="row.realm" class="small contribution-realm">
        <b>{{ row.name }}</b>（{{ row.count }} 人）：加权前 {{ fmtAmount(row.base) }}（{{ fmtPercent(row.baseShare) }}）→ 同心加权后 {{ fmtAmount(row.effective) }}（{{ fmtPercent(row.weightedShare) }}）· 培养道果 {{ fmtAmount(row.bonus) }}
      </div>
      <p v-if="daoPreview.rows.length === 0" class="small dim">当前没有弟子，只能得到基础道果。</p>
      <template v-if="daoPreview.top.length">
        <div class="box-sub">贡献靠前成员</div>
        <div class="contribution-list">
          <div v-for="row in daoPreview.top" :key="row.id" class="small contribution-row">
            <span>#{{ row.id }} {{ row.name }}</span>
            <span class="dim">基础 {{ fmtAmount(row.base) }} × 同心 {{ fmtPercent(row.loyalty) }} = {{ fmtAmount(row.effective) }}</span>
            <span class="num">培养 {{ fmtAmount(row.share) }}</span>
          </div>
        </div>
      </template>
      <p class="small">典籍资格：已满足 {{ bookUnlockedCount }} 篇（该境已有真实突破记录）；当前道果足够购买 {{ bookOwnedCount }} 篇。</p>
      <details class="small">
        <summary>全部在宗弟子贡献明细（{{ contributions.length }} 人）</summary>
        <div class="contribution-list">
          <div v-for="m in contributionRows" :key="m.id" class="small contribution-row">
            <span>#{{ m.id }} {{ m.name }}</span>
            <span class="dim">{{ REALMS[m.realm]?.name }} · 基础 {{ fmtAmount(m.base) }} × 同心 {{ fmtPercent(m.loyalty) }} = {{ fmtAmount(m.effective) }}</span>
            <span class="num">培养 {{ fmtAmount(m.share) }}</span>
          </div>
        </div>
        <div v-if="contributionPages > 1" class="btn-row"><button class="btn" :disabled="contributionPage <= 0" @click="contributionPage--">上一页</button><span>{{ Math.min(contributionPage, contributionPages - 1) + 1 }}/{{ contributionPages }}</span><button class="btn" :disabled="contributionPage >= contributionPages - 1" @click="contributionPage++">下一页</button></div>
      </details>
    </div>
  </div>
  <ChallengePanel />
</template>
<style scoped>
.realm-cost .cost-line { display: flex; flex-wrap: wrap; gap: 4px 10px; }
.realm-cost .cost-line > span { white-space: nowrap; }
.realm-cost .cost-line > span + span::before { content: none; }
.contribution-list { margin: 8px 0 12px; }
.contribution-row { display: grid; grid-template-columns: minmax(7em, auto) minmax(0, 1fr) auto; gap: 6px 12px; padding: 7px 0; border-bottom: 1px solid var(--line-soft); }
.contribution-realm { padding: 4px 0; border-bottom: 1px dashed var(--line-soft); }
.contribution-row > :last-child { text-align: right; }
@container content (max-width: 620px) {
  .realm-summary tr { display: grid; grid-template-columns: max-content minmax(0, 1fr); align-items: baseline; gap: 0 12px; }
  .realm-summary td { min-width: 0; }
  .realm-summary td:nth-child(even) { text-align: right; }
}
</style>
