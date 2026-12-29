import { WORLD_RECIPES } from '@/data/worldFacilities'
import { worldNeedsMet } from '@/data/samsara'
import { resourceName } from '@/data/resources'
import { isModuleEnabled } from '@/data/modules'
import { cultivationRequired, updatePeakProgress } from '@/data/disciples'
import { rollTalent, talentRandom, TALENT_MAP, TALENT_RULES } from '@/data/talents'
import { money, ZERO } from '../decimal'
import { withResourceAction } from '../resourceObservation'
import { fmtAmount } from '../format'
import { autoSpendFloors, autoBudgetAllows, discipleBreakthroughPreview } from './disciples'
import { addResource, payCost, pushLog } from './core'
import { recompute } from './economy'

// null 表示合炼。预览始终重新按 ID 找在册成员，不信任面板缓存的详情行。
export function worldItemQuote(state, derived, id, memberId = null, talentId = null) {
  const fail = reason => ({ reason })
  if (!Object.hasOwn(WORLD_RECIPES, id)) return fail('未知物品')
  const recipe = WORLD_RECIPES[id], craft = memberId === null
  const cost = craft ? recipe.cost : { [id]:1 }
  const floors = autoSpendFloors(state, derived)
  const budget = Object.entries(cost).map(([key, amount]) => ({
    key, amount, stock:money(state.resources[key]), keep:floors[key] ?? ZERO,
  }))
  const m = craft ? null : state.disciples.members.find(member => member.id === memberId)
  const options = { includeHunting:isModuleEnabled(state, 'hunting') }
  let gain = 0, detail = recipe.desc
  if (craft) {
    if (!state.worlds.marrow.level || !state.worlds.marrow.facilities[recipe.facility]?.built || !state.upgrades.marrowSynthesis ||
      !worldNeedsMet(state, 'marrow') || !state.worlds.marrow.memberId)
      return { budget, reason:'需建设对应设施并派驻洗髓小界' }
  } else {
    if (!m || (m.onMission && !Object.values(state.worlds).some(w =>
      w.memberId === m.id || w.pupils?.some(p => p.id === m.id)))) return fail('弟子不在宗内')
    if (id === 'wisdomFruit') {
      const talent = m.talents.find(t => t.id === talentId)
      if (!talent || talent.level >= TALENT_RULES.maxLevel) return fail('请选择未满级天赋')
      detail = TALENT_MAP[talentId].name + ' Lv.' + talent.level + ' → Lv.' + (talent.level + 1)
    } else if (id === 'fortuneSeed') {
      // 固定取样仅判定是否有候选，不读写随机种子。
      if (!rollTalent(m.talents, () => 0, null, options)) return fail('天赋已满或没有可领悟类别')
    } else if (id === 'ginsengPill') {
      if (!derived.discipleTrainingUnlocked) return fail('需丹道育养')
      if (m.realm < 6 || m.realm > 9 || m.realm > state.realm) return fail('需化神至大乘且不高于宗门境界')
      const required = cultivationRequired(m.realm)
      gain = Math.min(required * 0.05, required - m.cultivation)
      if (!(gain > 0)) return fail('本境已修满')
      detail = '补入修为 ' + fmtAmount(gain) + '，溢出 ' + fmtAmount(required * 0.05 - gain) + ' 不留存'
    } else if (id === 'tribulationPill') {
      if (!derived.discipleTrainingUnlocked) return fail('需丹道育养')
      if (m.pendingTribulationRealm) return fail('已预付护劫丹')
      if (m.realm < 7 || m.realm > 9 || m.realm >= state.realm) return fail('下一境须为合体至渡劫且宗门已达到')
      if (discipleBreakthroughPreview(state, m).pityReady) return fail('本次已保底')
      detail += '。下次实际尝试含自动突破，成败均消耗'
    }
  }
  const quote = JSON.stringify([id, memberId, talentId, m?.realm, m?.talents, gain, budget, options])
  const reason = autoBudgetAllows(state, cost, floors) ? '' : '可用材料不足或受预留限制'
  return { quote, budget, cost, gain, detail, options, reason }
}

function commitItem(state, derived, id, memberId, talentId, quote) {
  const plan = worldItemQuote(state, derived, id, memberId, talentId)
  if (plan.reason || !quote || quote !== plan.quote) return false
  const m = state.disciples.members.find(member => member.id === memberId)
  return withResourceAction(state, { type:m ? 'useWorldItem' : 'makeWorldItem', id }, () => {
    payCost(state, plan.cost)
    let detail = plan.detail
    if (!m) addResource(state, id, money(1), derived.max[id])
    else if (id === 'wisdomFruit') m.talents.find(t => t.id === talentId).level++
    else if (id === 'fortuneSeed') {
      const talent = rollTalent(m.talents, () => talentRandom(state.disciples), null, plan.options)
      m.talents.push(talent)
      detail = '领悟【' + TALENT_MAP[talent.id].name + '】Lv.1'
    } else if (id === 'ginsengPill') {
      m.cultivation = Math.min(cultivationRequired(m.realm), m.cultivation + plan.gain)
      m.lifetimeCultivation = Math.min(Number.MAX_SAFE_INTEGER, (m.lifetimeCultivation || 0) + plan.gain)
      updatePeakProgress(m)
    } else if (id === 'tribulationPill') m.pendingTribulationRealm = m.realm + 1
    pushLog(state, m ? m.name + '使用' + resourceName(id) + '，' + detail : '合炼获得' + resourceName(id) + ' ×1', 'good')
    recompute(state, derived)
    return true
  })
}

export function makeWorldItem(state, derived, id, quote) {
  return commitItem(state, derived, id, null, null, quote)
}
export function useWorldItem(state, derived, id, memberId, talentId, quote) {
  return Number.isSafeInteger(memberId) && commitItem(state, derived, id, memberId, talentId, quote)
}
