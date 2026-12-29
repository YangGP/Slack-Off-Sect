import { withResourceAction } from '../resourceObservation'
import { JOBS } from '@/data/jobs'
import { isJobUnlocked, pushLog, idleDisciples, canAfford, payCost, arrivalInterval, isManualRecruit, realmCost } from './core'
import { syncDisciples, recountDisciples, discipleDismissalCost, cultivationRequired, DISCIPLE_GROWTH, DISCIPLE_AIDS, realmBaseChance, newDisciple, cultivateDisciple, SPIRITUAL_ROOT_MAP, RECRUIT_TIER_MAP, recruitCost, recruitRealmRange, rollRecruitRealm, rootBreakthroughBonus, updatePeakProgress, recruitRootWeights, recruitTalentWeights } from '@/data/disciples'
import { talentBonus, gainBreakthroughTalent, upgradeTalent, TALENT_MAP } from '@/data/talents'
import { recompute } from './economy'
import { REALMS, BREAKTHROUGH } from '@/data/realms'
import { gameRandom } from '../context'
import { CONFIG } from '@/data/config'
import { isModuleEnabled } from '@/data/modules'
import { ZERO, money, moneyAvailable, moneyEq, moneyIsPositive, moneyLt, moneySubtract, moneySum } from '../decimal'
import { fmtAmount } from '../format'
import { SAMSARA, FINAL_PREPARATION_COST, daoLevel, discipleSpeed, loyaltyGrowthSpeed, rememberDisciple, invitationCapacity } from '@/data/samsara'
import { cultivationRate } from '@/data/disciples'
import { accumulationLoss, persistencePity, FAILURE_BONUS_PER_TRY, HERITAGE_TIERS, currentLifeNumber, effectiveHeritage } from '@/data/discipleProgression'
import { feedDisciplesAuto, marrowWashPreview, washMarrow } from './discipleCultivation'

/** 手动批量优先重点弟子，自动培养另按方针排序。 */
function trainingOrder(members) {
  return [...members].sort((a, b) => (b.focus === true ? 1 : 0) - (a.focus === true ? 1 : 0) || a.id - b.id)
}

/** 自动分工属于动作结算，不能放在只读重算中；只改有岗位专长且未出征的弟子。 */
export function autoAssignTalentJobs(state, { manual = false } = {}) {
  if (!manual && (!state.upgrades.talentAssignment || state.settings.autoTalentJobs === false)) return 0
  const available = new Set(JOBS.filter(job => isJobUnlocked(state, job)).map(job => job.id))
  let changed = 0
  for (const member of state.disciples.members) {
    if (member.onMission) continue
    const entry = member.talents?.find(entry => TALENT_MAP[entry.id]?.category === 'job')
    const talent = TALENT_MAP[entry?.id]
    if (talent ? !available.has(talent.jobId) : !manual) continue
    const roleId = talent?.jobId ?? null
    if (member.roleId === roleId) continue
    member.roleId = roleId
    changed++
  }
  if (changed) recountDisciples(state.disciples)
  return changed
}

export function setJob(state, derived, jobId, value) {
  const job = JOBS.find((j) => j.id === jobId)
  if (!job || !isJobUnlocked(state, job) || !Number.isFinite(value)) return
  const jobs = state.disciples.jobs
  const current = jobs[jobId] || 0
  let target = Math.max(0, Math.floor(value))
  const others = JOBS.reduce((sum, j) => (j.id === jobId ? sum : sum + (jobs[j.id] || 0)), 0)
  const free = state.disciples.total - others - state.disciples.members.filter(m => m.onMission).length
  target = Math.min(target, free)
  jobs[jobId] = target
  syncDisciples(state.disciples) // 人数操作在动作边界转换为个体分工
  recountDisciples(state.disciples)
  if (target !== current) {
    pushLog(state, `${job.name} 人数调整为 ${target}`, 'info')
  }
  recompute(state, derived)
}

export function shiftJob(state, derived, jobId, delta) {
  const current = state.disciples.jobs[jobId] || 0
  setJob(state, derived, jobId, current + delta)
}

/** 一键把闲散弟子填进某个职位 */
export function fillJob(state, derived, jobId) {
  const idle = idleDisciples(state)
  if (idle <= 0) return
  setJob(state, derived, jobId, (state.disciples.jobs[jobId] || 0) + idle)
}

export function assignDisciples(state, derived, ids, roleId) {
  if (roleId !== null && !JOBS.some(job => job.id === roleId && isJobUnlocked(state, job))) return false
  const selected = new Set(ids)
  // 出征中的弟子不能转岗，跳过。
  for (const member of state.disciples.members) if (selected.has(member.id) && !member.onMission) member.roleId = roleId
  recountDisciples(state.disciples)
  recompute(state, derived)
  return true
}

export function discipleDismissalPreview(state, ids) {
  if (state.challenge?.active) return { ids: [], count: 0, cost: { qi: ZERO }, affordable: false, reason: '全员挑战中不能逐出' }
  const selected = new Set(ids)
  // 出征中的弟子不能逐出。
  const members = state.disciples.members.filter(member => selected.has(member.id) && !member.onMission)
  // 逐出费用是金额：逐人按精确小数求和，够不够由 canAfford 的 Decimal 比较判定。
  const qi = moneySum(members.map(member => discipleDismissalCost(member, state.realm)))
  return { ids: members.map(member => member.id), count: members.length, cost: { qi },
    affordable: canAfford(state, { qi }) }
}

