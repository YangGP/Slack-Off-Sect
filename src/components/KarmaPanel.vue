<script setup>
import { SECT_STORY } from '@/data/narrative'
import HoverTip from '@/components/HoverTip.vue'
/**
 * 仙缘页：跨轮回保留的永久修持商店，仙缘计价。
 * 只做展示与动作入口；报价、门槛与扣费都在 systems/karmaShop.js。
 * 区分可用余额、累计投入和仍计入产出的部分。
 */
import { computed } from 'vue'
import { CONFIG } from '@/data/config'
import { retainedKarma } from '@/game/engine'
import { state, derived, actions } from '@/game/store'
import { fmt, fmtAmount, fmtFixed, fmtPercent } from '@/game/format'
import { ZERO, money, moneyGte } from '@/game/decimal'
import { KARMA_PERKS } from '@/data/karmaShop'
import { DAO_GROUPS, DAO_PERKS, DAO_TREE, DAO_PERK_MAP, daoContributions, energyDecayAtLevel } from '@/data/samsara'
import { REALMS } from '@/data/realms'
import { HERITAGE_TIERS } from '@/data/discipleProgression'
import { daoPerkCost, daoReward, daoLevel, daoTreeDepth, bookPurchaseInfo, burnPreview, perkLevel, hasRebuildPlan as hasPlan, memorialUnlocked } from '@/game/engine'
import { karmaNeedsMet, karmaNeedsText, karmaShopBonuses, perkCost, rebirthCount, permanentMultipliers, rebuildUnlocked } from '@/game/engine'

const balance = computed(() => money(state.karma ?? ZERO))
const totalSpent = computed(() => money(state.karmaProgression?.totalSpent ?? ZERO))
const rebirths = computed(() => rebirthCount(state))
const treeDepth = computed(() => daoTreeDepth(state))
const burnAfter = computed(() => burnPreview(state, derived))
const daoTreeIds = new Set(DAO_TREE.map(node => node.id))
const ordinaryDaoPerks = DAO_PERKS.filter(meta => !daoTreeIds.has(meta.id))
const daoRows = computed(() => ordinaryDaoPerks.map(meta => ({ meta, cost: daoPerkCost(state, meta.id), level: daoLevel(state, meta.id) })))
const daoGroups = computed(() => DAO_GROUPS.map(group => ({ ...group, rows: daoRows.value.filter(row => row.meta.group === group.id) })).filter(group => group.rows.length))
const perkGroup = id => ({ omenBell: '奇遇', openGates: '招募', travelPack: '起步', rosterUnsealed: '名录', wardSeal: '防灾', constructionLineage: '建设', artisanLegacy: '加工', powerCalibration: '供能', worldMaterialThrift: '小界', refinementInsight: '祭炼', archiveWorkflow: '知识' }[id] || '轮回与重建')
/** 当前/下一级的数值效果；静态 desc 保留完整规则与满级上限。 */
function levelEffect(meta, level) {
  const l = level
  switch (meta.id) {
    case 'energyRetention': return `灵能自然逸散相对减少 ${fmtPercent(1 - energyDecayAtLevel(l) / energyDecayAtLevel(0))}`
    case 'cultivation': return `自然修炼速度 ×${(1 + 0.20 * l).toFixed(2)}`
    case 'breakthrough': return `普通突破失败率相对减少 ${3 * l}%（保留系数 ${(1 - 0.03 * l).toFixed(2)}）`
    case 'loyalty': return `自然成长与主动培养 ×${(1 + 0.20 * l).toFixed(2)}`
    case 'accumulation': return `突破失败损失 ${20 - 2 * l}% 本境需求`
    case 'persistence': return `连续失败保底第 ${10 - l} 次尝试必成`
    case 'marrowRefine': return `洗髓清灵髓消耗 −${5 * l}%`
    case 'peacefulRecovery': return `新发生猎杀伤病时长 −${5 * l}%`
    case 'personalAidThrift': return `个人护道材料 −${5 * l}%`
    case 'measuredNurture': return `弟子持续灵气口粮 −${4 * l}%`
    case 'pillAssimilation': return `五种可补修为丹药效果 +${10 * l}%`
    case 'pillRetention': return `保留末份溢出药力的 ${10 * l}%（每人本境一笔，不累加）`
    case 'gradualPills': return '开放自动选丹，手动批量也可选'
    case 'pillHall': return '开放自动服丹与相应培养预算'
    case 'recruitment': return `稀有来客境界上限 +${l} 境（最高仍低宗门一境）`
    case 'invitationReserve': return `礼聘机会容量 +${l}`
    case 'insightRecruit': return `入宗天赋地、天权重 ×${(1 + 0.10 * l).toFixed(2)} 后归一`
    case 'rootGrace': return `入宗天、异、双灵根权重 ×${(1 + 0.10 * l).toFixed(2)} 后归一`
    default: return meta.desc
  }
}
const books = computed(() => Array.from({ length: 10 }, (_, i) => {
  const realm = i + 1
  return { ...bookPurchaseInfo(state, realm), realmName: REALMS[realm]?.name || `第${realm}境` }
}))
const bookUnlockedCount = computed(() => books.value.filter(book => book.unlocked).length)
const bookOwnedCount = computed(() => books.value.filter(book => book.owned).length)
function bookHint(book) {
  if (book.maxed) return '已满级'
  if (!book.unlocked) return !state.samsara?.shopOpen ? '道果区未开启' : '尚无真实首人记录'
  if (!book.owned) return `道果不足（需 ${fmtAmount(book.cost)}）`
  return `可升至 Lv.${book.level + 1}`
}
/** 飞升道果预览：展示的是当前阵容在“飞升成功”时的结算，不改变任何状态。 */
const ascensionPreview = computed(() => {
  const rows = daoContributions(state)
  const totalBase = rows.reduce((n, row) => n + row.base, 0)
  const totalEffective = rows.reduce((n, row) => n + row.effective, 0)
  const totalWeighted = rows.reduce((n, row) => n.plus(row.weighted), ZERO)
  const total = daoReward(state)
  const cultivationReward = total.minus(1)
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
  const top = [...rows].sort((a, b) => b.weighted.comparedTo(a.weighted) || a.id - b.id).slice(0, 8).map(row => ({
    ...row,
    shareRatio: shareOf(row.weighted),
  }))
  return { rows, top, realms, totalBase, totalEffective, totalWeighted, total, cultivationReward }
})
/** 当前生效的修持效果汇总（只看等级，与余额无关）。 */
const bonuses = computed(() => karmaShopBonuses(state))
/** 头部乘区读派生层：宿慧/因果田等已在 recompute 里并入。 */
const productionMult = computed(() => derived.karmaMult ?? 1)
const storageMult = computed(() => derived.karmaStorageMult ?? 1)
const canRebuild = computed(() => rebuildUnlocked(state))
const hasRebuildPlan = computed(() => hasPlan(state.rebuild))

