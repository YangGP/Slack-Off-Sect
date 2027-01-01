/** P1成对测量：同一产业策略，只按显式参数改变护道、随机、香火或上线频率。 */
import { createInitialState, resetForAscension, resetForReincarnation } from '../../src/game/state.js'
import { setGameContext, runtimeCounters, restoreRuntimeCounters } from '../../src/game/context.js'
import { CRAFTS, craftCost } from '../../src/data/crafts.js'
import { CULTIVATION_MAP, FAITH_UPGRADE_MAP } from '../../src/data/faith.js'
import { EVENT_MAP } from '../../src/data/events.js'
import { daoReward, daoContributions, SAMSARA, DAO_PERK_MAP } from '../../src/data/samsara.js'
import { KARMA_PERK_MAP } from '../../src/data/karmaShop.js'
import { ASCEND_REALM_INDEX, BREAKTHROUGH_AIDS, REINCARNATE_REALM_INDEX } from '../../src/data/realms.js'
import { housingSnapshot, nextHome } from './housing.mjs'
import * as E from '../../src/game/engine.js'
import { createBot } from '../player-bot.mjs'
import { createOptimizer } from '../optimizer-bot.mjs'
import { economyAssessment } from './pacing-economy.mjs'
import { createResourceRecorder } from './resource-recorder.mjs'
import { createSeededRandom } from './measurement-state.mjs'
import { observeParticleOutput } from './particle-output.mjs'
import { existsSync, copyFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { progressionDiagnostics } from '../progression-diagnostics.mjs'

export const PACING_STRATEGY = 'housing-karma-v2'
const epoch = Date.UTC(2026, 9, 18)
const num = E.moneyToNumber
const numbers = map => Object.fromEntries(Object.entries(map || {}).map(([id, value]) => [id, num(value)]))
const facilities = ['splitArray', 'polarizeArray', 'annihilationFurnace']
const visitIntervals = { active: 120, quarter: 900, hourly: 3600, three: 28800, waking: 86400 }
const argumentNames = {
  wallSeconds: 'wall-seconds', totalWallSeconds: 'total-wall-seconds', traceLimit: 'trace-limit', decisionSeconds: 'decision-seconds',
  batchActions: 'batch-actions', reincarnateRealm: 'reincarnate-realm', reincarnatePopulation: 'reincarnate-population',
  reincarnatePreparation: 'reincarnate-preparation', stopRealm: 'stop-realm',
  sampleSeconds: 'sample-seconds', stopAfterReincarnation: 'stop-after-reincarnation', contentBalance: 'content-balance',
  shop: 'shop', shopKarmaBudget: 'shop-karma-budget', shopDaoBudget: 'shop-dao-budget',
  ascendDelay: 'ascend-delay', reincarnatePolicy: 'reincarnate-policy', endMode: 'end-mode',
  disciple: 'disciple', eventSnapshots: 'event-snapshots', facilityCaps: 'facility-caps', mindSeal: 'mind-seal',
}
const argumentKeys = Object.fromEntries(Object.entries(argumentNames).map(([key, name]) => [name, key]))

export function pacingOptions(args = []) {
  const result = { hours: 168, seed: 1, outcomes: 'natural', aids: 'full', faith: 'off', visits: 'active',
    events: 0, lives: 1, wallSeconds: 600, totalWallSeconds: 0, traceLimit: 1000, projects: 'stage', labor: 'reference', specialization: 'on', reserve: 'legacy', decisionSeconds: 5, batchActions: 1,
    reincarnations: 0, reincarnateRealm: REINCARNATE_REALM_INDEX, reincarnatePopulation: 0,
    reincarnatePreparation: 'none', stopRealm: 0, details: 'full', record: false,
    sampleSeconds: 1800, stopAfterReincarnation: false, contentBalance: false, shop: 'none', shopKarmaBudget: 0, shopDaoBudget: 0,
    ascendDelay: 0, reincarnatePolicy: 'planned', endMode: 'settlements', disciple: 'off', eventSnapshots: false,
    facilityCaps: 'default', mindSeal: 'off', bot: 'reference' }
  for (const arg of args) {
    const match = /^--([a-z-]+)=(.+)$/.exec(arg)
    if (!match) throw Error(`无效测量参数：${arg}`)
    const key = argumentKeys[match[1]] || match[1]
    if (!Object.hasOwn(result, key)) throw Error(`未知测量参数：${match[1]}`)
    if (typeof result[key] === 'boolean' && !['true', 'false', '1', '0'].includes(match[2])) throw Error(`无效布尔参数：${key}`)
    result[key] = typeof result[key] === 'boolean' ? (match[2] === '1' || match[2] === 'true') : typeof result[key] === 'number' ? Number(match[2]) : match[2]
  }
  if (!args.some(arg => arg.startsWith('--total-wall-seconds='))) result.totalWallSeconds = result.wallSeconds
  if (!['reference', 'optimizer'].includes(result.bot)) throw Error('未知机器人')
  if (result.bot === 'optimizer' && (result.decisionSeconds !== 5 || result.batchActions !== 1 ||
      result.visits !== 'active' || result.reincarnatePreparation !== 'none' || result.shop === 'fixed' ||
      result.contentBalance || result.mindSeal !== 'off' || result.eventSnapshots || result.ascendDelay !== 0 ||
      result.labor !== 'reference')) throw Error('optimizer 要求连续在线、每 5 秒单次操作，不能混用批量或派生策略')
  if (!Number.isFinite(result.hours) || result.hours <= 0 || result.hours > 8760 ||
    !Number.isInteger(result.seed) || result.seed < 0 || result.seed > 0xffffffff ||
    !['natural', 'guaranteed'].includes(result.outcomes) || !['none', 'full'].includes(result.aids) ||
    !['off', 'growth'].includes(result.faith) || !Object.hasOwn(visitIntervals, result.visits) ||
    ![0, 1].includes(result.events) || !Number.isInteger(result.lives) || result.lives < 1 || result.lives > 5 ||
    !Number.isFinite(result.wallSeconds) || result.wallSeconds <= 0 || result.wallSeconds > 7200 ||
    !Number.isFinite(result.totalWallSeconds) || result.totalWallSeconds <= 0 || result.totalWallSeconds > 604800 ||
    !Number.isInteger(result.traceLimit) || result.traceLimit < 0 || result.traceLimit > 10000 ||
    !['stage', 'none'].includes(result.projects) || !['reference', 'active'].includes(result.labor) ||
    !['on', 'off'].includes(result.specialization) || !['legacy', 'ready'].includes(result.reserve) ||
    !Number.isInteger(result.decisionSeconds) || result.decisionSeconds < 5 || result.decisionSeconds > 3600 ||
    !Number.isInteger(result.batchActions) || result.batchActions < 1 || result.batchActions > 24 ||
    !Number.isInteger(result.reincarnations) || result.reincarnations < 0 || result.reincarnations > 3 ||
    !Number.isInteger(result.reincarnateRealm) || result.reincarnateRealm < REINCARNATE_REALM_INDEX || result.reincarnateRealm >= ASCEND_REALM_INDEX ||
    !Number.isSafeInteger(result.reincarnatePopulation) || result.reincarnatePopulation < 0 || result.reincarnatePopulation > 100000 ||
    (result.reincarnatePopulation > 0 && !result.reincarnations) ||
    !['none', 'faith'].includes(result.reincarnatePreparation) ||
    !Number.isInteger(result.stopRealm) || result.stopRealm < 0 || result.stopRealm > ASCEND_REALM_INDEX ||
    result.stopRealm > 0 && (result.reincarnations > 0 || result.lives > 1) ||
    !['full', 'decisions'].includes(result.details) || typeof result.record !== 'boolean' ||
    !Number.isInteger(result.sampleSeconds) || result.sampleSeconds < 60 || result.sampleSeconds > 1800 ||
    typeof result.contentBalance !== 'boolean' || !['none','open','fixed','plan'].includes(result.shop) ||
    !Number.isFinite(result.shopKarmaBudget) || result.shopKarmaBudget < 0 ||
    !Number.isFinite(result.shopDaoBudget) || result.shopDaoBudget < 0 ||
    !Number.isFinite(result.ascendDelay) || result.ascendDelay < 0 || result.ascendDelay > 1 ||
    !['planned', 'always'].includes(result.reincarnatePolicy) ||
    !['settlements', 'window'].includes(result.endMode) || !['off', 'standard', 'natural'].includes(result.disciple) ||
    !['off', 'control', 'priority'].includes(result.mindSeal) ||
    typeof result.eventSnapshots !== 'boolean' ||
    !/^(default|(?:splitArray|polarizeArray|annihilationFurnace):\d+(?:,(?:splitArray|polarizeArray|annihilationFurnace):\d+)*)$/.test(result.facilityCaps) ||
    result.endMode === 'window' && (result.stopAfterReincarnation || result.stopRealm > 0) ||
    result.reincarnatePolicy === 'always' && (result.stopAfterReincarnation || result.stopRealm > 0) ||
    result.stopAfterReincarnation && (result.reincarnations < 1 || result.stopRealm > 0)) throw Error('测量参数超出允许范围')
  return result
}

/** 恢复只调整计算预算，保留观察窗口、目标与随机流。 */
export function configurePacingResume(checkpoint, args = []) {
  const overrides = {}, allowed = new Set(['wall-seconds', 'total-wall-seconds'])
  for (const arg of args) {
    const match = /^--([a-z-]+)=(.+)$/.exec(arg)
    if (!match || !allowed.has(match[1]) || Object.hasOwn(overrides, match[1])) throw Error('恢复仅允许唯一的单次／累计计算预算')
    overrides[match[1]] = match[2]
  }
  const previousTotal = checkpoint.options.totalWallSeconds ?? checkpoint.options.wallSeconds
  const options = pacingOptions(Object.entries({ ...checkpoint.options, totalWallSeconds: previousTotal,
    ...Object.fromEntries(Object.entries(overrides).map(([key, value]) => [argumentKeys[key], Number(value)])) })
    .map(([key, value]) => `--${argumentNames[key] || key}=${value}`))
  if (options.totalWallSeconds < previousTotal) throw Error('恢复不能减少累计预算')
  return { ...checkpoint, options, budgetChange: options.totalWallSeconds === previousTotal ? null : {
    previousTotalWallSeconds: previousTotal, totalWallSeconds: options.totalWallSeconds,
    atGameSeconds: checkpoint.simulator.elapsed, wallSpent: checkpoint.simulator.wallSpent } }
}

export function pacingBudgetReason(options, previousSpent, callSpent) {
  if (previousSpent + callSpent >= options.totalWallSeconds) return 'total-wall-budget'
  if (callSpent >= options.wallSeconds) return 'wall-budget'
  return null
}

/** 阶段项目不依赖突破结果，成对样本共用；这里只表达玩家投资，不改游戏数据。 */
export function stageProjects(realm, enabled = true) {
  if (!enabled) return []
  if (realm === 5) return [{ id: 'splitArray', count: 1 }]
  if (realm === 6 || realm === 7) return facilities.map(id => ({ id, count: 1 }))
  if (realm >= 8) return facilities.map(id => ({ id, count: 2 }))
  return []
}

/** 审计与回归共用真实转世结算，不赠送资源、不模拟获得道果。 */
export function reincarnatePacingState(state, derived) {
  if (!E.canReincarnate(state)) return null
  const gain = E.reincarnationGain(state, derived)
  const expected = state.karma.plus(gain), dao = state.dao
  const count = state.stats.reincarnations + 1
  resetForReincarnation(state, gain)
  E.recompute(state, derived)
  if (!state.karma.eq(expected) || !state.resources.karma.eq(expected) ||
    !state.dao.eq(dao) || !state.resources.dao.eq(dao) || state.stats.reincarnations !== count ||
    state.realm !== 0 || state.disciples.total || state.disciples.members.length || derived.maxDisciples || !E.lifeInsightOf(state).isZero()) {
    throw Error('转世结算状态不一致，不能标记完成')
  }
  return gain
}

/** G.2 测量用结算前快照：道果口径可由 T、基础 1、K 与逐人有效贡献复算，金额保留精确字符串。 */
export function daoBreakdown(state) {
  const rows = daoContributions(state)
  const members = new Map(state.disciples.members.map(member => [member.id, member]))
  const total = rows.reduce((sum, row) => sum.plus(E.money(row.effective)), E.ZERO)
  const reward = daoReward(state)
  return {
    T: total.toString(), TNumber: num(total), population: state.disciples.total, memberCount: rows.length,
    base: 1, K: SAMSARA.daoCoefficient, reward: reward.toString(), bonus: reward.minus(1).toString(),
    rows: rows.map(row => ({
      id: row.id, name: row.name, entryRealm: row.entryRealm, realm: row.realm,
      entryRoot: members.get(row.id)?.entryRoot ?? null, spiritualRoot: members.get(row.id)?.spiritualRoot ?? null,
      peakProgress: members.get(row.id)?.peakProgress ?? null, base: E.money(row.base).toString(), loyalty: row.loyalty,
      effective: E.money(row.effective).toString(), share: E.money(row.share).toString(),
    })),
  }
}

/** 与界面相同的真实飞升结算；贡献道果必须在清空弟子前读取。 */
export function ascendPacingState(state, derived) {
  if (!E.canAscend(state)) return null
  const gain = E.ascensionGain(state, derived), daoGain = daoReward(state)
  const breakdown = daoBreakdown(state)
  const expectedKarma = state.karma.plus(gain), expectedDao = state.dao.plus(daoGain)
  const expectedCount = state.stats.ascensions + 1
  resetForAscension(state, gain)
  E.recompute(state, derived)
  const verified = state.karma.eq(expectedKarma) && state.dao.eq(expectedDao) &&
    state.resources.karma.eq(state.karma) && state.resources.dao.eq(state.dao) &&
    state.stats.ascensions === expectedCount && state.realm === 0 && E.lifeInsightOf(state).isZero() &&
    state.disciples.total === 0 && state.disciples.members.length === 0 && derived.maxDisciples === 0
  if (!verified) throw Error('飞升结算状态不一致，不能标记完成')
  return { gain, daoGain, verified, breakdown }
}

// 数值测试专用购买计划（只调用真实购买 API，不写入游戏数据）。
export const DAO_PLAN = {
  initial: ['cultivation', 'loyalty', 'breakthrough', 'pillHall', 'gradualPills'],
  rounds: ['cultivation', 'breakthrough', 'loyalty', 'book'],
  max: { cultivation: 20, loyalty: 10, breakthrough: 10, pillHall: 1, gradualPills: 1 },
}
for (const [plan, ids] of Object.entries({ initial: DAO_PLAN.initial, rounds: DAO_PLAN.rounds.filter(id => id !== 'book') })) {
  for (const id of ids) if (!DAO_PERK_MAP[id]) throw Error(`测量购买计划 ${plan} 引用了已删除或未知的道果权益：${id}`)
}
const DISCIPLE_SETTING_KEYS = ['autoBreakthrough', 'autoBreakthroughCap', 'autoBreakthroughScope', 'disciplePolicy',
  'disciplePolicyFocus', 'autoDisciplePill', 'autoDisciplePillItem', 'autoDiscipleWash', 'autoDiscipleWashTarget',
  'autoDiscipleGuard', 'discipleReserves', 'trainingQiFloorSeconds', 'sectBreakthroughReserve',
  'finalPreparationReserveCount', 'autoTalentJobs']
const plain = value => JSON.parse(JSON.stringify(value ?? null))
const discipleEvidence = (state, derived) => {
  const members = state.disciples.members || []
  const byRealm = {}, byRoot = {}, byRole = {}
  for (const member of members) {
    byRealm[member.realm] = (byRealm[member.realm] || 0) + 1
    byRoot[member.spiritualRoot] = (byRoot[member.spiritualRoot] || 0) + 1
    const role = member.roleId || 'idle'
    byRole[role] = (byRole[role] || 0) + 1
  }
  return {
    total: state.disciples.total, listed: members.length, byRealm, byRoot, byRole,
    heritageCounts: plain(state.disciples.heritage?.counts || []),
    heritageFirst: plain(state.samsara.heritage?.first || {}), books: plain(state.samsara.books || {}),
    automationActive: E.discipleAutomationActive ? E.discipleAutomationActive(state, derived) : null,
    members: members.map(member => ({ id: member.id, name: member.name, realm: member.realm, entryRealm: member.entryRealm,
      root: member.spiritualRoot, roleId: member.roleId, loyalty: member.loyalty, cultivation: member.cultivation,
      lifetimeCultivation: member.lifetimeCultivation })).sort((a, b) => a.id - b.id),
  }
}

export function measurePacing(input = {}, progress = () => {}, control = {}) {
  const saved = control.resume?.simulator
  input = control.resume?.options || input
  const options = pacingOptions(Object.entries(input).map(([key, value]) =>
    `--${argumentNames[key] || key}=${value}`))
  const started = performance.now()
  const wallBudgetChanges = [...(saved?.wallBudgetChanges || [])]
  if (control.resume?.budgetChange) wallBudgetChanges.push(control.resume.budgetChange)
  let elapsed = 0, now = epoch, lastAttempt = -1, activeSeconds = 0, cappedSeconds = 0
  let life = 1, lifeStart = 0, stopReason = 'horizon'
  let previousObservation = null, previousTraceKey = null, nextDecisionAt = 0, interactionCount = 0
  const state = saved?.state || createInitialState(now), derived = saved?.derived || E.createDerived()
  // 初始余额仅用于无流水的短期对照，正式测定与恢复沿用原始状态。
  if (control.initialKarma != null) {
    if (saved || options.record || E.money(control.initialKarma).lt(0)) throw Error('初始仙缘参数无效')
    state.karma = state.resources.karma = E.money(control.initialKarma)
  }
  const recorder = options.record ? createResourceRecorder({ options, root: control.recordRoot, resume: control.derived ? null : control.resume,
    runInfo: control.runInfo, ...control.recorderOptions }) : null
  if (recorder) control.onRecording?.(recorder.dir)
  // 事件和突破使用独立随机流，不让事件抽签改变成对样本的突破随机序列。
  const eventRandom = createSeededRandom((options.seed ^ 0x9e3779b9) >>> 0, saved?.eventRng), breakthroughRandom = createSeededRandom(options.seed, saved?.breakthroughRng)
  let mode = 'online'
  const firstOutput = {}
  let settlementEnd = 0
  const productionObserver = observeParticleOutput(recorder?.observer, id => {
    firstOutput[`${life}:${id}`] ??= settlementEnd
  })
  const context = { now: () => now, random: eventRandom, resourceObserver: recorder && productionObserver }
  setGameContext(state, context)
  if (!saved) E.recompute(state, derived)
  const firstReach = {}, firstReadiness = {}, attempts = [], ascensions = [], reincarnations = [], deaths = [], checkpoints = [], trace = []
  const exposure = {}, firstFacilities = {}, faithActions = []
  const lastResourceReady = {}
  const continuousReady = {}
  const decisionSummary = { reserveCounts: {}, researchSpending: {}, buildingSpending: {}, breakthroughSpending: {}, buildingsBought: {}, particleInvestments: [], immortalInvestments: [] }
  const adviceActions = []
  const shopActions = []
  const shopPlan = saved?.shopPlan ? plain(saved.shopPlan) : { stage: 'initial', initialCursor: 0, cursor: 0, rounds: 0, lastBlocked: null, karmaCursor: 0, spentKarma: '0', spentDao: '0' }
  const shopPlanLedger = saved?.shopPlanLedger ? plain(saved.shopPlanLedger) : { skips: [], initial: [], rounds: [] }
  const automationEvidence = saved?.automationEvidence ? plain(saved.automationEvidence) : {}
  const automationActions = saved?.automationActions ? plain(saved.automationActions) : []
  const eventSnapshots = saved?.eventSnapshots ? plain(saved.eventSnapshots) : []
  let lastLogSeq = saved?.lastLogSeq ?? 0
  let ascendReadyAt = saved?.ascendReadyAt ?? null
  let ascendReadinessSnapshot = saved?.ascendReadinessSnapshot ?? 0
  let adviceSignature = saved?.adviceSignature ?? null
  let adviceRecipeKey = saved?.adviceRecipeKey ?? null
  let execution = saved?.execution ? plain(saved.execution) : null
  let derivedInfo = saved?.derivedMeta ?? control.derived ?? null
  const recordInvestment = (quote, flow) => {
    if (!quote) return
    const immortal = quote.resource === 'immortalForce'
    decisionSummary[immortal ? 'immortalInvestments' : 'particleInvestments'].push({ seconds: elapsed, realm: state.realm, life,
      kind: quote.kind, id: quote.id, count: E.countOf(state, immortal ? quote.id : 'splitArray'), cost: numbers(quote.cost),
      ...(immortal ? { immortalRateBefore: num(flow.immortalRateBefore), immortalRateAfter: num(flow.immortalRateAfter) }
        : { particleRateBefore: num(flow.particleRateBefore), particleRateAfter: num(flow.particleRateAfter) }),
      directSeconds: quote.directSeconds, estimatedSeconds: quote.estimatedSeconds,
      estimatedSavedSeconds: quote.savedSeconds })
  }
  const addSpending = (target, cost) => {
    for (const [id, amount] of Object.entries(cost || {})) target[id] = E.money(target[id]).plus(amount)
  }
  let traceDropped = 0, decisionCount = 0, buildDecision = null, decision = null
  let lastProgressAt = 0, maxActionGapSeconds = 0, pendingStorageMilestone = null
  const firstAcquired = { upgrades: {}, buildings: {} }
  const storageMilestones = {}
  let firstDaoHeart = null, spentFaith = E.ZERO, spentVow = E.ZERO, spentDaoHeart = E.ZERO
  const nextOptions = () => options.aids === 'full' && state.realm >= 3
    ? Object.fromEntries(E.breakthroughPreview(state, derived).availableAids.map(aid => [aid.id, true])) : {}
  const need = () => E.breakthroughPreview(state, derived, nextOptions()).cost
  const projects = () => stageProjects(state.realm, options.projects === 'stage')
  const resourceGoals = () => options.projects === 'stage' && state.realm === 8 ? { ascensionSeal: 1 } : null
  const produced = id => firstOutput[`${life}:${id}`] != null
  const beginSettlement = end => {
    settlementEnd = end
    // 轻量模拟仅在需要收集投产证据时启用资源观察，正式流水始终转发。
    if (!recorder) context.resourceObserver = E.countOf(state, 'splitArray') &&
      (!produced('qiParticle') || !produced('yangParticle') || !produced('yinParticle')) ? productionObserver : null
  }
  const projectBlocker = () => {
    if (options.projects === 'none') return null
    for (const p of projects()) if (E.countOf(state, p.id) < p.count) return 'building:' + p.id
    if (state.realm >= 5 && !produced('qiParticle')) return 'output:qiParticle'
    if (state.realm >= 6 && !produced('yangParticle')) return 'output:yangParticle'
    if (state.realm >= 6 && !produced('yinParticle')) return 'output:yinParticle'
    if (state.realm >= 8 && !E.moneyIsPositive(state.peak.ascensionSeal)) return 'output:ascensionSeal'
    return null
  }
  const projectReady = () => projectBlocker() == null
  const snapshot = () => ({ seconds: elapsed, life, realm: state.realm, population: state.disciples.total,
    housing: housingSnapshot(state, derived),
    jobs: { ...state.disciples.jobs }, upkeep: num(derived.upkeep), netQi: num(derived.netQi),
    resources: numbers(state.resources), capacity: numbers(derived.max), unlimitedCapacity: Object.keys(derived.max).filter(id => !derived.max[id].isFinite()), rates: numbers(derived.rates), net: numbers(derived.net),
    buildings: Object.fromEntries(Object.entries(state.buildings).map(([id, entry]) => [id, { ...entry }])),
    upgrades: { ...state.upgrades }, karma: num(state.karma), dao: num(state.dao), lifeInsight: num(E.lifeInsightOf(state)),
    moneyExact: { karma: state.karma.toString(), dao: state.dao.toString() },
    karmaMult: num(derived.karmaMult), karmaStorageMult: num(derived.karmaStorageMult),
    rebirthStats: { reincarnations: state.stats.reincarnations, ascensions: state.stats.ascensions, deaths: state.stats.breakthroughDeaths },
    faith: { rituals: { ...state.faithProgression.rituals }, cultivation: { ...state.faithProgression.cultivation },
      totalDaoHeart: num(E.totalDaoHeart(state)) }, next: numbers(need()),
    perks: {
      shopOpen: !!state.samsara.shopOpen, automation: !!state.samsara.automation,
      daoLevels: Object.fromEntries([...DAO_PLAN.initial].map(id => [id, E.daoLevel(state, id)])),
      pillAssimilation: E.daoLevel(state, 'pillAssimilation'), measuredNurture: E.daoLevel(state, 'measuredNurture'),
      books: plain(state.samsara.books || {}), heritage: plain(state.samsara.heritage || {}),
      daoSpent: num(state.samsara.spent), karmaLevels: Object.fromEntries(['pastLifeWisdom', 'artisanLegacy', 'archiveWorkflow'].map(id => [id, E.perkLevel(state, id)])),
    },
    settings: Object.fromEntries(DISCIPLE_SETTING_KEYS.map(key => [key, plain(state.settings[key])])),
    disciples: discipleEvidence(state, derived),
    processing: E.processingPlan(state, derived), diagnostics: progressionDiagnostics(state, derived, { cost: need() }) })
  const appendTrace = entry => {
    if (trace.length < options.traceLimit) trace.push(entry)
    else {
      traceDropped++
      // 保留前半开局与后半最新记录，不让长局只剩开局诊断。
      if (options.traceLimit > 1) {
        trace.splice(Math.floor(options.traceLimit / 2), 1)
        trace.push(entry)
      }
    }
  }
  const recordReadiness = () => {
    const ready = need()
    const readyKey = `${life}:${state.realm}`
    lastResourceReady[readyKey] ||= {}
    continuousReady[readyKey] ||= {}
    for (const [id, amount] of Object.entries(ready)) {
      const ok = E.moneyGte(state.resources[id] ?? E.ZERO, amount)
      if (ok && !continuousReady[readyKey][id]) lastResourceReady[readyKey][id] = elapsed
      if (!ok) delete lastResourceReady[readyKey][id]
      continuousReady[readyKey][id] = ok
    }
  }
  // 同一次操作可能先突破、再买房或重开。先记录刚到达境界时的名册。
  const recordReach = () => {
    const key = `${life}:${state.realm}`
    firstReach[key] ??= { seconds: elapsed, population: state.disciples.total, housing: housingSnapshot(state, derived) }
  }
  // 只读真实游戏日志，汇总自动培养实际发生的证据；不创建、不注入任何游戏奖励。
  const harvestAutomationLogs = () => {
    for (const entry of [...(state.log || [])].reverse()) {
      if (!(entry.id > lastLogSeq)) continue
      lastLogSeq = entry.id
      const text = String(entry.text || '')
      let kind = null, metric = null, amount = 0
      let match
      if ((match = /^自动突破：成功 (\d+) 人，失败 (\d+) 人/.exec(text))) {
        kind = 'autoBreakthrough'; metric = 'attempts'; amount = Number(match[1]) + Number(match[2])
        const key = `${life}:${state.realm}:${kind}`
        const row = automationEvidence[key] ||= { kind, life, realm: state.realm, count: 0, success: 0, failed: 0, firstSeconds: elapsed, samples: [] }
        row.count++; row.success += Number(match[1]); row.failed += Number(match[2]); row.lastSeconds = elapsed
        if (row.samples.length < 3) row.samples.push({ seconds: elapsed, text })
        continue
      }
      if ((match = /^自动服丹：为弟子补入 (\d+) 份丹药/.exec(text))) {
        kind = 'autoPill'; metric = 'fed'; amount = Number(match[1])
      } else if ((match = /^为 (\d+) 名弟子洗髓，消耗清灵髓 (.+?)，最高洗净至(.+?)。?$/.exec(text))) {
        kind = 'autoWash'; metric = 'members'; amount = Number(match[1])
      }
      if (!kind) continue
      const key = `${life}:${state.realm}:${kind}`
      const row = automationEvidence[key] ||= { kind, life, realm: state.realm, count: 0, fed: 0, members: 0, firstSeconds: elapsed, samples: [] }
      row.count++; row[metric] += amount; row.lastSeconds = elapsed
      if (row.samples.length < 3) row.samples.push({ seconds: elapsed, text })
    }
  }
  const observe = (kind, span = 0) => {
    harvestAutomationLogs()
    if (recorder) {
      recorder.observe(state, derived, now, progressionDiagnostics(state, derived, { cost: need(), moneyAsStrings: true }), { precision: kind === 'offline' ? 'approximate-boundaries' : 'sampled-5s', projectsReady: projectReady() })
    }
    recordReadiness()
    const cost = need()
    const missing = Object.keys(cost).filter(id => E.moneyLt(state.resources[id], cost[id]))
    const capacity = Object.keys(cost).filter(id => E.moneyLt(derived.max[id], cost[id]))
    if (previousObservation && span > 0) {
      const key = `${previousObservation.life}:${previousObservation.realm}:${kind}`
      const bucket = exposure[key] ||= { seconds: 0, shortagesSeconds: {}, capacitySeconds: {}, projectSeconds: 0 }
      bucket.seconds += span
      for (const id of previousObservation.missing) bucket.shortagesSeconds[id] = (bucket.shortagesSeconds[id] || 0) + span
      for (const id of previousObservation.capacity) bucket.capacitySeconds[id] = (bucket.capacitySeconds[id] || 0) + span
      if (previousObservation.insightOnly) bucket.insightOnlySeconds = (bucket.insightOnlySeconds || 0) + span
      if (!previousObservation.projectsReady) bucket.projectSeconds += span
    }
    for (const id of Object.keys(state.upgrades || {})) if (state.upgrades[id] && firstAcquired.upgrades[id] == null) firstAcquired.upgrades[id] = elapsed
    for (const [id, entry] of Object.entries(state.buildings || {})) if (entry?.count > 0 && firstAcquired.buildings[id] == null) firstAcquired.buildings[id] = elapsed
    maxActionGapSeconds = Math.max(maxActionGapSeconds, elapsed - lastProgressAt)
    previousObservation = { life, realm: state.realm, missing, capacity, projectsReady: projectReady(), insightOnly: missing.includes('insight') && missing.every(id => id === 'insight'), at: elapsed }
    recordReach()
    for (const id of facilities) if (E.countOf(state, id)) firstFacilities[`${life}:${id}`] ??= elapsed
    for (const id of ['qiEnergy', 'ascensionSeal']) {
      if (E.moneyIsPositive(state.resources[id])) firstOutput[`${life}:${id}`] ??= elapsed
    }
    if (firstDaoHeart == null && E.totalDaoHeart(state).gte(1)) firstDaoHeart = elapsed
  }
  const awaitingPopulation = () => options.reincarnatePolicy !== 'always' && reincarnations.length < options.reincarnations &&
    state.realm >= options.reincarnateRealm && state.disciples.total < options.reincarnatePopulation
  const attempt = () => {
    if (awaitingPopulation()) return false
    const readiness = firstReadiness[`${life}:${state.realm}`] ||= {}
    if (E.canAfford(state, E.realmCost(state, derived, state.realm + 1) || {})) readiness.baseSeconds ??= elapsed
    if (E.canAfford(state, need())) readiness.selectedSeconds ??= elapsed
    const blocker = projectBlocker()
    if (!blocker) readiness.projectsSeconds ??= elapsed
    else if (readiness.selectedSeconds != null && elapsed - readiness.selectedSeconds >= 86400) {
      readiness.projectDelay ??= { seconds: elapsed, blocker }
    }
    if (lastAttempt === elapsed || E.canAscend(state) || blocker || !E.canAfford(state, need())) return false
    lastAttempt = elapsed
    const beforeRealm = state.realm, beforeDeaths = state.stats.breakthroughDeaths
    const preview = E.breakthroughPreview(state, derived, nextOptions())
    recordReadiness()
    if (recorder) recorder.observe(state, derived, now, progressionDiagnostics(state, derived, { cost: need(), moneyAsStrings: true }))
    const before = { seconds: elapsed, life, realm: beforeRealm, target: beforeRealm + 1, cost: numbers(preview.cost),
      chance: preview.chance, deathRisk: preview.deathRisk, population: state.disciples.total, upkeep: num(derived.upkeep),
      resourceReadiness: recorder?.readiness || null }
    const beforeKarma = state.karma
    const housing = preview.deathRisk > 0 ? housingSnapshot(state, derived) : null
    const success = E.breakthrough(state, derived, nextOptions(), options.outcomes === 'guaranteed' ? () => 0 : breakthroughRandom)
    const death = state.stats.breakthroughDeaths > beforeDeaths
    addSpending(decisionSummary.breakthroughSpending, preview.cost)
    lastProgressAt = elapsed
    attempts.push({ ...before, success, result: death ? 'death' : success ? 'success' : state.realm < beforeRealm ? 'regression' : 'preserved' })
    if (death) {
      if (!state.karma.eq(beforeKarma.plus(preview.deathKarma)) || !state.resources.karma.eq(state.karma)) throw Error('身死仙缘与预览不一致')
      deaths.push({ ...before, housing, gain: num(preview.deathKarma), gainExact: preview.deathKarma.toString(),
        karmaAfter: num(state.karma), balanceAfter: state.karma.toString() })
      life++; lifeStart = elapsed
    }
    if (success || death) {
      recordReach()
      checkpoints.push(snapshot())
    }
    return success
  }
  // 等待弟子时把备料目标切换到住房，报表的境界费用仍取真实破境报价。
  let plannedHome = null
  const spendingGoal = () => awaitingPopulation() ? plannedHome?.cost ?? {} : need()
  const botProjects = () => !awaitingPopulation() ? projects()
    : plannedHome ? [{ id: plannedHome.id, count: E.countOf(state, plannedHome.id) + 1 }] : []
  const facilityCaps = options.facilityCaps === 'default' ? null : Object.fromEntries(
    options.facilityCaps.split(',').map(entry => { const [id, count] = entry.split(':'); return [id, Number(count)] }))
  const sealAids = options.aids === 'full' ? BREAKTHROUGH_AIDS[ASCEND_REALM_INDEX] : []
  const optimized = options.bot === 'optimizer'
  const bot = (optimized ? createOptimizer : createBot)(state, derived, { realmCost: spendingGoal, breakthrough: attempt,
    facilityCaps, mindSeal: options.mindSeal,
    sealQuote: () => sealAids.reduce((sum, aid) => sum.plus(aid.cost.ascensionSeal ?? 0),
      E.realmCost(state, derived, ASCEND_REALM_INDEX).ascensionSeal).toString(),
    particleInvestments: options.projects === 'stage',
    immortalInvestments: options.projects === 'stage',
    protectBreakthrough: options.reserve === 'ready',
    projects: botProjects, resourceGoals: () => awaitingPopulation() ? null : resourceGoals(),
    focusProjects: () => !awaitingPopulation() && projects().some(p => E.countOf(state, p.id) < p.count),
    upgrades: () => {
      const ids = options.faith === 'growth' && state.realm >= 4 ? ['vowPower'] : []
      // 标准培养只把原本的正常研究路径指向弟子培养解锁；仍由机器人通过真实研究与资源动作购买。
      if (options.disciple === 'standard') ids.push('mentorship', 'talentAssignment', 'adaptiveTeaching')
      return ids
    },
    allowUpgrade: u => (options.faith === 'growth' || !FAITH_UPGRADE_MAP[u.id]) &&
      (options.specialization === 'on' || !['forgeBatchStandards', 'artifactBatching', 'spiritArtifactBatching',
        'pillBatching', 'condensePillBatching', 'nineTurnBatching'].includes(u.id)),
    onDecision: value => {
      decision = value
      const source = value.reserveSource
      const key = source ? `${source.kind}:${source.id || source.target}` : 'none'
      decisionSummary.reserveCounts[key] = (decisionSummary.reserveCounts[key] || 0) + 1
      if (value.mindSeal) {
        const history = decisionSummary.mindSeal ||= []
        const status = { life, realm: state.realm, ...value.mindSeal }
        const { seconds, ...previous } = history.at(-1) || {}
        if (JSON.stringify(status) !== JSON.stringify(previous)) history.push({ seconds: elapsed, ...status })
      }
      if (value.research?.purchased) {
        addSpending(decisionSummary.researchSpending, value.research.cost); lastProgressAt = elapsed
        if (value.investment?.id === value.research.id) recordInvestment(value.investment, value.research)
      }
    },
    onBuildDecision: value => {
      buildDecision = value
      pendingStorageMilestone = ['warehouse', 'grotto'].includes(value.selected) && !storageMilestones[value.selected]
        ? { id: value.selected, seconds: elapsed, before: snapshot() }
        : null
    },
    onBuildResult: ({ id, cost, bought, particleRateBefore, particleRateAfter, immortalRateBefore, immortalRateAfter }) => {
      if (bought) {
        if (decision?.investment?.kind === 'building' && decision.investment.id === id) {
          recordInvestment(decision.investment, { particleRateBefore, particleRateAfter, immortalRateBefore, immortalRateAfter })
        }
        decisionSummary.buildingsBought[id] = (decisionSummary.buildingsBought[id] || 0) + 1
        addSpending(decisionSummary.buildingSpending, cost)
        lastProgressAt = elapsed
        if (pendingStorageMilestone?.id === id) {
          storageMilestones[id] = { seconds: pendingStorageMilestone.seconds, before: pendingStorageMilestone.before, after: snapshot() }
          pendingStorageMilestone = null
        }
      } else if (pendingStorageMilestone?.id === id) {
        pendingStorageMilestone = null
      }
    } })

  const fill = (id, amount, path = new Set()) => {
    const have = E.money(state.resources[id])
    if (have.gte(amount) || E.moneyLt(derived.max[id], amount) || path.has(id)) return
    const recipe = CRAFTS.find(c => c.out === id && E.isCraftUnlocked(state, c))
    if (!recipe) return
    const copies = E.moneyToCount(E.money(amount).minus(have).div(E.craftYield(derived, recipe)).ceil())
    const next = new Set(path).add(id)
    for (const [input, count] of Object.entries(craftCost(derived, recipe))) fill(input, E.money(count).times(copies), next)
    E.craft(state, derived, recipe.id, { times: copies })
  }
  const faithStep = () => {
    if (options.faith !== 'growth' || !E.canCondense(state)) return
    // 保留直接护道、近期研究和已请求成品的完整香火上游投入；剩余才凝愿。
    let reserve = E.money(spendingGoal().faith || 0)
    const addInputs = (id, amount, path = new Set()) => {
      if (path.has(id)) return
      const missing = E.moneyMax(0, E.money(amount).minus(state.resources[id] || 0))
      const recipe = CRAFTS.find(c => c.out === id && E.isCraftUnlocked(state, c))
      if (!recipe || missing.isZero()) return
      const copies = missing.div(E.craftYield(derived, recipe)).ceil()
      for (const [input, cost] of Object.entries(craftCost(derived, recipe))) {
        const total = E.money(cost).times(copies)
        if (input === 'faith') reserve = reserve.plus(total)
        else addInputs(input, total, new Set(path).add(id))
      }
    }
    for (const [id, amount] of Object.entries(spendingGoal())) addInputs(id, amount)
    reserve = E.moneyMax(reserve, decision?.reserveCost?.faith || 0, state.settings.craftReserves?.faith || 0)
    const spare = E.moneyMax(0, state.resources.faith.minus(reserve))
    let changed = false
    if (spare.gte(200) && E.moneyLt(state.resources.vow, 10000)) {
      const spent = E.moneyMin(spare, E.money(10000).minus(state.resources.vow).div(E.ONE.plus(E.vowGainFactor(state))))
      const result = E.condenseVow(state, spent)
      if (result.ok) { spentFaith = spentFaith.plus(result.spent); changed = true }
    }
    const buy = (kind, id) => {
      if (optimized && changed) return false
      const cost = kind === 'ritual' ? E.ritualCost(state, id) : kind === 'cultivation' ? E.cultivationCost(state, id) : E.money(FAITH_UPGRADE_MAP[id].cost.vow || 0)
      const ok = kind === 'ritual' ? E.buyRitual(state, id) : kind === 'cultivation' ? E.buyCultivation(state, id) : E.buyFaithUpgrade(state, id)
      if (ok) {
        if (kind === 'cultivation') spentDaoHeart = spentDaoHeart.plus(cost); else spentVow = spentVow.plus(cost)
        faithActions.push({ seconds: elapsed, life, kind, id, cost: num(cost) }); changed = true
      }
      return ok
    }
    // 首版有限投资：聚香5级、收愿1级、迎香礼；其后优先完整道心，避免无限购仪轨。
    if (E.ritualLevel(state, 'gatherIncense') < 5) buy('ritual', 'gatherIncense')
    if (!state.upgrades.incenseRite) buy('upgrade', 'incenseRite')
    if (E.ritualLevel(state, 'holdVows') < 1) buy('ritual', 'holdVows')
    if (!state.upgrades.greatVowScripture) buy('upgrade', 'greatVowScripture')
    if ((!optimized || !changed) && E.canAttest(state) && state.resources.vow.gte(10000)) {
      E.attestDaoHeart(state, 10000); changed = true
      if (firstDaoHeart == null && E.totalDaoHeart(state).gte(1)) firstDaoHeart = elapsed
    }
    for (const id of ['realmDevotion', 'tribulationVow', 'vowInsight', 'deathInsight', 'realmStability']) {
      if (E.cultivationLevel(state, id) < CULTIVATION_MAP[id].max && buy('cultivation', id)) break
    }
    if (changed) E.recompute(state, derived)
    return changed
  }
  const adviceStep = () => {
    if (!options.contentBalance || !derived.craftTargetsUnlocked) return
    const autoIds = Object.keys(state.autoCraft || {}).filter(id => state.autoCraft[id] === true && derived.availableCrafts.includes(id)).sort()
    const recipeKey = `${life}:${autoIds.join(',')}`
    if (adviceRecipeKey === recipeKey) return
    const advice = E.craftAdvice(state, derived)
    if (!advice || advice.signature === adviceSignature) return
    const reserveIds = advice.reserves.filter(row => row.selected).map(row => row.id)
    const targetIds = advice.targets.filter(row => row.selected).map(row => row.id)
    if (!reserveIds.length && !targetIds.length) { adviceSignature = advice.signature; adviceRecipeKey = recipeKey; return }
    const before = { reserves: numbers(state.settings.craftReserves), targets: numbers(state.craftTargets) }
    const ok = E.applyCraftAdvice(state, derived, { signature: advice.signature, reserveIds, targetIds })
    if (!ok) { adviceSignature = null; return }
    adviceSignature = advice.signature
    adviceRecipeKey = recipeKey
    adviceActions.push({ seconds: elapsed, life, realm: state.realm,
      reserveIds, targetIds,
      before, after: { reserves: numbers(state.settings.craftReserves), targets: numbers(state.craftTargets) },
      reason: 'auto-recipe-set-change' })
  }
  const shopStep = () => {
    if (options.shop === 'none') return
    if (!state.samsara.shopOpen) {
      const beforeDaoHeart = num(state.resources.daoHeart)
      if (E.openDaoShop(state, derived)) {
        shopActions.push({ seconds: elapsed, life, realm: state.realm, kind: 'open', costDaoHeart: 1,
          beforeDaoHeart, afterDaoHeart: num(state.resources.daoHeart) })
        if (optimized) return
      }
    }
    if (options.shop === 'fixed') {
      let karmaSpent = shopActions.filter(row => row.kind === 'karma').reduce((sum, row) => sum + row.cost, 0)
      for (const id of ['pastLifeWisdom', 'artisanLegacy', 'archiveWorkflow']) {
        if (E.perkLevel(state, id) > 0) continue
        const cost = E.perkCost(state, id)
        if (karmaSpent + num(cost) > options.shopKarmaBudget) continue
        if (E.buyKarmaPerk(state, id)) {
          E.recompute(state, derived)
          karmaSpent += num(cost)
          shopActions.push({ seconds: elapsed, life, realm: state.realm, kind: 'karma', id, cost: num(cost),
            balance: num(state.karma) })
        }
      }
      if (!state.samsara.shopOpen) return
      let daoSpent = shopActions.filter(row => row.kind === 'dao').reduce((sum, row) => sum + row.cost, 0)
      // 旧 fixed 仍只买各项首级；ID 必须来自当前商店，已删除的 efficientMentoring 不再参与购买。
      for (const id of DAO_PLAN.initial) {
        if (!DAO_PERK_MAP[id]) throw Error(`旧 fixed 计划引用了已删除或未知的道果权益：${id}`)
        if (E.daoLevel(state, id) > 0) continue
        const cost = E.daoPerkCost(state, id)
        if (daoSpent + num(cost) > options.shopDaoBudget) continue
        if (E.buyDaoPerk(state, derived, id)) {
          daoSpent += num(cost)
          shopActions.push({ seconds: elapsed, life, realm: state.realm, kind: 'dao', id, cost: num(cost),
            balance: num(state.dao) })
        }
      }
      return
    }
    if (options.shop !== 'plan') return
    // 仙缘计划与道果计划共用一次正常购买额度：先按 宿慧→百工→典藏 轮转，仙缘暂不可购时仍尝试道果计划。
    if (shopPlan.karmaCursor === undefined) shopPlan.karmaCursor = 0
    if (shopPlan.initialCursor === undefined) shopPlan.initialCursor = 0
    if (shopPlan.spentKarma === undefined) {
      shopPlan.spentKarma = shopActions.filter(row => row.kind === 'karma').reduce((sum, row) => sum.plus(row.cost), E.money(0)).toString()
    }
    if (shopPlan.spentDao === undefined) {
      shopPlan.spentDao = shopActions.filter(row => row.kind === 'dao' || row.kind === 'dao-book').reduce((sum, row) => sum.plus(row.cost), E.money(0)).toString()
    }
    if (!shopPlanLedger.initial) shopPlanLedger.initial = []
    if (!shopPlanLedger.skips) shopPlanLedger.skips = []
    const karmaOrder = ['pastLifeWisdom', 'artisanLegacy', 'archiveWorkflow']
    const karmaSpentSoFar = () => E.money(shopPlan.spentKarma || 0)
    const karmaSkips = []
    for (let i = 0; i < karmaOrder.length; i++) {
      const phase = (shopPlan.karmaCursor + i) % karmaOrder.length
      const id = karmaOrder[phase]
      const meta = KARMA_PERK_MAP[id]
      const level = E.perkLevel(state, id)
      if (level >= meta.max) continue
      const cost = E.perkCost(state, id)
      if (!E.karmaNeedsMet(state, meta.needs)) { karmaSkips.push({ id, reason: 'needs-not-met', cost: num(cost) }); continue }
      if (!E.money(state.karma).gte(cost)) { karmaSkips.push({ id, reason: 'insufficient-karma', cost: num(cost), balance: num(state.karma) }); continue }
      if (options.shopKarmaBudget > 0 && E.money(karmaSpentSoFar()).plus(cost).gt(E.money(options.shopKarmaBudget))) {
        karmaSkips.push({ id, reason: 'budget-cap', cost: num(cost) }); continue
      }
      const balanceBefore = num(state.karma)
      if (!E.buyKarmaPerk(state, id)) { karmaSkips.push({ id, reason: 'rejected', cost: num(cost) }); continue }
      E.recompute(state, derived)
      shopActions.push({ seconds: elapsed, life, realm: state.realm, kind: 'karma', id, stage: 'plan', levelBefore: level,
        levelAfter: level + 1, cost: num(cost), balanceBefore, balance: num(state.karma) })
      shopPlan.spentKarma = E.money(shopPlan.spentKarma || 0).plus(cost).toString()
      shopPlan.karmaCursor = (phase + 1) % karmaOrder.length
      shopPlan.lastKarmaBlocked = null
      return
    }
    if (karmaSkips.length) shopPlan.lastKarmaBlocked = { seconds: elapsed, life, realm: state.realm, skipped: karmaSkips, balance: num(state.karma) }
    if (!state.samsara.shopOpen) return
    // 道果专项计划：先完成首轮五项，再每轮修行→破障→同道→最低境可购典籍。每步只执行一次真实购买。
    if (!shopPlanLedger.rounds) shopPlanLedger.rounds = []
    const budget = E.money(options.shopDaoBudget)
    // 预算按本 run 的全部实际购买累计，包含派生前的付款；不能靠清空 shopActions 重置上限。
    const daoSpent = () => E.money(shopPlan.spentDao || 0)
    const withinBudget = cost => options.shopDaoBudget === 0 || E.money(daoSpent()).plus(cost).lte(budget)
    const buyPerk = id => {
      const level = E.daoLevel(state, id)
      if (level >= DAO_PLAN.max[id]) return { purchased: false, reason: 'maxed' }
      const cost = E.daoPerkCost(state, id)
      if (!E.money(state.dao).gte(cost)) return { purchased: false, reason: 'insufficient-dao', cost: num(cost) }
      if (!withinBudget(cost)) return { purchased: false, reason: 'budget-cap', cost: num(cost) }
      const balanceBefore = num(state.dao)
      if (!E.buyDaoPerk(state, derived, id)) return { purchased: false, reason: 'rejected', cost: num(cost) }
      shopActions.push({ seconds: elapsed, life, realm: state.realm, kind: 'dao', id, stage: shopPlan.stage,
        round: shopPlan.rounds, levelBefore: level, levelAfter: level + 1, cost: num(cost),
        balanceBefore, balance: num(state.dao) })
      shopPlan.spentDao = E.money(shopPlan.spentDao || 0).plus(cost).toString()
      return { purchased: true, id, levelBefore: level, levelAfter: level + 1, cost: num(cost) }
    }
    const buyBook = () => {
      let blocked = null
      for (let realm = 1; realm <= 10; realm++) {
        const info = E.bookPurchaseInfo(state, realm)
        if (!info.unlocked || info.maxed) continue
        if (!E.money(state.dao).gte(info.cost)) { blocked ||= { reason: 'insufficient-dao', realm, cost: num(info.cost) }; continue }
        if (!withinBudget(info.cost)) { blocked ||= { reason: 'budget-cap', realm, cost: num(info.cost) }; continue }
        const balanceBefore = num(state.dao)
        if (!E.buyHeritageBook(state, derived, realm)) { blocked ||= { reason: 'rejected', realm, cost: num(info.cost) }; continue }
        shopActions.push({ seconds: elapsed, life, realm: state.realm, kind: 'dao-book', id: realm, name: info.name,
          stage: shopPlan.stage, round: shopPlan.rounds, levelBefore: info.level, levelAfter: info.level + 1,
          cost: num(info.cost), balanceBefore, balance: num(state.dao) })
        shopPlan.spentDao = E.money(shopPlan.spentDao || 0).plus(info.cost).toString()
        return { purchased: true, id: `book:${realm}:${info.name}`, levelBefore: info.level, levelAfter: info.level + 1, cost: num(info.cost) }
      }
      return { purchased: false, ...(blocked || { reason: 'no-unlocked-book' }) }
    }
    if (shopPlan.stage === 'initial') {
      // 首轮每次从第一项重新核对：已拥有的跳过，买不起的暂缓并在同一操作内继续看后面的项；
      // 后续操作会重试暂缓项，避免一次余额不足就把丹堂／循序渐进永久跳过。一次购买占一次额度。
      const initialSkipped = []
      for (let phase = 0; phase < DAO_PLAN.initial.length; phase++) {
        const id = DAO_PLAN.initial[phase], level = E.daoLevel(state, id)
        if (level >= Math.min(1, DAO_PLAN.max[id])) continue
        const result = buyPerk(id)
        if (result.purchased) {
          shopPlanLedger.initial.push({ round: 0, seconds: elapsed, life, realmBefore: state.realm,
            bought: { id: result.id, levelBefore: result.levelBefore, levelAfter: result.levelAfter, cost: result.cost }, skipped: initialSkipped })
          shopPlan.initialCursor = phase + 1
          shopPlan.lastBlocked = null
          return
        }
        const skippedRow = { id, reason: result.reason, ...(result.cost != null ? { cost: result.cost } : {}) }
        initialSkipped.push(skippedRow)
        const previous = shopPlan.lastBlocked
        if (!(previous?.stage === 'initial' && (previous.skipped || []).some(row => row.id === id &&
          row.reason === result.reason && row.cost === (result.cost ?? null)))) {
          shopPlanLedger.skips.push({ stage: 'initial', round: 0, seconds: elapsed, life, realm: state.realm,
            ...skippedRow, balance: num(state.dao) })
        }
      }
      if (initialSkipped.length) {
        const first = initialSkipped[0]
        shopPlan.lastBlocked = { stage: 'initial', id: first.id, reason: first.reason, cost: first.cost ?? null,
          skipped: initialSkipped, balance: num(state.dao), seconds: elapsed }
        return
      }
      shopPlan.stage = 'rounds'; shopPlan.cursor = 0; shopPlan.rounds = 0
    }
    const skipped = []
    for (let i = 0; i < DAO_PLAN.rounds.length; i++) {
      const phase = (shopPlan.cursor + i) % DAO_PLAN.rounds.length
      const id = DAO_PLAN.rounds[phase]
      const result = id === 'book' ? buyBook() : buyPerk(id)
      if (result.purchased) {
        shopPlanLedger.rounds.push({ round: shopPlan.rounds, seconds: elapsed, life, realmBefore: state.realm,
          bought: { id: result.id, levelBefore: result.levelBefore, levelAfter: result.levelAfter, cost: result.cost }, skipped })
        const next = phase + 1
        if (next === DAO_PLAN.rounds.length) { shopPlan.cursor = 0; shopPlan.rounds++ } else shopPlan.cursor = next
        shopPlan.lastBlocked = null
        return
      }
      if (result.reason !== 'maxed') skipped.push({ id, reason: result.reason, ...(result.cost != null ? { cost: result.cost } : {}),
        ...(result.realm != null ? { realm: result.realm } : {}) })
    }
    const previous = shopPlan.lastBlocked
    const blockedKey = JSON.stringify(skipped.map(row => [row.id, row.reason, row.cost, row.realm]))
    if (!skipped.length || previous?.stage !== 'rounds' || previous?.blockedKey !== blockedKey) {
      shopPlanLedger.skips.push({ stage: 'rounds', round: shopPlan.rounds, cursor: shopPlan.cursor, seconds: elapsed,
        life, realm: state.realm, skipped, balance: num(state.dao) })
    }
    shopPlan.lastBlocked = { stage: 'rounds', round: shopPlan.rounds, cursor: shopPlan.cursor,
      skipped, blockedKey, balance: num(state.dao), seconds: elapsed }
  }
  const bootstrapStep = () => {
    if (state.realm !== 0 || E.countOf(state, 'hut') > 0) return
    const wood = num(state.resources.wood || 0), qi = num(state.resources.qi || 0)
    if (wood >= 60 || qi < 20) return
    const recipe = CRAFTS.find(c => c.id === 'growWood')
    if (!recipe || !E.isCraftUnlocked(state, recipe)) return
    const copies = Math.ceil((60 - wood) / Math.max(1e-9, num(E.craftYield(derived, recipe))))
    E.craft(state, derived, 'growWood', { times: copies })
  }
  // B 组仅切换真实自动培养开关：natural 强制全关作为对照；standard 在真实前置满足时逐项打开。
  const syncDiscipleAutomation = () => {
    if (options.disciple === 'off') return
    const initial = automationActions.length
    const set = (key, value, reason) => {
      if (optimized && automationActions.length > initial) return
      if (state.settings[key] === value) return
      const before = state.settings[key]
      state.settings[key] = value
      automationActions.push({ seconds: elapsed, life, realm: state.realm, key, before, after: value, reason })
      E.recompute(state, derived)
    }
    if (options.disciple === 'natural') {
      for (const key of ['autoBreakthrough', 'autoDisciplePill', 'autoDiscipleWash', 'autoDiscipleGuard']) {
        if (state.settings[key] === true) set(key, false, 'natural-control-all-off')
      }
      return
    }
    if (derived.discipleTrainingUnlocked) {
      set('disciplePolicy', 'universal', 'standard-policy-universal')
      set('autoBreakthroughScope', 'all', 'standard-scope-all')
      set('autoBreakthroughCap', 'sect', 'standard-cap-sect')
      set('trainingQiFloorSeconds', 30, 'standard-training-floor-default')
      set('sectBreakthroughReserve', true, 'standard-sect-reserve-default')
    }
    if (derived.autoDiscipleBreakthroughUnlocked) {
      set('autoBreakthrough', true, 'standard-prereq-adaptive-teaching')
      set('autoDiscipleGuard', true, 'standard-prereq-adaptive-teaching')
    }
    if (derived.discipleTrainingUnlocked && E.daoLevel(state, 'pillHall') > 0 && E.daoLevel(state, 'gradualPills') > 0) {
      set('autoDisciplePill', true, 'standard-prereqs-dan-yang-and-gradual-pills')
    }
    if (state.worlds?.marrow?.level > 0) {
      set('autoDiscipleWashTarget', 'heaven', 'standard-wash-target-highest')
      set('autoDiscipleWash', true, 'standard-prereq-marrow-world')
    }
  }
  const chooseEvent = () => {
    if (!state.pendingChoice) return
    const event = EVENT_MAP[state.pendingChoice.id]
    const choices = (event?.options || []).map((option, index) => {
      const outcome = E.eventOutcome(state, derived, E.eventEffect(state, derived, option.effect || {}))
      const score = outcome.rows.reduce((sum, row) => sum + num(E.moneySubtract(row.gained, row.lost)) /
        Math.max(0.001, num(E.eventResourceRate(state, derived, row.res))), 0)
      return { index, score, affordable: outcome.affordable }
    }).filter(c => c.affordable).sort((a, b) => b.score - a.score || a.index - b.index)
    if (choices.length) {
      E.resolveChoice(state, derived, choices[0].index)
      return true
    }
  }
  // resumeStage 仅用于派生续跑时验证“快照后继续原动作”：0 前置与快照，1 从结算前继续，2 从结算后快照继续进度。
  const reincarnate = (resumeStage = null) => {
    execution = execution || {}
    execution.stage = 'in-reincarnate'
    const stage = resumeStage == null ? 0 : resumeStage
    let before, beforeLife, gain, record
    if (stage <= 0) {
      execution.reincStage = 'check-start'
      const allowed = options.reincarnatePolicy === 'always'
        ? E.canReincarnate(state)
        : reincarnations.length < options.reincarnations && state.realm >= options.reincarnateRealm &&
          !awaitingPopulation() && E.canReincarnate(state)
      if (!allowed) { execution.reincStage = 'not-allowed'; return false }
      // 可选在同一操作内先按原有有限策略兑现现成道心；不赠料、不额外等待。
      if (options.reincarnatePreparation === 'faith') faithStep()
      // 随后立即结算，不购下一境项目或再突破。
      observe('online')
      if (options.eventSnapshots) {
        execution.reincStage = 'after-ready-snapshot'
        saveNamedSnapshot(`reincarnate-ready-life${life}-n${reincarnations.length + 1}`,
          { kind: 'reincarnate-ready', realm: state.realm })
      }
    }
    if (stage <= 1) {
      execution.reincStage = 'settlement-in-progress'
      before = snapshot(); beforeLife = life
      const lifeSeconds = elapsed - lifeStart
      const breakdown = daoBreakdown(state)
      gain = reincarnatePacingState(state, derived)
      life++; lifeStart = elapsed; ascendReadyAt = null
      previousObservation = null; previousTraceKey = null; decision = null; buildDecision = null
      record = { seconds: elapsed, lifeSeconds, life: beforeLife, gain: num(gain), gainExact: gain.toString(),
        daoGain: 0, daoGainExact: '0', daoBreakdown: breakdown, verified: true, before, after: snapshot() }
      reincarnations.push(record)
      observe('online')
      if (options.eventSnapshots) {
        execution.reincarnationCount = reincarnations.length
        execution.reincarnationGain = record.gain
        execution.reincStage = 'after-reincarnation-snapshot'
        saveNamedSnapshot(`reincarnation-${reincarnations.length}`,
          { kind: 'reincarnation', lifeBefore: beforeLife, realmBefore: before.realm, gainExact: gain.toString() })
      }
    }
    execution.reincStage = 'progress'
    record = record || reincarnations[reincarnations.length - 1]
    if (record) progress({ elapsed, realm: state.realm, life, reincarnation: reincarnations.length, gain: record.gain, snapshot: record.after })
    else progress({ elapsed, realm: state.realm, life, reincarnation: execution.reincarnationCount ?? 0, gain: execution.reincarnationGain ?? null })
    execution.reincStage = 'complete'
    return true
  }
  const ascendDue = () => {
    if (!E.canAscend(state)) return false
    if (ascendReadyAt == null) {
      ascendReadyAt = elapsed
      // M/D 的基线必须是“首次达到可飞升、尚未额外等待”的同世快照，而不是延迟结算后的状态。
      if (options.eventSnapshots && ascendReadinessSnapshot !== life) {
        ascendReadinessSnapshot = life
        saveNamedSnapshot(`ascend-ready-life${life}`, { kind: 'ascend-ready', realm: state.realm })
      }
    }
    if (options.ascendDelay === 0) return true
    return elapsed - ascendReadyAt >= options.ascendDelay * Math.max(1, ascendReadyAt - lifeStart)
  }
  const act = () => {
    if (!execution) execution = { stage: 'act-start' }
    switch (execution.stage) {
      case 'act-start':
        execution.stage = 'reinc-check-start'
        if (reincarnate()) return
        execution.stage = 'ascend-check-start'
      // fallthrough: 若刚在 ascendDue 保存了首次可飞快照，派生会从这里继续，而不是重新做一次 act。
      case 'ascend-check-start':
        if (ascendDue()) return
        execution.stage = 'after-start'
      case 'after-start':
        syncDiscipleAutomation()
        chooseEvent()
        if (!awaitingPopulation()) {
          for (const [id, amount] of Object.entries(need())) fill(id, amount)
          for (const [id, amount] of Object.entries(resourceGoals() || {})) fill(id, amount)
        }
        execution.stage = 'before-attempt'
      case 'before-attempt':
        attempt()
        execution.stage = 'after-attempt'
      case 'after-attempt':
        execution.stage = 'reinc-check-after-attempt'
        if (reincarnate()) return
        execution.stage = 'ascend-check-after-attempt'
      // fallthrough
      case 'ascend-check-after-attempt':
        if (ascendDue()) return
        execution.stage = 'after-ascend'
      case 'after-ascend':
        plannedHome = awaitingPopulation() ? nextHome(state, derived, true) : null
        for (const [id, amount] of Object.entries(plannedHome?.cost ?? {})) fill(id, amount)
        if (options.labor === 'active' && elapsed % 60 === 0) allocateLabor()
        bootstrapStep()
        bot.act()
        adviceStep()
        shopStep()
        execution.stage = 'after-shop'
      case 'after-shop':
        execution.stage = 'reinc-check-after-shop'
        if (reincarnate()) return
        execution.stage = 'act-finalize'
      case 'act-finalize':
        if (options.labor === 'active' && elapsed % 60 === 0) allocateLabor()
        faithStep()
        syncDiscipleAutomation()
        decisionCount++
        const signature = JSON.stringify([life, state.realm, decision?.reserveSource, decision?.shortRes,
          decision?.research?.id, decision?.research?.purchased, buildDecision?.selected])
        if (signature !== previousTraceKey || elapsed % 3600 === 0) {
          appendTrace({ seconds: elapsed, life, realm: state.realm, ready: E.canAfford(state, need()), projectsReady: projectReady(),
            resources: numbers(state.resources), capacity: numbers(derived.max), unlimitedCapacity: Object.keys(derived.max).filter(id => !derived.max[id].isFinite()), decision, buildDecision })
          previousTraceKey = signature
        }
        execution.stage = 'act-complete'
        break
      default:
        throw Error(`未知的测量动作断点：${execution.stage}`)
    }
  }
  const allocateLabor = () => {
    const weights = { woodcutter: 4, miner: 3, herbalist: 2, scholar: 2, incenseKeeper: 1 }
    // 保留机器人为进口渠道安排的执符使，避免活跃分工每分钟切断信符供给。
    for (const job of E.JOBS) if (job.id !== 'huntPlanner') E.setJob(state, derived, job.id, 0)
    const farmer = E.JOBS.find(job => job.id === 'farmer')
    const perFarmer = farmer.base * (1 + (derived.jobRatio.farmer || 0)) * derived.discipleMult * num(derived.sourceFactor.qi)
    const deficit = E.moneyMax(0, derived.upkeep.times(0.1).minus(derived.netQi))
    const farmers = Math.min(state.disciples.total, Math.ceil(num(deficit) / Math.max(1e-9, perFarmer)))
    E.setJob(state, derived, 'farmer', farmers)
    const jobs = Object.entries(weights).filter(([id]) => derived.unlockedJobs.includes(id))
    const totalWeight = jobs.reduce((sum, [, weight]) => sum + weight, 0)
    const remaining = E.idleDisciples(state)
    for (const [id, weight] of jobs) E.setJob(state, derived, id, Math.floor(remaining * weight / totalWeight))
    for (const [id] of jobs) {
      if (!E.idleDisciples(state)) break
      E.setJob(state, derived, id, state.disciples.jobs[id] + 1)
    }
  }
  const ascend = () => {
    if (!ascendDue()) return false
    if (options.eventSnapshots && ascendReadinessSnapshot !== life) {
      ascendReadinessSnapshot = life
      saveNamedSnapshot(`ascend-ready-life${life}`, { kind: 'ascend-ready', realm: state.realm })
    }
    const settlement = { seconds: elapsed, lifeSeconds: elapsed - lifeStart, life, before: snapshot(),
      economy: economyAssessment(state, derived) }
    const outcome = ascendPacingState(state, derived)
    Object.assign(settlement, { gain: num(outcome.gain), gainExact: outcome.gain.toString(), daoGain: num(outcome.daoGain),
      daoGainExact: outcome.daoGain.toString(), daoBreakdown: outcome.breakdown, verified: outcome.verified })
    life++; lifeStart = elapsed; previousObservation = null; ascendReadyAt = null
    settlement.after = snapshot()
    ascensions.push(settlement)
    observe('online')
    if (options.eventSnapshots) saveNamedSnapshot(`ascension-${ascensions.length}`,
      { kind: 'ascension', lifeBefore: settlement.life, daoGainExact: outcome.daoGain.toString() })
    if (options.endMode !== 'window' && ascensions.length >= options.lives) { stopReason = 'ascensions'; return true }
    return false
  }
  const singleAction = () => {
    if (chooseEvent()) return 'event'
    if (E.canAscend(state)) { ascend(); return 'ascend' }
    if (reincarnate()) return 'reincarnate'
    const purchases = shopActions.length
    if (options.shop === 'plan' && (state.karma.gt(0) || state.dao.gt(0) ||
        (!state.samsara.shopOpen && state.resources.daoHeart.gte(1)))) shopStep()
    if (shopActions.length !== purchases) return 'shop:' + (shopActions.at(-1).id || shopActions.at(-1).kind)
    const settings = automationActions.length
    syncDiscipleAutomation()
    if (automationActions.length !== settings) return 'setting:' + automationActions.at(-1).key
    attempt()
    if (lastAttempt === elapsed) return 'breakthrough'
    if (elapsed % 60 === 0 && faithStep()) return 'faith'
    plannedHome = awaitingPopulation() ? nextHome(state, derived, true) : null
    return bot.act()
  }
  const interact = () => {
    recorder?.choices(state, derived, now)
    interactionCount++
    if (optimized) {
      const stats = decisionSummary.optimizer ||= { counts: {}, last: null, minGap: null, first: {} }
      if (stats.last != null && elapsed - stats.last !== 5) throw Error('操作间隔偏离五秒')
      const beforeLife = life
      const action = singleAction()
      if (stats.last != null) stats.minGap = elapsed - stats.last
      stats.last = elapsed
      stats.first[beforeLife + ':' + action] ??= elapsed
      if (action !== 'wait') lastProgressAt = elapsed
      stats.counts[action] = (stats.counts[action] || 0) + 1
      decisionCount++
      nextDecisionAt = elapsed + 5
      execution = null
      return
    }
    for (let i = 0; i < options.batchActions; i++) {
      const beforeReincarnations = reincarnations.length
      execution = { stage: 'act-start', batchIndex: i, beforeReincarnations }
      act()
      execution.stage = 'act-complete'
      if (ascendDue() || reincarnations.length > beforeReincarnations) break
    }
    recorder?.choices(state, derived, now)
    nextDecisionAt = elapsed + options.decisionSeconds
    execution = null
  }
  let checkpointPath = null, nextCheckpoint = 21600, checkpointRealm = state.realm
  let stopRequested = false
  const requestStop = () => { stopRequested = true }
  const complete = () => stopReason === 'ascensions' || stopReason === 'reincarnations' || stopReason === 'window'
  const capture = () => ({ state, derived, terminal: complete() || elapsed >= Math.floor(options.hours * 3600) || options.stopRealm > 0 && state.realm >= options.stopRealm, counters: { ...runtimeCounters(state) },
    wallSpent: (saved?.wallSpent || 0) + (performance.now() - started) / 1000, wallBudgetChanges,
    eventRng: eventRandom.snapshot(), breakthroughRng: breakthroughRandom.snapshot(),
    nextCheckpoint, checkpointRealm,
    firstReach, firstReadiness, attempts, ascensions, reincarnations, deaths, checkpoints, trace, exposure, firstFacilities, firstOutput, faithActions, lastResourceReady, continuousReady, decisionSummary, firstAcquired, storageMilestones, elapsed, now, lastAttempt, activeSeconds, cappedSeconds, life, lifeStart, previousObservation, previousTraceKey, nextDecisionAt, interactionCount, traceDropped, decisionCount, buildDecision, decision, lastProgressAt, maxActionGapSeconds, pendingStorageMilestone, firstDaoHeart, spentFaith, spentVow, spentDaoHeart, adviceActions, shopActions, adviceSignature, adviceRecipeKey, shopPlan, shopPlanLedger, automationEvidence, automationActions, eventSnapshots, lastLogSeq, ascendReadyAt, ascendReadinessSnapshot, execution, derivedMeta: derivedInfo })
  if (saved) {
    ;({ elapsed, now, lastAttempt, activeSeconds, cappedSeconds, life, lifeStart, previousObservation, previousTraceKey, nextDecisionAt, interactionCount, traceDropped, decisionCount, buildDecision, decision, lastProgressAt, maxActionGapSeconds, pendingStorageMilestone, firstDaoHeart, spentFaith, spentVow, spentDaoHeart, adviceSignature, adviceRecipeKey } = saved)
    const savedAdviceActions = saved.adviceActions || []
    shopActions.push(...(saved.shopActions || []))
    Object.assign(firstReach, saved.firstReach)
    Object.assign(firstReadiness, saved.firstReadiness)
    Object.assign(attempts, saved.attempts)
    Object.assign(ascensions, saved.ascensions)
    Object.assign(reincarnations, saved.reincarnations)
    Object.assign(deaths, saved.deaths)
    Object.assign(checkpoints, saved.checkpoints)
    Object.assign(trace, saved.trace)
    Object.assign(exposure, saved.exposure)
    Object.assign(firstFacilities, saved.firstFacilities)
    Object.assign(firstOutput, saved.firstOutput)
    Object.assign(faithActions, saved.faithActions)
    Object.assign(lastResourceReady, saved.lastResourceReady)
    Object.assign(continuousReady, saved.continuousReady)
    Object.assign(decisionSummary, saved.decisionSummary)
    Object.assign(firstAcquired, saved.firstAcquired)
    Object.assign(storageMilestones, saved.storageMilestones)
    adviceActions.push(...(savedAdviceActions || []))
    if (saved.shopPlan) Object.assign(shopPlan, plain(saved.shopPlan))
    if (saved.shopPlanLedger) Object.assign(shopPlanLedger, plain(saved.shopPlanLedger))
    for (const key of ['initialCursor', 'cursor', 'rounds', 'karmaCursor']) if (shopPlan[key] == null) shopPlan[key] = 0
    for (const key of ['spentKarma', 'spentDao']) if (shopPlan[key] == null) shopPlan[key] = '0'
    for (const key of ['skips', 'initial', 'rounds']) if (!Array.isArray(shopPlanLedger[key])) shopPlanLedger[key] = []
    if (saved.automationEvidence) Object.assign(automationEvidence, plain(saved.automationEvidence))
    automationActions.push(...(saved.automationActions || []))
    eventSnapshots.push(...(saved.eventSnapshots || []))
    if (saved.lastLogSeq !== undefined) lastLogSeq = saved.lastLogSeq
    if (saved.ascendReadyAt !== undefined) ascendReadyAt = saved.ascendReadyAt
    if (saved.ascendReadinessSnapshot !== undefined) ascendReadinessSnapshot = saved.ascendReadinessSnapshot
    nextCheckpoint = saved.nextCheckpoint; checkpointRealm = saved.checkpointRealm
    restoreRuntimeCounters(state, saved.counters)
    recordReach()
  }
  // 派生窗口从本地 elapsed=0 计量，但保留父线的绝对游戏时钟与上线相位；普通续跑和首跑偏移为 0。
  const clockOffsetSeconds = saved ? Math.round((now - epoch) / 1000) - elapsed : 0
  recorder?.setEnvironment(() => ({ lifeId: 1 + state.stats.breakthroughDeaths + state.stats.reincarnations + state.stats.ascensions,
    currentRealm: state.realm, targetRealm: state.realm + 1,
    online: mode === 'online', simulatedMs: elapsed * 1000 }))
  recorder?.open(state, now, derived)
  const saveCheckpoint = () => recorder?.checkpoint(capture(), state, derived, now) || null
  const saveNamedSnapshot = (label, detail = {}) => {
    if (!recorder || !options.eventSnapshots) return null
    const path = saveCheckpoint()
    if (!path) return null
    const dir = join(recorder.dir, 'events')
    mkdirSync(dir, { recursive: true })
    const target = join(dir, `${label}.json`)
    copyFileSync(path, target)
    eventSnapshots.push({ label, path: target, seconds: elapsed, life, realm: state.realm, ...detail })
    return target
  }
  const saveCheckpointIfNeeded = () => {
    if (recorder && (elapsed >= nextCheckpoint || checkpointRealm !== state.realm)) {
      nextCheckpoint = Math.floor(elapsed / 21600 + 1) * 21600; checkpointRealm = state.realm
      checkpointPath = saveCheckpoint()
    }
  }
  // 从事件快照派生时，若保存点位于一次决策／批处理或转世结算中间，先原样续完剩余步骤才进入常规时钟循环。
  // execution 游标在保存快照前写入检查点；同一快照重放与直接续跑使用完全相同的步骤。
  if (saved?.execution) {
    // 原调用点在转世结算后让 act 返回 true，interact 立即 break（转世使计数变化），不会继续同批剩余动作。
    // 因此派生续跑在 in-reincarnate 断点只续完快照之后的那一步。若像普通决策那样补跑整批，
    // 会在 0 秒多买仙缘、提前首个操作时点并改变行动序列（返修实测：A1 原线次笔在 +900 秒）。
    let stopCurrentBatch = false
    if (execution.stage === 'in-reincarnate') {
      const stages = { 'after-ready-snapshot': 1, 'after-reincarnation-snapshot': 2 }
      const stage = stages[execution.reincStage]
      if (stage == null) throw Error(`未知的转世事件快照断点：${execution.reincStage}`)
      reincarnate(stage)
      execution.stage = 'act-complete'
      stopCurrentBatch = true
    } else if (execution.stage !== 'act-complete') {
      act()
      // interact 在每次 act 后都检查 ascendDue：首次可飞快照派生的 F 应立即结算、不进后续动作。
      if (ascendDue()) stopCurrentBatch = true
    }
    if (!stopCurrentBatch) {
      for (;;) {
        execution.stage = 'act-complete'
        if (ascendDue() || reincarnations.length > execution.beforeReincarnations) break
        const next = (execution.batchIndex ?? 0) + 1
        if (next >= options.batchActions) break
        execution = { stage: 'act-start', batchIndex: next, beforeReincarnations: reincarnations.length }
        act()
      }
    }
    recorder?.choices(state, derived, now)
    nextDecisionAt = elapsed + options.decisionSeconds
    execution = null
    // 与原调用点一致：一次决策结束后立刻检查是否应飞升；F 在 0 秒、首次合法操作处实际入账。
    ascend()
  }
  const shouldStop = () => {
    if (options.stopAfterReincarnation && reincarnations.length >= options.reincarnations) {
      stopReason = 'reincarnations'; return true
    }
    if (stopRequested || recorder && existsSync(join(recorder.dir, 'STOP')) || control.stopAtSeconds != null && elapsed >= control.stopAtSeconds) {
      stopReason = 'interrupted'; return true
    }
    if (recorder?.recordBudget) { stopReason = 'record-budget'; return true }
    recorder?.check()
    return false
  }
  if (!saved) { observe('online'); interact(); checkpointPath = saveCheckpoint() }
  process.on('SIGINT', requestStop); process.on('SIGTERM', requestStop)

  const total = Math.floor(options.hours * 3600), interval = visitIntervals[options.visits]
  try {
  while (elapsed < total && !complete()) {
    if (shouldStop()) break
    const budgetReason = pacingBudgetReason(options, saved?.wallSpent || 0, (performance.now() - started) / 1000)
    if (budgetReason) { stopReason = budgetReason; break }
    // 共同开局15分钟；后续每次上线2分钟，间隔从该共同开局结束起计算。
    const waking = options.visits === 'waking'
    const clock = elapsed + clockOffsetSeconds
    const phase = waking ? clock % 86400 : clock < 900 ? 0 : (clock - 900 + 120) % interval
    const onlineEnd = waking ? 57600 : 120
    if ((waking || clock >= 900) && phase >= onlineEnd) {
      const away = Math.min(interval - phase, total - elapsed)
      const simulated = Math.min(away, Math.floor(derived.offlineHours * 3600))
      const startAt = now
      mode = 'offline'
      if (recorder) recorder.observe(state, derived, now, progressionDiagnostics(state, derived, { cost: need(), moneyAsStrings: true }))
      beginSettlement(elapsed + simulated)
      E.simulateOffline(state, derived, simulated, { startAt })
      cappedSeconds += away - simulated
      elapsed += away; now = epoch + (elapsed + clockOffsetSeconds) * 1000
      // 与运行层一样，超上限时间也使现实到期增益／威胁到期。
      state.buffs = state.buffs.filter(buff => buff.until > now)
      E.settleExpiredThreat(state, derived)
      state.lastTickAt = now
      E.recompute(state, derived)
      observe('offline', away)
      nextDecisionAt = elapsed
      mode = 'online'
      if (recorder) recorder.observe(state, derived, now, progressionDiagnostics(state, derived, { cost: need(), moneyAsStrings: true }))
      saveCheckpointIfNeeded()
      continue
    }
    // 醒来立即操作；其余时间仅到指定决策时点才集中处理，不在等待期偷跑决策。
    if (elapsed >= nextDecisionAt) {
      interact()
      if (shouldStop()) break
      if (options.stopRealm && state.realm >= options.stopRealm) { stopReason = 'realm-target'; break }
      if (!optimized && ascend()) break
    }
    const seconds = Math.min(5, total - elapsed, waking ? onlineEnd - phase : elapsed < 900 ? 900 - elapsed : 120 - phase,
      nextDecisionAt - elapsed)
    const startAt = now
    now += seconds * 1000; elapsed += seconds; activeSeconds += seconds
    // tick内部仍按引擎逐秒边界推进；批次仅减少夹具和报告开销。
    beginSettlement(elapsed)
    E.tick(state, derived, seconds, { events: !!options.events, startAt, cacheEconomy: true, economyDetails: false,
      finalEconomyDetails: options.details === 'full' || elapsed >= nextDecisionAt })
    if (elapsed >= nextDecisionAt && (!waking || (elapsed + clockOffsetSeconds) % 86400 < 57600)) interact()
    observe('online', seconds)
    if (options.stopAfterReincarnation && reincarnations.length >= options.reincarnations) { stopReason = 'reincarnations'; break }
    if (options.stopRealm && state.realm >= options.stopRealm) { stopReason = 'realm-target'; break }
    if (optimized ? complete() : ascend()) break
    saveCheckpointIfNeeded()
    if (elapsed % 21600 === 0) {
      const checkpoint = snapshot()
      checkpoints.push(checkpoint)
      progress({ elapsed, realm: state.realm, life, ascensions: ascensions.length, snapshot: checkpoint })
    }
  }
  } catch (error) {
    recorder?.abort(error)
    throw error
  } finally {
    process.removeListener('SIGINT', requestStop); process.removeListener('SIGTERM', requestStop)
  }
  if (options.endMode === 'window' && stopReason === 'horizon' && elapsed >= total) stopReason = 'window'
  if (options.details === 'decisions') E.recompute(state, derived)
  if (recorder) checkpointPath = saveCheckpoint()
  const recording = recorder ? recorder.finish(state, { completed: complete(), stopReason, elapsed: now, derived }) : null
  return { strategy: optimized ? 'optimizer-5s-v2' : options.contentBalance ? PACING_STRATEGY + '-advice' : PACING_STRATEGY, options, derived: derivedInfo, derivedMeta: derivedInfo, completed: complete(), stopReason,
    simulatedSeconds: elapsed, wallSeconds: (performance.now() - started) / 1000,
    cumulativeWallSeconds: (saved?.wallSpent || 0) + (performance.now() - started) / 1000,
    wallBudgetChanges,
    activeSeconds, cappedSeconds, firstReach, firstReadiness, attempts, ascensions, reincarnations, deaths, checkpoints,
    firstFacilities, firstOutput, firstAcquired, storageMilestones, exposure, lastResourceReady, maxActionGapSeconds, firstDaoHeartSeconds: firstDaoHeart,
    faith: { spentFaith: num(spentFaith), spentVow: num(spentVow), spentDaoHeart: num(spentDaoHeart), actions: faithActions },
    interactionCount, decisionCount, decisionSummary, adviceActions, shopActions, trace, traceDropped, final: snapshot(), economy: economyAssessment(state, derived), recording, checkpointPath,
    eventSnapshots, shopPlan, shopPlanLedger, automationEvidence, automationActions,
    runtimeState: control.includeRuntime ? capture() : undefined,
    boundaries: [`每${options.decisionSeconds}秒集中执行至多${options.batchActions}步；玩家即时制作；阶段项目按真实动作建设`,
      '互市按本境可行来源补料；需要信符时暂停天赋自动分工，手动维持执符使；活跃分工保留该岗位',
      options.visits === 'waking' ? '每日前16小时在线、后8小时离线；不模拟工作等额外离开' : '共同开局15分钟，后续按指定上线窗口',
      'offline为有界近似；缺料／仓容时长按区间左端采样，不作精确因果分解',
      '只在真实飞升动作结算后记录ascensions；死亡与截止样本保留',
      `计划转世${options.reincarnations}次，达到境界下标${options.reincarnateRealm}且在宗人数至少${options.reincarnatePopulation}人时结算。等待人数时暂停继续冲关，游戏时钟照常推进。`,
      `转世前香火准备=${options.reincarnatePreparation}；faith仅执行一次原有香火策略，不等待额外资源`,
      '在线tick批次仍为5秒；目标境界截止不计为飞升完成',
      `经济提示明细=${options.details}；decisions仅省略等待期提示计算，动作前及最终恢复完整派生`,
      '固定有限D7投资策略，不代表香火最优解；不以工具预算截止视为游戏不可达'] }
}