/** 逐出整批支付，费用或人口变化时要求重新确认，不部分执行。 */
export function dismissDisciples(state, derived, ids, quote = null) {
  return withResourceAction(state, { type: 'dismissDisciples', id: null }, () => {
    const preview = discipleDismissalPreview(state, ids)
    if (quote && (!moneyEq(preview.cost.qi, quote.cost.qi) || preview.count !== quote.count)) return { dismissed: 0, reason: 'changed' }
    if (!preview.count) return { dismissed: 0, reason: 'empty' }
    if (!preview.affordable) return { dismissed: 0, reason: 'insufficient' }
    payCost(state, preview.cost)
    const selected = new Set(preview.ids)
    for (const member of state.disciples.members) if (selected.has(member.id)) rememberDisciple(state, member, '逐出师门')
    state.disciples.members = state.disciples.members.filter(member => !selected.has(member.id))
    recountDisciples(state.disciples)
    pushLog(state, `逐出师门 ${preview.count} 人，支付灵气 ${fmtAmount(preview.cost.qi)}`, 'info')
    recompute(state, derived)
    return { dismissed: preview.count, cost: preview.cost }

  })
}

export function discipleBreakthroughPreview(state, member) {
  const target = member.realm + 1
  const required = cultivationRequired(member.realm)
  // 破境费用按成长系数精确缩放，允许小于 1 的材料费用。
  const cost = Object.fromEntries(Object.entries(REALMS[target]?.cost || {}).map(([id, amount]) =>
    [id, money(amount).times(DISCIPLE_GROWTH.costFactor)]))
  // A.2：普通合成（不含明心破障）→ 夹到上限 → 明心破障相对减少失败率 → 再夹上限；
  // 连续失败保底在最后判定，优先级最高。传承加点只按突破目标境界取最高已达档。
  const heritage = target >= 1 && target <= 10 ? effectiveHeritage(state, target) : { speed: 0, breakthrough: 0 }
  const failCount = Math.max(0, Math.floor(member.failCount || 0))
  const guarded = member.pendingTribulationRealm === target && target >= 8 && target <= 10
  const legacyBase = (guarded ? 0.05 : 0) + realmBaseChance(target) * DISCIPLE_GROWTH.successFactor +
    Math.max(0, state.realm - target) * DISCIPLE_GROWTH.guidance + talentBonus(member, 'breakthrough') +
    rootBreakthroughBonus(member) / 100 + (member.aidBonus || 0) + heritage.breakthrough + failCount * FAILURE_BONUS_PER_TRY
  const normal = Math.min(BREAKTHROUGH.chanceCap, Math.max(0, legacyBase))
  const reduced = Math.min(BREAKTHROUGH.chanceCap, 1 - (1 - normal) * (1 - 0.03 * daoLevel(state, 'breakthrough')))
  const pity = persistencePity(daoLevel(state, 'persistence'))
  const pityReady = failCount >= pity - 1
  const chance = pityReady ? 1 : reduced
  const lossRatio = accumulationLoss(daoLevel(state, 'accumulation')) * (guarded ? 0.75 : 1)
  const status = target >= REALMS.length ? '已至最高境界' : member.cooldown > 0 ? '突破调息中' :
    member.cultivation < required ? '修炼中' : target > state.realm ? '受宗门境界限制' : '待突破'
  return { target, required, cost, chance, normalChance: reduced, baseChance: normal, heritageBonus: heritage.breakthrough || 0,
    failCount, failBonus: failCount * FAILURE_BONUS_PER_TRY, pity, pityReady, lossRatio, status, ready: status === '待突破', affordable: canAfford(state, cost) }
}

/**
 * B：批次结束提交真实成功者：本世计数、永久史与纪事同轮写入。
 * 同批同境只报最高新档；首位突破按实际结算顺序记录并逐境即时留痕。
 */
export function commitHeritageBreakthroughs(state, records) {
  if (!records?.length) return
  const disciples = state.disciples
  disciples.heritage ??= { counts: Array(11).fill(0) }
  const counts = disciples.heritage.counts
  const history = state.samsara.heritage ??= { first: {}, maxSingleLife: {}, highestRealm: 0 }
  history.first ??= {}; history.maxSingleLife ??= {}
  const life = currentLifeNumber(state)
  const tierBefore = new Map()
  for (const { member, targetRealm } of records) {
    if (!(targetRealm >= 1 && targetRealm <= 10)) continue
    // 记下的是含永久典籍保底后的实际生效档，而不是单看本世人数。
    if (!tierBefore.has(targetRealm)) tierBefore.set(targetRealm, effectiveHeritage(state, targetRealm).tier)
    counts[targetRealm] = Math.max(0, Math.floor(counts[targetRealm] || 0)) + 1
    const realmName = REALMS[targetRealm]?.name || `第${targetRealm}境`
    if (!history.first[targetRealm]) {
      history.first[targetRealm] = { name: member.name, memberId: member.id, life }
      pushLog(state, `${member.name}成为本世首位突破${realmName}的弟子，${realmName}传承载入史册。`, 'good')
    }
    history.maxSingleLife[targetRealm] = Math.max(history.maxSingleLife[targetRealm] || 0, counts[targetRealm])
    history.highestRealm = Math.max(history.highestRealm || 0, targetRealm)
  }
  for (const [targetRealm, before] of tierBefore) {
    const after = effectiveHeritage(state, targetRealm).tier
    if (after > before) {
      const realmName = REALMS[targetRealm]?.name || `第${targetRealm}境`
      pushLog(state, `${realmName}传承升至【${HERITAGE_TIERS[after].count}人档】：该境弟子修炼速度 +${Math.round(HERITAGE_TIERS[after].speed * 100)}%，突破率 +${Math.round(HERITAGE_TIERS[after].breakthrough * 100)}%。`, 'good')
    }
  }
}