const perkRows = computed(() => KARMA_PERKS.map(meta => {
  const level = state.karmaProgression?.levels?.[meta.id] | 0
  const cost = perkCost(state, meta.id)
  const missing = karmaNeedsMet(state, meta.needs) ? [] : karmaNeedsText(state, meta.needs)
  const after = permanentMultipliers(state, balance.value.gte(cost) ? balance.value.minus(cost) : ZERO,
    state.burnedKarma, derived.karmaRatio, money(bonuses.value.storageRatio).plus(meta.effect.storageRatio || 0),
    totalSpent.value.plus(cost))
  const freeAccess = meta.id === 'rosterUnsealed' && memorialUnlocked(state) && !level
  return {
    meta, level, cost, freeAccess,
    productionAfter: after.karmaMult,
    storageAfter: after.karmaStorageMult,
    affordable: moneyGte(balance.value, cost),
    ready: missing.length === 0,
    missing,
  }
}))

function missingText(missing) {
  return missing && missing.length ? '需' + missing.join('、') : ''
}
</script>

<template>
  <div class="karma-panel">
    <div class="box karma-overview">
      <div class="box-head"><HoverTip label="仙途商店 · 仙缘区"><template #tip>一世苦修留下的仙缘，可化作后来者脚下的路。可在此修持跨轮回保留的永久特权；
          累计修持投入的前 {{ fmtAmount(CONFIG.KARMA_SPENT_PRODUCTION_CAP) }} 点仍与余额合计提供基础产出加成。</template></HoverTip></div>
      <div class="box-body">

        <div class="karma-balances">
          <div class="karma-balance">
            <HoverTip label="仙缘余额" description="计入产出乘区" />
            <b>{{ fmtAmount(balance) }}</b>

          </div>
          <div class="karma-balance">
            <HoverTip label="燃缘" description="永久保留，不能消费。每点增加产出 0.2%、有限仓储 0.01%，软上限分别为 50% 和 25%。" />
            <b>{{ fmtAmount(state.burnedKarma) }}</b>
          </div>
          <div class="karma-balance">
            <HoverTip label="已修持投入" description="跨世累计，已花费的仙缘不能再次消费或燃烧。" />
            <b>{{ fmtAmount(totalSpent) }}</b>

          </div>
          <div class="karma-balance">
            <HoverTip label="轮迴" description="转世 + 飞升次数" />
            <b>{{ rebirths }}</b>

          </div>
        </div>
        <p class="small karma-warn">已投入的仙缘中，{{ fmtAmount(retainedKarma(totalSpent)) }} / {{ fmtAmount(CONFIG.KARMA_SPENT_PRODUCTION_CAP) }} 点仍计入基础产出。投入不增加仓储，也不受道树放大。</p>
        <p class="small dim karma-note">
          当前产出 ×{{ fmt(productionMult) }}（仙缘乘区），有限仓储 ×{{ fmt(storageMult) }}；
          离线上限 +{{ bonuses.offlineHours }} 小时、建筑造价 −{{ fmtPercent(bonuses.buildingDiscount) }}、
          仙缘独立结算 +{{ fmtPercent(bonuses.insightBonus) }}、仙缘所得同层加成 +{{ fmtPercent(bonuses.ascendBonus) }}、身死保留 {{ fmtPercent(0.5 + bonuses.deathKeepBonus) }}。
        </p>
        <details class="burn-section small">
          <summary>燃缘 · 独立产出 ×{{ fmtFixed(derived.burnMult, 4) }}，仓储 ×{{ fmtFixed(derived.burnStorageMult, 4) }}</summary>
          <p v-if="!state.stats.ascensions" class="dim">普通飞升一次后可燃缘。</p>
          <template v-else>
            <p>全部仙缘转为燃缘后，余额归零。燃缘永久保留，不可消费。以后获得的仙缘仍可修持。</p>
            <p v-if="balance.gt(0)" :class="{ bad: burnAfter.karmaMult.lt(productionMult) || burnAfter.karmaStorageMult.lt(storageMult) }">
              仙缘产出 ×{{ fmtFixed(productionMult, 4) }} → ×{{ fmtFixed(burnAfter.karmaMult, 4) }}，
              有限仓储 ×{{ fmtFixed(storageMult, 4) }} → ×{{ fmtFixed(burnAfter.karmaStorageMult, 4) }}
            </p>
            <button class="btn" :disabled="!balance.gt(0)" @click="actions.burnKarma()">燃尽 {{ fmtAmount(balance) }} 仙缘（不可撤回）</button>
          </template>
        </details>
      </div>
    </div>

    <div v-if="state.samsara.shopOpen" class="box">
      <div class="box-head"><HoverTip label="道果区"><template #tip><p>{{ SECT_STORY.dao }}</p><p>修持跨世保留，不洗点。道果余额不影响生产和仙缘结算，自动化资格永久保留。</p></template></HoverTip> · 余额 {{ fmtAmount(state.dao) }}</div>
      <div class="box-body">
        <details class="tree-section small">
          <summary>道树十重 · 已修 {{ treeDepth }}/10 重 · 仙缘余额加成提高 {{ treeDepth * 5 }}%</summary>
          <p class="dim">每重使余额提供的产出与仓储加成提高 5%。不影响燃缘和轮回结算。重建功能仍需《重建法契》。</p>
          <p v-if="treeDepth === 10" class="good">十世长青 · 当年手植一株，今日树荫已覆山门。历经 {{ rebirths }} 次轮回，枝头又生新叶。</p>
          <div v-for="(node, index) in DAO_TREE" :key="node.id" class="tree-row">
            <HoverTip :label="(index + 1) + ' · ' + node.name" :description="node.desc" />
            <span v-if="[3, 6, 10].includes(index + 1)">{{ ({ 3: '保存重建方案', 6: '分项重建', 10: '十世长青' })[index + 1] }}</span>
            <span v-if="index < treeDepth" class="good">已修持</span>
            <button v-else class="btn" :disabled="index !== treeDepth || !moneyGte(state.dao, node.cost)"
              @click="actions.samsara('buyDaoPerk', node.id)">
              {{ index > treeDepth ? '需' + DAO_PERK_MAP[node.previous].name + ' · ' : '修持 · ' }}{{ fmtAmount(node.cost) }} 道果
            </button>
          </div>
        </details>
        <div v-for="group in daoGroups" :key="group.id" class="dao-group">
          <div class="dao-group-title small">{{ group.name }} <span class="dim">· {{ group.rows.filter(row => row.level >= row.meta.max).length }}/{{ group.rows.length }} 项圆满</span></div>
          <div class="dao-list">
            <div v-for="row in group.rows" :key="row.meta.id" class="karma-entry dao-entry">
              <div class="karma-entry-head"><HoverTip :label="row.meta.name" :description="row.meta.desc" /><span class="small dim">{{ row.level }}/{{ row.meta.max }}</span></div>
              <p class="small dao-effect">当前：{{ row.level ? levelEffect(row.meta, row.level) : '尚未修持' }}<template v-if="row.level < row.meta.max"> → 下一级：{{ levelEffect(row.meta, row.level + 1) }}</template><template v-else>（已满级）</template></p>
              <p class="small dim dao-max">满级效果：{{ row.meta.desc }}</p>
              <button class="btn" :disabled="row.level >= row.meta.max || !moneyGte(state.dao, row.cost)" @click="actions.samsara('buyDaoPerk', row.meta.id)">{{ row.level >= row.meta.max ? '已圆满' : `下一级 · ${fmtAmount(row.cost)} 道果` }}</button>
            </div>
          </div>
        </div>
        <details class="tree-section small">
          <summary>传承典籍 · 已开放 {{ bookUnlockedCount }} 篇，可购 {{ bookOwnedCount }} 篇</summary>
          <p class="dim">典籍为永久宗门历史，跨世保留；每境至多三级，只提升该目标境界的真实培养档位下限，不增加人数、不写入首人。需道果区已开启且本境有过真实成功突破记录。现有道果 {{ fmtAmount(state.dao) }}。</p>
          <div v-for="book in books" :key="book.realm" class="book-row">
            <span><b>{{ book.realmName }}</b> · 《{{ book.name }}》 Lv.{{ book.level }}/3</span>
            <span class="dim">永久下限 {{ HERITAGE_TIERS[book.level].count }} 人档 → 下一级 {{ HERITAGE_TIERS[Math.min(3, book.level + 1)].count }} 人档 · {{ book.maxed ? '已满级' : `${fmtAmount(book.cost)} 道果` }}</span>
            <button v-if="book.owned" class="btn" @click="actions.samsara('buyHeritageBook', book.realm)">购买典籍 Lv.{{ book.level + 1 }}</button>
            <span v-else class="dim">{{ bookHint(book) }}</span>
          </div>
        </details>
        <details class="tree-section small ascension-preview" open>
          <summary>飞升道果预览 · 若本世此刻飞升可得 {{ fmtAmount(ascensionPreview.total) }} 道果（仅预览，不发放）</summary>
          <p>仙缘余额 {{ fmtAmount(balance) }}（独立结算，不换算为道果） · 基础道果 <b>{{ fmtAmount(1) }}</b> + 培养道果 <b>{{ fmtAmount(ascensionPreview.cultivationReward) }}</b> = 合计 <b>{{ fmtAmount(ascensionPreview.total) }}</b> · 当前已有道果 {{ fmtAmount(state.dao) }}，跨世保留。</p>
          <p class="dim">加权前总贡献 {{ fmtAmount(ascensionPreview.totalBase) }} → 按同心度加权后 {{ fmtAmount(ascensionPreview.totalEffective) }}；培养道果 = 0.20 × √加权总量，个人分摊只看这部分。飞升全额领取；普通转世不产生道果；挑战失败按合计道果（含基础 1 颗）的 25% 结算；主动重置为 0。已修持消耗不影响预览。</p>
          <div v-for="row in ascensionPreview.realms" :key="row.realm" class="preview-row">
            <b>{{ row.name }}</b>（{{ row.count }} 人）：加权前 {{ fmtAmount(row.base) }}（{{ fmtPercent(row.baseShare) }}）→ 加权后 {{ fmtAmount(row.effective) }}（{{ fmtPercent(row.weightedShare) }}）· 培养道果 {{ fmtAmount(row.bonus) }}
          </div>
          <p v-if="ascensionPreview.rows.length === 0" class="dim">当前没有弟子，只能得到基础道果。</p>
          <template v-if="ascensionPreview.top.length">
            <div class="preview-title small dim">贡献靠前成员（按加权贡献，最多列 8 人）</div>
            <div v-for="row in ascensionPreview.top" :key="row.id" class="preview-row">
              #{{ row.id }} {{ row.name }}（{{ REALMS[row.realm]?.name }}）：基数 {{ fmtAmount(row.base) }} → 有效 {{ fmtAmount(row.effective) }}（同心 {{ fmtPercent(row.loyalty) }}）· 预计分得培养道果 {{ fmtAmount(row.share) }}（{{ fmtPercent(row.shareRatio) }}）
            </div>
          </template>
          <p class="dim">历世已解锁典籍 {{ bookUnlockedCount }} 篇，当前可购 {{ bookOwnedCount }} 篇。</p>
        </details>
      </div>
    </div>
    <p v-else-if="state.samsara.automation" class="small dim">前往香火页，以1道心发愿《仙途开启》，永久开放道果区。<button class="btn" @click="actions.setTab('faith')">前往香火</button></p>


    <div class="box karma-card">
      <div class="box-head">永久修持</div>
      <div class="box-body">
        <div v-for="row in perkRows" :key="row.meta.id" class="small karma-entry">
          <div class="karma-entry-head">
            <HoverTip :label="row.meta.name" :description="row.meta.desc" /> <span v-if="row.meta.max > 1">{{ row.level }}/{{ row.meta.max }}</span> <span class="dim">· {{ perkGroup(row.meta.id) }}</span>
            <span v-if="row.freeAccess" class="good">通关已开放</span>
            <span v-else-if="row.level >= row.meta.max" class="good">{{ row.meta.max === 1 ? '已修持' : '已圆满' }}</span>
            <label v-if="row.meta.id === 'omenBell' && row.level"><input type="checkbox" :checked="state.settings.omenBellEnabled" @change="actions.setOmenBell($event.target.checked)"> 加快后续奇遇（含灾害）</label>
          </div>
          <div v-if="!row.freeAccess && row.affordable && row.level < row.meta.max" class="small dim">购买后仙缘产出倍率 ×{{ fmt(row.productionAfter) }}，有限仓储 ×{{ fmt(row.storageAfter) }}<span v-if="row.productionAfter.lt(productionMult)" class="bad"> · 余额减少会降低当前产出，请结合权益选择</span></div>
          <div v-if="!row.freeAccess && (row.meta.max > 1 || !row.level)" class="btn-row karma-actions">
            <span class="small">{{ row.meta.max === 1 ? '解锁' : '下一级' }} {{ fmtAmount(row.cost) }} 仙缘</span>
            <button
              class="btn"
              :disabled="row.level >= row.meta.max || !row.affordable || !row.ready"
              @click="actions.buyKarmaPerk(row.meta.id)"
            >{{ row.meta.max === 1 ? '修持' : '升级' }}</button>
            <span v-if="row.missing.length" class="small bad">{{ missingText(row.missing) }}</span>
            <span v-else-if="row.ready && !row.affordable && row.level < row.meta.max" class="small dim">仙缘不足</span>
          </div>
        </div>
      </div>
    </div>
    <div class="box rebuild-section">
      <div class="box-head"><HoverTip label="重建方案"><template #tip>沿用上一世建筑、研究与加工偏好，按真实前置和库存逐步重建，不改派弟子。</template></HoverTip></div>
      <div class="box-body small">

        <p v-if="!canRebuild" class="small dim">在上方永久修持中取得《重建法契》后，可启用重建。</p>
        <template v-else>
          <p v-if="perkLevel(state, 'rebuildAuto')" class="dim">新一世有重建方案时自动启用。手动暂停仅对本世有效。</p>
          <p v-if="perkLevel(state, 'rebuildArts')" class="dim">按开局记录的目标逐级祭炼法宝，照常消耗灵机与材料。</p>
          <p v-if="!hasRebuildPlan" class="dim">暂无重建方案。重开后可沿用上一世的建设记录。</p>
          <button v-else class="btn" @click="actions.setRebuild(!state.rebuild.active)">{{ state.rebuild.active ? '暂停重建' : '启用重建' }}</button>
          <template v-if="treeDepth >= 3">
            <p class="small dim">保存上一世的重建目标，供以后各世调用。读取后需手动启用。</p>
            <p class="small dim">跨世重建方案 · {{ state.rebuildSlot ? '已保存' : '空' }}</p>
            <div class="btn-row">
              <button class="btn" :disabled="!hasRebuildPlan" @click="actions.saveRebuildSlot()">保存当前目标</button>
              <button class="btn" :disabled="!state.rebuildSlot" @click="actions.loadRebuildSlot()">读取并暂停</button>
            </div>
          </template>
          <template v-if="treeDepth >= 6">
            <div class="rebuild-options">
              <p class="small dim">选择重建时自动执行的项目。取消勾选不会关闭已经启用的加工。</p>
              <label><input type="checkbox" :checked="state.rebuildOptions.buildings !== false" @change="actions.setRebuildOption('buildings', $event.target.checked)"> 建筑</label>
              <label><input type="checkbox" :checked="state.rebuildOptions.upgrades !== false" @change="actions.setRebuildOption('upgrades', $event.target.checked)"> 研究</label>
              <label><input type="checkbox" :checked="state.rebuildOptions.crafts !== false" @change="actions.setRebuildOption('crafts', $event.target.checked)"> 自动加工</label>
              <label v-if="perkLevel(state, 'rebuildArts')"><input type="checkbox" :checked="state.rebuildOptions.treasures !== false" @change="actions.setRebuildOption('treasures', $event.target.checked)"> 法宝祭炼</label>
            </div>
          </template>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.karma-panel {
  display: flex;
  flex-direction: column;
  gap: 0;
  min-width: 0;
}
.dao-list { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr)); gap: 0 20px; }
.dao-list .karma-entry { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; }
.dao-list .karma-entry .btn { margin-top: auto; }
.dao-group { min-width: 0; }
.dao-group-title { padding: 10px 0 2px; font-weight: 600; color: var(--accent); }
.dao-effect { margin: 0; overflow-wrap: anywhere; }
.dao-max { margin: 0; overflow-wrap: anywhere; }
.book-row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; padding: 6px 0; border-top: 1px solid var(--line-soft); min-width: 0; }
.book-row > :first-child { min-width: 12em; }
.preview-row { padding: 4px 0; border-top: 1px solid var(--line-soft); overflow-wrap: anywhere; }
.preview-title { margin-top: 8px; font-weight: 600; }
.ascension-preview p { margin: 4px 0; overflow-wrap: anywhere; }
.karma-balances {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 106px), 1fr));
  gap: 8px;
  margin: 6px 0;
}
.karma-balance {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: 8px 0;
  border-bottom: 1px solid var(--line);
}
.karma-balance .k { font-size: 12px; color: var(--dim, #777); }
.karma-balance b { font-size: 18px; line-height: 1.2; overflow-wrap: anywhere; }
.burn-section, .tree-section { padding: 10px 0; border-top: 1px solid var(--line-soft); }
summary { cursor: pointer; font-weight: 600; }
.tree-row, .rebuild-options { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 12px; margin: 6px 0; }
.tree-row > :last-child { margin-left: auto; }
.rebuild-options p { width: 100%; }
.karma-warn { color: #a05a2c; }
.karma-card { min-width: 0; }
.karma-entry { padding: 12px 0; border-top: 1px solid var(--line-soft); min-width: 0; }
.karma-entry:first-of-type { border-top: 0; }
.karma-entry-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 8px; }
.karma-actions { padding: 4px 0 6px; }
.karma-note { margin: 4px 0; overflow-wrap: anywhere; }
.karma-panel :deep(.btn-row) {
  flex-wrap: wrap;
  white-space: normal;
  gap: 6px 10px;
}
.karma-panel :deep(.btn) { min-height: 32px; }
.karma-panel :deep(.btn:focus-visible) { outline: 2px solid #7a5c2e; outline-offset: 2px; }
</style>
