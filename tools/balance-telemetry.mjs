/** Unified balance entry: the pacing simulator and persisted resource ledger are authoritative. */
import { writeFileSync, readFileSync, copyFileSync, constants } from 'node:fs'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { parseCheckpoint } from './lib/measurement-state.mjs'
import { money } from '../src/game/decimal.js'
import { join } from 'node:path'
import { measurePacing, pacingOptions, configurePacingResume } from './lib/pacing-scenario.mjs'
import { loadMeasurementCheckpoint, measurementSources } from './lib/resource-recorder.mjs'
import { writeBalanceArtifacts } from './lib/balance-report.mjs'

const argv = process.argv.slice(2)
const output = argv.filter(arg => arg.startsWith('--delivery='))
const delivery = output[0]?.slice('--delivery='.length) ?? 'auto'
if (output.length > 1 || !['auto', 'work', 'full'].includes(delivery)) throw Error('Invalid --delivery')
const args = argv.filter(arg => !arg.startsWith('--delivery='))
if (args.includes('--help')) {
  console.log(`Usage: npm run balance:track -- [hours=3024] [seed=12345] [options]
  --mode=ascend|reincarnate    Actual settlement, not merely readiness
  --hours=8760 --seed=12345   0 hours means the hard cap of 8760h
  --outcomes=natural|guaranteed --aids=full|none --events=0|1
  --visits=active|quarter|hourly|three|waking --faith=off|growth
  --sample=1800 --wall-seconds=7200 --total-wall-seconds=28800
  --decision-seconds=5 --batch-actions=1
  --bot=reference|optimizer   Optimizer uses one action per five seconds online
  --reincarnations=0 --reincarnate-realm=6 --reincarnate-population=0 --lives=1
  --resume=<checkpoint.json> [--wall-seconds=7200] [--total-wall-seconds=28800]
  --mind-seal=off|control|priority
  --delivery=auto|work|full   Archive standalone successes, keep raw, or also export CSV
Recording is mandatory. Incomplete runs, resumes and branches keep .resource-records/<runId>/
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
    resume = loadMeasurementCheckpoint(resumeArgs[0].slice(9))
    if (!resume.options.record) throw Error('Checkpoint does not contain a resource ledger')
    resume = configurePacingResume(resume, args.filter(arg => arg !== resumeArgs[0]))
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
    if (options.bot === 'optimizer') throw Error('optimizer 需要从新档开始或恢复自己的检查点')
    const parentPath = deriveArg.slice('--derive-from='.length)
    const envelope = JSON.parse(readFileSync(parentPath, 'utf8'))
    const parentSha = createHash('sha256').update(JSON.stringify(envelope.payload)).digest('hex')
    if (parentSha !== envelope.sha256) throw Error('Derive parent checksum mismatch')
    const parent = parseCheckpoint(JSON.stringify(envelope.payload))
    if (!parent?.simulator?.state || parent.simulator.terminal) throw Error('派生需要尚未结束的事件快照')
    if (parent.node !== process.version || JSON.stringify(parent.sources) !== JSON.stringify(measurementSources())) {
      throw Error('派生与父快照的 Node、源码或运行程序不一致')
    }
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
  const revision = spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout?.trim() || null
  const result = measurePacing(options, entry => {
    const { snapshot, ...progress } = entry
    console.error(JSON.stringify({ progress }))
  }, { resume, derived: derivedMeta,
    onRecording: dir => {
      if (!resumeArgs.length) copyFileSync(process.argv[1], join(dir, 'balance-telemetry.js'), constants.COPYFILE_EXCL)
    },
    runInfo: { command: process.argv.slice(), provenance: { revision, mode: derivedMeta ? 'derive' : 'original', parent: derivedMeta } } })
  const dir = result.recording.dir
  const resultPath = join(dir, 'result.json')
  writeFileSync(resultPath, JSON.stringify(result))
  const { runId, accountingComplete } = result.recording.report
  let files = { checkpoint: result.checkpointPath, result: resultPath }
  if (delivery === 'full') Object.assign(files, writeBalanceArtifacts(dir, result.recording.report, result))
  if (delivery === 'auto' && !resume && !options.eventSnapshots && result.completed && accountingComplete) {
    const batch = new Date().toISOString().slice(0, 10) + '-' + options.seed + '-' + runId.slice(0, 8)
    const packed = spawnSync(process.execPath, ['tools/balance-evidence.mjs', 'pack', batch, runId, '--release'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
    if (packed.status !== 0) throw packed.error || Error('归档未完成，请检查 ' + dir + ' 和批次 ' + batch)
    const { archive, report } = JSON.parse(packed.stdout)
    files = { archive, report }
  }
  console.log(JSON.stringify({ completed: result.completed, stopReason: result.stopReason,
    hours: result.simulatedSeconds / 3600, ascensions: result.ascensions.length,
    reincarnations: result.reincarnations.length, deaths: result.deaths.length,
    accountingComplete: result.recording.report.accountingComplete,
    wallSeconds: result.wallSeconds, cumulativeWallSeconds: result.cumulativeWallSeconds,
    wallBudgetChanges: result.wallBudgetChanges,
    runId, ...files }, null, 2))
  if (!result.recording.report.accountingComplete) process.exitCode = 1
  else if (!result.completed) process.exitCode = 2
}