/** 单次突破结算：预览与实付同一入口；手动批量与自动突破共用，保证两处行为一致。返回是否成功。 */
function settleDiscipleBreakthrough(state, member, preview, random, heritageRecords = []) {
  payCost(state, preview.cost)
  // 累计灵气消耗是金额：逐次精确累加，不做安全整数截断。
  member.totalQiConsumed = money(member.totalQiConsumed ?? ZERO).plus(preview.cost.qi ?? ZERO)
  // 本次尝试已结算，消耗待生效的个人护道（无论成败）。
  member.pendingTribulationRealm = 0
  member.aidBonus = 0
  if (random() < preview.chance) {
    const targetRealm = member.realm + 1
    member.realm++
    if (member.realm === 10 && member.onMission) {
      for (const entry of Object.values(state.worlds)) {
        const pupil = entry.pupils?.find(p => p.id === member.id)
        if (!pupil) continue
        entry.pupils.splice(entry.pupils.indexOf(pupil), 1)
        member.roleId = pupil.returnJob
        member.onMission = false
        recountDisciples(state.disciples)
        break
      }
    }
    member.cultivation = 0
    member.failCount = 0
    member.peakProgress = 0
    // E.2 结转药力只向下一境转入一次；到渡劫（无下一境）时丢弃，不跨世/不累计。
    const carried = Math.max(0, Number(member.pendingPill) || 0)
    member.pendingPill = 0
    if (targetRealm < 10 && carried > 0) {
      const nextRequired = cultivationRequired(targetRealm)
      const incoming = Math.min(nextRequired, carried)
      if (incoming > 0) {
        member.cultivation = Math.min(nextRequired, member.cultivation + incoming)
        member.lifetimeCultivation = Math.min(Number.MAX_SAFE_INTEGER, (member.lifetimeCultivation || 0) + incoming)
        updatePeakProgress(member)
      }
    }
    if (targetRealm >= 1 && targetRealm <= 10) heritageRecords.push({ member, targetRealm })
    const talent = gainBreakthroughTalent(state.disciples, member, undefined, { includeHunting: isModuleEnabled(state, 'hunting') })
    if (talent) pushLog(state, `${member.name}突破后领悟天赋【${TALENT_MAP[talent.id].name}】`, 'good')
    const upgraded = upgradeTalent(state.disciples, member)
    if (upgraded) pushLog(state, `${member.name}突破后天赋【${TALENT_MAP[upgraded.id].name}】提升至 Lv.${upgraded.level}`, 'good')
    return true
  }
  // 首版只损失本境修为与材料，不引入个人死亡或永久停滞；20% 重修损失是自动重试的天然节流。
  member.cultivation *= 1 - preview.lossRatio
  member.failCount = Math.min(1000000, Math.max(0, Math.floor(member.failCount || 0)) + 1)
  member.cooldown = DISCIPLE_GROWTH.cooldown
  return false
}

/** 按重点顺序推算逐人扣料，保留单人手动突破的例外。 */
export function discipleBatchBreakthroughPreview(state, derived, ids, respectReserve = false) {
  const selected = new Set(ids)
  const reserve = derived.discipleTrainingUnlocked && (respectReserve || ids.length > 1) &&
    state.settings?.sectBreakthroughReserve !== false ? realmCost(state, derived, state.realm + 1) || {} : {}
  const budget = { resources: { ...state.resources } }
  const result = { entries: [], cost: {}, skipped: 0, insufficient: false, reserved: 0, blockedBy: [] }
  for (const member of trainingOrder(state.disciples.members)) {
    if (!selected.has(member.id)) continue
    const preview = discipleBreakthroughPreview(state, member)
    if (!preview.ready) { result.skipped++; continue }
    const costs = Object.entries(preview.cost)
    result.blockedBy = costs.filter(([id, amount]) => !canAfford(budget, { [id]: amount })).map(([id]) => id)
    if (result.blockedBy.length) { result.insufficient = true; break }
    result.blockedBy = costs.filter(([id, amount]) => Object.hasOwn(reserve, id) &&
      moneyLt(moneySubtract(budget.resources[id] ?? ZERO, amount), money(reserve[id]))).map(([id]) => id)
    if (result.blockedBy.length) { result.reserved++; break }
    result.entries.push({ member, preview })
    for (const [id, amount] of costs) {
      budget.resources[id] = moneyAvailable(budget.resources[id] ?? ZERO, amount)
      result.cost[id] = (result.cost[id] ?? ZERO).plus(amount)
    }
  }
  return result
}

