/** Unified balance entry: the pacing simulator and persisted resource ledger are authoritative. */
import { writeFileSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { parseCheckpoint } from './lib/measurement-state.mjs'
import { money } from '../src/game/decimal.js'
import { join } from 'node:path'
import { measurePacing, pacingOptions, configurePacingResume } from './lib/pacing-scenario.mjs'
import { loadMeasurementCheckpoint } from './lib/resource-recorder.mjs'
import { writeBalanceArtifacts } from './lib/balance-report.mjs'

const args = process.argv.slice(2)
if (args.includes('--help')) {
  console.log(`Usage: npm run balance:track -- [hours=3024] [seed=12345] [options]
  --mode=ascend|reincarnate    Actual settlement, not merely readiness
  --hours=8760 --seed=12345   0 hours means the hard cap of 8760h
  --outcomes=natural|guaranteed --aids=full|none --events=0|1
  --visits=active|quarter|hourly|three|waking --faith=off|growth
  --sample=1800 --wall-seconds=7200 --total-wall-seconds=28800
  --decision-seconds=5 --batch-actions=1
  --reincarnations=0 --reincarnate-realm=6 --reincarnate-population=0 --lives=1
  --resume=<checkpoint.json> [--wall-seconds=7200] [--total-wall-seconds=28800]
All pacing options are supported; recording is mandatory. Outputs: .resource-records/<runId>/
Resume the same compiled bundle without rebuilding or changing sources.`)
} else {
  const resumeArgs = args.filter(arg => arg.startsWith('--resume='))
  const deriveArg = args.find(arg => arg.startsWith('--derive-from='))
  if (deriveArg && resumeArgs.length) throw Error('Derive and resume are exclusive')
  const parseArgs = args.filter(arg => !arg.startsWith('--derive-from='))
  let resume = null, options, derivedMeta = null
  if (resumeArgs.length) {
    if (resumeArgs.length !== 1) {
      throw Error('Resume accepts only one checkpoint')
    }
    const allowDrift = process.env.PACING_RESUME_SOURCE_DRIFT === '1'
    resume = loadMeasurementCheckpoint(resumeArgs[0].slice(9), undefined,
      { allowSourceDrift: allowDrift, allowCompleted: allowDrift && process.env.PACING_RESUME_EXTEND === '1' })
    if (!resume.options.record) throw Error('Checkpoint does not contain a resource ledger')
    const previousCheckpoint = resume
    resume = configurePacingResume(resume, args.filter(arg => arg !== resumeArgs[0]))
    if (previousCheckpoint.simulator.terminal && resume.options.hours <= previousCheckpoint.options.hours) {
      throw Error('已完成测量仅在延长观察期限时可继续')
    }
    options = resume.options
  } else {
    const positional = [], forwarded = [], seen = new Set()
    let mode = 'ascend'
    for (const arg of parseArgs) {
      if (!arg.startsWith('--')) { positional.push(arg); continue }
      const match = /^--([a-z-]+)=(.+)$/.exec(arg)
      if (!match) throw Error(`Invalid argument: ${arg}`)
      const key = match[1] === 'sample' ? 'sample-seconds' : match[1]
      if (seen.has(key)) throw Error(`Duplicate option: ${key}`)
      seen.add(key)
      if (key === 'mode') { mode = match[2]; continue }
      if (key === 'hours' && Number(match[2]) === 0) forwarded.push('--hours=8760')
      else forwarded.push(`--${key}=${match[2]}`)
    }
    if (positional.length > 2 || !['ascend', 'reincarnate'].includes(mode)) throw Error('Invalid hours/seed or mode')
    if (positional[0] != null && seen.has('hours') || positional[1] != null && seen.has('seed')) throw Error('Use positional or named hours/seed, not both')
    if (positional[0] != null) forwarded.push(`--hours=${Number(positional[0]) === 0 ? 8760 : positional[0]}`)
    if (positional[1] != null) forwarded.push(`--seed=${positional[1]}`)
    const defaults = ['--hours=3024', '--seed=12345', '--wall-seconds=7200', '--record=true']
    if (mode === 'reincarnate') defaults.push('--reincarnations=1', '--stop-after-reincarnation=true')
    options = pacingOptions([...defaults, ...forwarded])
    if (!options.record) throw Error('balance:track requires --record=true')
    if (options.stopRealm) throw Error('Use audit:breakthrough for partial realm measurements; balance:track requires settlement')
    if (mode === 'ascend' && options.stopAfterReincarnation) throw Error('Use --mode=reincarnate to stop at reincarnation')
    if (mode === 'reincarnate' && !options.stopAfterReincarnation) throw Error('Reincarnation mode must stop after settlement')
  }
  if (deriveArg) {
    const parentPath = deriveArg.slice('--derive-from='.length)
    const envelope = JSON.parse(readFileSync(parentPath, 'utf8'))
    const parentSha = createHash('sha256').update(JSON.stringify(envelope.payload)).digest('hex')
    if (parentSha !== envelope.sha256) throw Error('Derive parent checksum mismatch')
    const parent = parseCheckpoint(JSON.stringify(envelope.payload))
    if (!parent?.simulator?.state) throw Error('Derive parent has no simulator state')
    const ps = parent.simulator
    const shift = value => value == null ? value : value - ps.elapsed
    const sim = { ...ps, terminal: false, wallSpent: 0, wallBudgetChanges: [],
      // 分支的时钟从 0 重新计量，但保留该世已经度过的时长，供 10%／50% 延迟与整世时长使用。
      elapsed: 0, lifeStart: (ps.lifeStart ?? 0) - ps.elapsed, nextCheckpoint: 21600, checkpointRealm: ps.state.realm,
      // 待处理的批内动作与游标原样保留；策略计时一并平移，不能把派生当成一次免费的新决策。
      lastAttempt: ps.lastAttempt == null || ps.lastAttempt < 0 ? -1 : ps.lastAttempt - ps.elapsed,
      previousObservation: null, previousTraceKey: null, nextDecisionAt: shift(ps.nextDecisionAt ?? ps.elapsed),
      execution: ps.execution ? JSON.parse(JSON.stringify(ps.execution)) : null,
      firstReach: {}, firstReadiness: {}, attempts: [], ascensions: [], reincarnations: [], deaths: [],
      checkpoints: [], trace: [], exposure: {}, firstFacilities: {},
      // 同世已投产的证据随分支保留，时间平移到窗口起点以前。
      firstOutput: Object.fromEntries(Object.entries(ps.firstOutput || {})
        .filter(([key]) => key.startsWith(ps.life + ':')).map(([key, seconds]) => [key, seconds - ps.elapsed])),
      faithActions: [], lastResourceReady: {}, continuousReady: {},
      decisionSummary: { reserveCounts: {}, researchSpending: {}, buildingSpending: {}, breakthroughSpending: {}, buildingsBought: {}, particleInvestments: [], immortalInvestments: [] },
      firstAcquired: { upgrades: {}, buildings: {} }, storageMilestones: {},
      adviceActions: [], shopActions: [],
      automationEvidence: {}, automationActions: [], eventSnapshots: [], lastLogSeq: ps.state.logSeq || 0,
      ascendReadyAt: shift(ps.ascendReadyAt), ascendReadinessSnapshot: ps.ascendReadinessSnapshot ?? 0,
      firstDaoHeart: null, spentFaith: money(0), spentVow: money(0), spentDaoHeart: money(0) }
    resume = { simulator: sim, options, budgetChange: null }
    derivedMeta = { parentRunId: parent.runId, parentCheckpoint: parentPath, parentSha256: parentSha,
      parentElapsed: ps.elapsed, parentLife: ps.life, parentKarma: ps.state.karma, parentDao: ps.state.dao,
      parentAscensions: ps.state.stats?.ascensions || 0 }
    sim.derivedMeta = derivedMeta
  }
  const result = measurePacing(options, entry => {
    const { snapshot, ...progress } = entry
    console.error(JSON.stringify({ progress }))
  }, { resume, derived: derivedMeta,
    runInfo: { command: process.argv.slice(), provenance: derivedMeta ? { mode: 'derive', parent: derivedMeta } : { mode: 'original' } } })
  const dir = result.recording.dir
  const resultPath = join(dir, 'result.json')
  writeFileSync(resultPath, JSON.stringify(result, null, 2))
  const files = writeBalanceArtifacts(dir, result.recording.report, result)
  console.log(JSON.stringify({ completed: result.completed, stopReason: result.stopReason,
    hours: result.simulatedSeconds / 3600, ascensions: result.ascensions.length,
    reincarnations: result.reincarnations.length, deaths: result.deaths.length,
    accountingComplete: result.recording.report.accountingComplete,
    wallSeconds: result.wallSeconds, cumulativeWallSeconds: result.cumulativeWallSeconds,
    wallBudgetChanges: result.wallBudgetChanges,
    checkpoint: result.checkpointPath, result: resultPath, ...files }, null, 2))
  if (!result.recording.report.accountingComplete) process.exitCode = 1
  else if (!result.completed) process.exitCode = 2
}
