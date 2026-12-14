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
    const parentPath = deriveArg.slice('--derive-from='.length)
    const envelope = JSON.parse(readFileSync(parentPath, 'utf8'))
    const parentSha = createHash('sha256').update(JSON.stringify(envelope.payload)).digest('hex')
    if (parentSha !== envelope.sha256) throw Error('Derive parent checksum mismatch')
    const parent = parseCheckpoint(JSON.stringify(envelope.payload))
    if (!parent?.simulator?.state) throw Error('Derive parent has no simulator state')
    const ps = parent.simulator
    const sim = { ...ps, terminal: false, wallSpent: 0, wallBudgetChanges: [],
      elapsed: 0, lifeStart: 0, nextCheckpoint: 21600, checkpointRealm: ps.state.realm,
      lastAttempt: -1, previousObservation: null, previousTraceKey: null, nextDecisionAt: 0,
      firstReach: {}, firstReadiness: {}, attempts: [], ascensions: [], reincarnations: [], deaths: [],
      checkpoints: [], trace: [], exposure: {}, firstFacilities: {}, firstOutput: {},
      faithActions: [], lastResourceReady: {}, continuousReady: {},
      decisionSummary: { reserveCounts: {}, researchSpending: {}, buildingSpending: {}, breakthroughSpending: {}, buildingsBought: {}, particleInvestments: [], immortalInvestments: [] },
      firstAcquired: { upgrades: {}, buildings: {} }, storageMilestones: {},
      adviceActions: [], shopActions: [], adviceSignature: null, adviceRecipeKey: null,
      firstDaoHeart: null, spentFaith: money(0), spentVow: money(0), spentDaoHeart: money(0) }
    resume = { simulator: sim, options, budgetChange: null }
    derivedMeta = { parentRunId: parent.runId, parentCheckpoint: parentPath, parentSha256: parentSha,
      parentElapsed: ps.elapsed, parentLife: ps.life, parentKarma: ps.state.karma, parentDao: ps.state.dao,
      parentAscensions: ps.state.stats?.ascensions || 0 }
  }
  const result = measurePacing(options, entry => {
    const { snapshot, ...progress } = entry
    console.error(JSON.stringify({ progress }))
  }, { resume, derived: derivedMeta })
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