/** 手动突破：缺料或触及材料保留时停止，失败扣材料和本境修为。 */
export function breakthroughDisciples(state, derived, ids, random = () => gameRandom(state), respectReserve = false) {
  return withResourceAction(state, { type: 'breakthroughDisciples', id: null }, () => {
    const { entries, skipped, insufficient, reserved } = discipleBatchBreakthroughPreview(state, derived, ids, respectReserve)
    const result = { success: 0, failed: 0, skipped, insufficient, reserved }
    const heritageRecords = []
    for (const { member, preview } of entries) {
      if (settleDiscipleBreakthrough(state, member, preview, random, heritageRecords)) result.success++
      else result.failed++
    }
    commitHeritageBreakthroughs(state, heritageRecords)
    autoAssignTalentJobs(state)
    if (result.success || result.failed) pushLog(state, `弟子突破：成功 ${result.success} 人，失败 ${result.failed} 人${result.insufficient ? '，材料不足，已停止' : ''}${result.reserved ? '，已保留宗门破境材料' : ''}`, result.failed ? 'info' : 'good')
    recompute(state, derived)
    return result

  })
}

/** E.3 培养方针（全宗默认 + 重点弟子可覆盖；重点可选“继承”）。方针只影响排序/目标，不打开开关。 */
export const DISCIPLE_POLICIES = ['natural', 'universal', 'focus', 'laggard', 'ascension']
export function disciplePolicyFor(state, member) {
  const globalPolicy = DISCIPLE_POLICIES.includes(state.settings?.disciplePolicy) ? state.settings.disciplePolicy : 'focus'
  const focusPolicy = state.settings?.disciplePolicyFocus
  if (member?.focus === true && DISCIPLE_POLICIES.includes(focusPolicy)) return focusPolicy
  return globalPolicy
}

/**
 * 自动补修/突破的有效目标上限：任何方针（包括全员飞升）都受玩家止步与当前宗门境界约束。
 * “渡劫”只是全员飞升的推荐方向，不是越级付料的授权；实际可自然修满的本境仍可正常修炼。
 */
export function autoBreakthroughTarget(state, member) {
  const setting = state.settings?.autoBreakthroughCap
  const sectCeiling = Math.max(0, Math.min(10, Number(state.realm) || 0))
  const userCeiling = Number.isInteger(setting) ? Math.max(0, Math.min(10, setting)) : sectCeiling
  return Math.min(sectCeiling, userCeiling)
}

/** 自动突破资格（不含“修满/调息结束”这些时点条件）。 */
export function autoBreakthroughAllowed(state, derived, member) {
  if (state.settings?.autoBreakthrough !== true || !derived.autoDiscipleBreakthroughUnlocked) return false
  const policy = disciplePolicyFor(state, member)
  if (policy === 'natural') return false
  if (state.settings.autoBreakthroughScope !== 'all' && member.focus !== true) return false
  return member.realm + 1 <= autoBreakthroughTarget(state, member)
}

/**
 * E.3 预算底线：同资源取所有适用底线最大值。
 * 宗门下一境破境保留（丹堂/授徒研究后生效）、灵气口粮秒数折算、玩家预留、终极准备按人数动态预留。
 * 新增自动消费逐项检查实际扣款后仍不低于底线；手动单人原有特例不变。
 */
export function autoSpendFloors(state, derived) {
  const floors = {}
  const raise = (id, amount) => {
    if (!id || !Object.hasOwn(state.resources, id)) return
    const value = money(amount ?? 0)
    if (value.gt(floors[id] ?? ZERO)) floors[id] = value
  }
  if (state.settings?.sectBreakthroughReserve !== false) {
    const cost = realmCost(state, derived, state.realm + 1) || {}
    for (const [id, amount] of Object.entries(cost)) raise(id, amount)
  }
  raise('qi', money(derived.upkeep ?? 0).times(state.settings?.trainingQiFloorSeconds || 0))
  for (const [id, amount] of Object.entries(state.settings?.discipleReserves || {})) raise(id, amount)
  const count = Math.max(0, Math.floor(state.settings?.finalPreparationReserveCount || 0))
  if (count > 0) for (const [id, amount] of Object.entries(FINAL_PREPARATION_COST)) raise(id, money(amount).times(count))
  return floors
}

export function autoBudgetAllows(state, cost, floors = {}) {
  for (const [id, amount] of Object.entries(cost || {})) {
    const spend = money(amount ?? 0)
    if (!moneyIsPositive(spend)) continue
    if (money(state.resources[id] ?? ZERO).minus(spend).lt(floors[id] ?? ZERO)) return false
  }
  return true
}

const autoScopeAllows = (state, member) => state.settings?.autoBreakthroughScope === 'all' || member.focus === true
const cultivationProgressRatio = member => {
  const required = cultivationRequired(member.realm)
  return required > 0 ? member.cultivation / required : 0
}
/**
 * 先筛范围、方针与资格，再按各自有效方针排序：
 * 重点优先；后进扶持/全员飞升按低境、同境低进度优先；普遍培养只按通常记录顺序。
 * 因此全域“后进扶持”时，被重点覆盖为“重点培养”的弟子仍排在全体后进者之前；
 * 全域“普遍培养”时，被重点覆盖为扶持方针的成员也会先获得扶持预算。同组平局用 ID。
 */
export function autoRankedMembers(state) {
  const list = state.disciples.members.filter(member => autoScopeAllows(state, member) && disciplePolicyFor(state, member) !== 'natural')
  const lagType = policy => policy === 'laggard' || policy === 'ascension'
  const priority = policy => policy === 'focus' ? 0 : lagType(policy) ? 1 : 2
  return list.sort((a, b) => {
    const pa = disciplePolicyFor(state, a), pb = disciplePolicyFor(state, b)
    const ga = priority(pa), gb = priority(pb)
    if (ga !== gb) return ga - gb
    if (ga === 0) return (b.focus === true ? 1 : 0) - (a.focus === true ? 1 : 0) || a.id - b.id
    if (ga === 1) return a.realm - b.realm || cultivationProgressRatio(a) - cultivationProgressRatio(b) || a.id - b.id
    return a.id - b.id
  })
}

const mergeCosts = (a, b) => {
  const out = { ...a }
  for (const [id, amount] of Object.entries(b || {})) out[id] = money(out[id] ?? ZERO).plus(amount)
  return out
}

/**
 * 自动突破：在线与有效离线共用，默认关闭，经《因材施教》解锁，按当前培养方针依次处理。
 * 缺料、触任何适用保留底线即跳过并等待（不停止其余人选），不超支、不进负债、不自动降级目标。
 * 自动护道只与“已开启且本次可执行”的突破合并核价；付不起护道时按原条件裸试，不预扣闲置护道。
 */
function autoBreakthroughOnce(state, derived, random) {
  const result = { success: 0, failed: 0, skipped: 0 }
  if (state.settings?.autoBreakthrough !== true || !derived.autoDiscipleBreakthroughUnlocked) return result
  const floors = autoSpendFloors(state, derived)
  const heritageRecords = []
  for (const member of autoRankedMembers(state)) {
    if (!autoBreakthroughAllowed(state, derived, member)) continue
    if (member.cooldown > 0 || member.cultivation < cultivationRequired(member.realm)) continue
    let preview = discipleBreakthroughPreview(state, member)
    if (!preview.ready) continue
    let aid = null
    // 保底（含降 N 后已够格）必成，不再自动购买新护道；已有预付者照常结算。
    if (state.settings.autoDiscipleGuard === true && !(member.aidBonus > 0) && !preview.pityReady) {
      const ap = discipleAidPreview(state, member)
      if (ap.available && ap.affordable && autoBudgetAllows(state, mergeCosts(preview.cost, ap.cost), floors)) aid = ap
    }
    if (aid) {
      // 合并核价已通过；先付护道再按含加成的新预览复核扣款后仍不低于底线。
      payCost(state, aid.cost)
      member.aidBonus = aid.bonus
      preview = discipleBreakthroughPreview(state, member)
      if (!preview.ready || !autoBudgetAllows(state, preview.cost, floors)) { result.skipped++; continue }
    } else if (!autoBudgetAllows(state, preview.cost, floors)) { result.skipped++; continue }
    if (settleDiscipleBreakthrough(state, member, preview, random, heritageRecords)) result.success++
    else result.failed++
  }
  commitHeritageBreakthroughs(state, heritageRecords)
  if (result.success || result.failed) {
    autoAssignTalentJobs(state)
    pushLog(state, `自动突破：成功 ${result.success} 人，失败 ${result.failed} 人`, result.failed ? 'info' : 'good')
    recompute(state, derived)
  }
  return result
}

/** 对外保留的自动突破入口；与统一自动处理点共用同一个结算函数，不存在第二套自动突破。 */
export function autoBreakthroughStep(state, derived, random = () => gameRandom(state)) {
  return autoBreakthroughOnce(state, derived, random)
}

function autoWashOnce(state, derived) {
  if (state.settings?.autoDiscipleWash !== true || !(state.worlds?.marrow?.level > 0)) return 0
  const target = state.settings.autoDiscipleWashTarget || 'heaven'
  const ids = autoRankedMembers(state).map(member => member.id)
  if (!ids.length) return 0
  const keep = autoSpendFloors(state, derived).clearMarrow ?? ZERO
  const plan = marrowWashPreview(state, ids, target, keep, { ordered: true })
  if (!plan.entries.length) return 0
  const result = washMarrow(state, derived, ids, target, keep, plan.quote, { ordered: true })
  return result.applied || 0
}

/**
 * E.2 自动服丹：固定品种模式不换丹；自动选丹需《循序渐进》。
 * 自动选丹在允许清单与可用库存（份数）里，从大到小按不溢出的完整份数补入；
 * 剩余不足一份时选能补足且溢出最小的一份（同效按配置顺序）；无可补足项才部分补入。
 * 自动模式的所有选丹与付款共用同一份带预算底线的计划，手动模式仍走手动预览。
 */
function autoPillOnce(state, derived) {
  if (state.settings?.autoDisciplePill !== true || !derived.discipleTrainingUnlocked || daoLevel(state, 'pillHall') <= 0) return 0
  const fixed = state.settings.autoDisciplePillItem || 'auto'
  const autoSelect = fixed === 'auto'
  if (autoSelect && daoLevel(state, 'gradualPills') <= 0) return 0
  const floors = autoSpendFloors(state, derived)
  const eligibleIds = autoRankedMembers(state).filter(member =>
    member.realm <= state.realm && member.realm < 10 && member.realm < autoBreakthroughTarget(state, member) &&
    member.cultivation < cultivationRequired(member.realm)).map(member => member.id)
  if (!eligibleIds.length) return 0
  // 先按方针排好全部候选与共用库存，一次计划、一次付款、一次重算；空库存由预览早退。
  const options = autoSelect ? { floors, ordered: true }
    : { floors, ordered: true, itemId: fixed, epsilon: 1e-12 }
  const plan = feedDisciplesAuto(state, derived, eligibleIds, options)
  const fedTotal = plan.applied ? plan.quantity : 0
  if (fedTotal > 0) pushLog(state, `自动服丹：为弟子补入 ${fedTotal} 份丹药。`, 'info')
  return fedTotal
}

/** 是否有任一自动培养开关具备本次前置（用于切片/触发，不表示一定买得起）。 */
export function discipleAutomationActive(state, derived) {
  const s = state.settings || {}
  if (s.autoDiscipleWash === true && (state.worlds?.marrow?.level || 0) > 0) return true
  if (s.autoDisciplePill === true && derived.discipleTrainingUnlocked && daoLevel(state, 'pillHall') > 0 &&
    (s.autoDisciplePillItem !== 'auto' || daoLevel(state, 'gradualPills') > 0)) return true
  if (s.autoBreakthrough === true && derived.autoDiscipleBreakthroughUnlocked) return true
  return false
}

/**
 * E.3 统一自动处理点：任何子开关独立生效；每个自动处理点按 洗髓→补修→尝试突破 顺序。
 * 付费前重新计算资格与余额；无变化/无料/上限即退出，不递归、不零时间重调。
 * 在线 tick 与有效离线的同一 advanceDiscipleGrowth 都会调用本入口。
 */
export function discipleAutomationStep(state, derived, random = () => gameRandom(state)) {
  const result = { washed: 0, fed: 0, success: 0, failed: 0, skipped: 0 }
  if (!discipleAutomationActive(state, derived)) return result
  result.washed = autoWashOnce(state, derived)
  result.fed = autoPillOnce(state, derived)
  if (state.settings?.autoBreakthrough === true && derived.autoDiscipleBreakthroughUnlocked) {
    const br = autoBreakthroughOnce(state, derived, random)
    result.success = br.success; result.failed = br.failed; result.skipped = br.skipped
  }
  return result
}

/** 真实自然修炼速率（含修行沃土与当前目标境界传承）；界面和培养边界共用。 */
export function discipleCultivationRate(state, member, training) {
  return (1 + (training?.[member.id] || 0)) * cultivationRate(member) * discipleSpeed(state) *
    (1 + effectiveHeritage(state, Math.min(10, (member?.realm || 0) + 1)).speed)
}

// 同一培养段内没有外部入库。上个处理点没有动作时，下一次可能的变化
// 是某人同时修满且结束调息。已就绪但缺料者等下个经济段再检查。
function nextBreakthroughDelay(state, derived, training) {
  let delay = Infinity
  if (!state.settings.autoBreakthrough || !derived.autoDiscipleBreakthroughUnlocked) return delay
  for (const member of state.disciples.members) {
    if (!autoBreakthroughAllowed(state, derived, member)) continue
    const gap = cultivationRequired(member.realm) - member.cultivation
    const wait = Math.max(member.cooldown, gap > 0 ? gap / discipleCultivationRate(state, member, training) : 0)
    if (wait > 0) delay = Math.min(delay, Math.ceil(wait - 1e-9))
  }
  return Math.max(1, delay)
}

export function advanceDiscipleGrowth(state, derived, seconds) {
  let remaining = seconds
  const speed = discipleSpeed(state), loyaltySpeed = loyaltyGrowthSpeed(state)
  const report = { washed: 0, fed: 0, success: 0, failed: 0, skipped: 0 }
  // B：速率逐人按当前目标境界的传承实时计算（突破后档位立刻变化）；实际修炼与切片共用同一速率。
  const training = derived.worldPlan?.training
  const memberSpeed = member => (1 + (training?.[member.id] || 0)) * speed * (1 + effectiveHeritage(state, Math.min(10, member.realm + 1)).speed)
  const auto = discipleAutomationActive(state, derived)
  // 在线 100ms 小步与离线 1s 步共用同一个可跨调用延续的自动相位：每累计满 1 秒处理一次。
  // 单次调用最多推进 64 个处理点（长离线仍为有界段）；超限后的剩余时间只保守修炼，不追补无限重试。
  const clockFrom = Number.isFinite(state.disciples.autoClock)
    ? Math.max(0, Math.min(1, state.disciples.autoClock)) % 1 : 0
  const epsilon = 1e-9
  let delay = 1 - clockFrom
  for (let ticks = 0; auto && remaining > epsilon && ticks < 64; ticks++) {
    if (remaining + epsilon < delay) break
    const slice = Math.min(remaining, delay)
    if (slice > 0) for (const member of state.disciples.members) cultivateDisciple(member, slice, memberSpeed(member), loyaltySpeed)
    remaining = Math.max(0, remaining - slice)
    const step = discipleAutomationStep(state, derived)
    for (const key of Object.keys(report)) report[key] += step[key] || 0
    if (remaining + epsilon < 1) break
    // 有人突破或消耗资源后，下一秒需要重新判断可用库存、传承、药力与重修。
    delay = step.success || step.failed || step.washed || step.fed ? 1 : nextBreakthroughDelay(state, derived, training)
  }
  if (remaining > epsilon) {
    for (const member of state.disciples.members) cultivateDisciple(member, remaining, memberSpeed(member), loyaltySpeed)
  }
  const phase = (clockFrom + seconds) % 1
  state.disciples.autoClock = auto && phase > epsilon && phase < 1 - epsilon ? phase : 0
  if ((state.invitations ?? 3) < invitationCapacity(state)) {
    state.invitationTimer = (state.invitationTimer || 0) + seconds
    const gained = Math.floor(state.invitationTimer / SAMSARA.invitationSeconds)
    state.invitations = Math.min(invitationCapacity(state), (state.invitations || 0) + gained)
    state.invitationTimer %= SAMSARA.invitationSeconds
  } else state.invitationTimer = 0
  return report
}

/**
 * 弟子自动前来：有空房就会陆续来人，不需要手动招募。
 * 每 arrivalInterval(derived) 秒来一名；住满则清零计时，扩建后重新开始算。
 * 离线推演时只计数不写日志，由 simulateOffline 汇总一条。
 * @returns {number} 本次来了几名
 */
export function recruitArrivals(state, derived, dt, { silent = false } = {}) {
  if (dt <= 0) return 0
  if (state.challenge?.active) { state.arrivalTimer = 0; return 0 }
  // 主动招募模式：停止免费来人，切回自动后重新计时（见 docs/DISCIPLE-PROGRESSION.md §2.5）。
  if (isManualRecruit(state, derived)) {
    state.arrivalTimer = 0
    return 0
  }
  if (derived.leaveChance > 0 || state.disciples.total >= derived.maxDisciples) {
    state.arrivalTimer = 0
    return 0
  }
  const timer = (state.arrivalTimer || 0) + dt
  const interval = arrivalInterval(derived)
  // 一次调用内宜居度不变，离开风险只由当前宜居度定死一个人口上限，
  // 因此可一次算完本轮该来几名，避免「每来一人就全量重算」在长离线里叠加成主要开销。
  const margin = CONFIG.HABITABILITY_LEAVE_MARGIN
  const safeTotal = Math.max(margin, Math.floor(margin + derived.habitability) + 1)
  const room = Math.max(0, Math.min(Math.floor(derived.maxDisciples), safeTotal) - state.disciples.total)
  const arrived = Math.max(0, Math.min(Math.floor(timer / interval), room))
  state.arrivalTimer = timer - arrived * interval
  const insight = daoLevel(state, 'insightRecruit'), grace = daoLevel(state, 'rootGrace')
  const quality = insight > 0 ? { tierWeights: recruitTalentWeights(null, insight) } : null
  const rootWeights = recruitRootWeights(grace)
  for (let i = 1; i <= arrived; i++) {
    const realm = rollRecruitRealm(state.disciples, RECRUIT_TIER_MAP.small, state.realm, daoLevel(state, 'recruitment'))
    const member = newDisciple(state.disciples, null, { realm, quality, includeHunting: isModuleEnabled(state, 'hunting'), rootWeights })
    cultivateDisciple(member, Math.min(dt, timer - i * interval), discipleSpeed(state) * (1 + effectiveHeritage(state, Math.min(10, member.realm + 1)).speed), loyaltyGrowthSpeed(state))
    state.disciples.members.push(member)
  }
  if (arrived > 0) {
    autoAssignTalentJobs(state)
    recountDisciples(state.disciples)
    state.stats.recruits += arrived
    if (!silent) {
      const newcomers = state.disciples.members.slice(-arrived)
      const roots = newcomers.map(member => SPIRITUAL_ROOT_MAP[member.spiritualRoot].name).join('、')
      pushLog(state, `${arrived === 1 ? '一名' : arrived + '名'}弟子慕名而来（${roots}；门中现有 ${state.disciples.total} 人）`, 'good')
    }
    recompute(state, derived)
  }
  // 住满了就把计时清零：扩建之后重新开始算，不会立刻蹦出一个人
  if (derived.leaveChance > 0 || state.disciples.total >= derived.maxDisciples) state.arrivalTimer = 0
  return arrived
}

/** 主动招募预览：礼聘档位的花费、起点境界区间与可招募状态（见 docs/DISCIPLE-PROGRESSION.md §2.5）。 */
export function recruitPreview(state, derived, tierId) {
  const tier = RECRUIT_TIER_MAP[tierId]
  if (!tier) return null
  // 报价是金额：数据表里的字面值是 Number，进金额域前统一构造为 Decimal。
  const cost = Object.fromEntries(Object.entries(recruitCost(tier, state.realm)).map(([res, amount]) => [res, money(amount)]))
  const range = recruitRealmRange(tier, state.realm, daoLevel(state, 'recruitment'))
  const risk = derived.leaveChance > 0
  const full = !risk && state.disciples.total >= derived.maxDisciples
  const blockReason = state.challenge?.active ? 'challenge' : (state.invitations ?? 3) < 1 ? 'invitation' : risk ? 'risk' : full ? 'full' : null
  return { tierId, tier, cost, realmMin: range.min, realmMax: range.max,
    realmRangeText: range.min === range.max ? REALMS[range.min]?.name || '凡体'
      : `${REALMS[range.min]?.name || '凡体'}～${REALMS[range.max]?.name || '凡体'}`,
    ready: !blockReason, blockReason,
    status: blockReason === 'challenge' ? '全员挑战只补员' : blockReason === 'invitation' ? '礼聘机会恢复中' : risk ? '宜居度不足，暂缓招募' : full ? '居所已满' : '可招募',
    affordable: canAfford(state, cost) }
}

/** 主动招募一名弟子：满员／离开风险／未解锁或付不起则不执行、不扣料。 */
export function recruitDisciple(state, derived, tierId) {
  return withResourceAction(state, { type: 'recruitDisciple', id: tierId }, () => {
    if (!isManualRecruit(state, derived)) return { recruited: 0, reason: 'locked' }
    const preview = recruitPreview(state, derived, tierId)
    if (!preview) return { recruited: 0, reason: 'unknown' }
    if (preview.blockReason) return { recruited: 0, reason: preview.blockReason }
    if (!preview.affordable) return { recruited: 0, reason: 'insufficient' }
    payCost(state, preview.cost)
    state.invitations = Math.max(0, (state.invitations ?? 3) - 1)
    const realm = rollRecruitRealm(state.disciples, preview.tier, state.realm, daoLevel(state, 'recruitment'))
    const insight = daoLevel(state, 'insightRecruit'), grace = daoLevel(state, 'rootGrace')
    const quality = { tierWeights: recruitTalentWeights(preview.tier, insight), countWeights: preview.tier.countWeights }
    const member = newDisciple(state.disciples, null, { realm, quality, includeHunting: isModuleEnabled(state, 'hunting'), rootWeights: recruitRootWeights(grace) })
    state.disciples.members.push(member)
    autoAssignTalentJobs(state)
    recountDisciples(state.disciples)
    state.stats.recruits += 1
    pushLog(state, `礼聘${preview.tier.name}：${member.name}入我山门（${REALMS[member.realm].name}·${SPIRITUAL_ROOT_MAP[member.spiritualRoot].name}）`, 'good')
    recompute(state, derived)
    return { recruited: 1, member, cost: preview.cost }

  })
}

export function clearJobs(state, derived) {
  for (const member of state.disciples.members) member.roleId = null
  recountDisciples(state.disciples)
  recompute(state, derived)
}

/** 个人护道预览：按目标境界的材料与加成，以及是否已护道。 */
export function discipleAidPreview(state, member) {
  const target = member.realm + 1
  const meta = DISCIPLE_AIDS[target]
  // 材料是金额：数据表里是 Number，预览与实付共用同一份 Decimal 报价。
  const cost = meta
    ? Object.fromEntries(Object.entries(meta.cost).map(([res, amount]) => [res, money(amount).times(1 - 0.05 * daoLevel(state, 'personalAidThrift'))]))
    : {}
  return { target, cost, bonus: meta?.bonus || 0, pending: (member.aidBonus || 0) > 0,
    available: !!meta, affordable: meta ? canAfford(state, cost) : false }
}

/** 为指定弟子预付个人护道材料；已护道或到顶者跳过，材料不足即停止、不超支。 */
export function applyDiscipleAid(state, derived, ids) {
  return withResourceAction(state, { type: 'applyDiscipleAid', id: null }, () => {
    const selected = new Set(ids)
    const result = { applied: 0, skipped: 0, insufficient: false }
    for (const member of state.disciples.members) {
      if (!selected.has(member.id)) continue
      if (member.aidBonus > 0) { result.skipped++; continue }
      const preview = discipleAidPreview(state, member)
      if (!preview.available) { result.skipped++; continue }
      if (!preview.affordable) { result.insufficient = true; break }
      payCost(state, preview.cost)
      member.aidBonus = preview.bonus
      result.applied++
    }
    recompute(state, derived)
    return result

  })
}

/**
 * 重点名单：仅作排序与执行依据（自动突破优先结算重点人选），不改变产出、口粮、概率或费用。
 * 纯组织性标记，无经济影响，不需重算经济；随保存、导出与离线副本保留，旧档默认非重点。
 */
export function setDiscipleFocus(state, derived, ids, value) {
  const selected = new Set(ids)
  const on = value === true
  let changed = 0
  for (const member of state.disciples.members) {
    if (selected.has(member.id) && (member.focus === true) !== on) { member.focus = on; changed++ }
  }
  return changed
}
