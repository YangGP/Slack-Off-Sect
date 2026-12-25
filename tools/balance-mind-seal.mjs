/** 单种子顺序对照。共同起点和对照均复现成功后才启动实验。 */
import { existsSync, readFileSync, readdirSync, realpathSync, statSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { summarizeRun } from './lib/evidence-summary.mjs'

const batch = process.argv[2]
if (process.argv.length !== 3 || !/^\d{4}-\d\d-\d\d-[\p{L}0-9_-]{1,72}$/u.test(batch)) {
  throw Error('用法：npm run balance:mind-seal -- YYYY-MM-DD-mind-seal')
}
const root = '.ds/test-results/2026-12-17-karma-dao-pacing'
mkdirSync(root, { recursive: true })
if (realpathSync(root) !== resolve(root)) throw Error('结果目录不安全')
const dir = join(root, batch)
if (existsSync(dir)) throw Error('批次已存在，先核对已有结果')
mkdirSync(dir)
const program = '.smoke-balance-track/balance-telemetry.js'
const fixed = [
  '--delivery=work', '--seed=12345', '--hours=2160', '--outcomes=natural', '--aids=full',
  '--events=1', '--visits=quarter', '--faith=growth', '--projects=stage', '--labor=reference',
  '--specialization=on', '--reserve=legacy', '--disciple=standard', '--decision-seconds=3600',
  '--batch-actions=24', '--shop=plan', '--reincarnations=1', '--reincarnate-realm=6',
  '--end-mode=settlements', '--lives=1', '--details=decisions', '--trace-limit=0', '--sample-seconds=1800',
  '--wall-seconds=7200', '--total-wall-seconds=7200',
]
const ids = [], progress = []
let working = 0, estimate = 0

function measure(label, cmd) {
  if (working + estimate > 512 * 1024 ** 2) throw Error('按上一条体积估算将超过 512 MiB，已暂停')
  progress.push('## ' + label, '', '    node ' + cmd.join(' '), '')
  const child = spawnSync(process.execPath, cmd, { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' })
  if (child.error || !child.stdout) throw child.error || Error(label + ' 未产出结果')
  const info = JSON.parse(child.stdout)
  progress.push('运行编号 ' + info.runId + '，停止原因 ' + info.stopReason + '。', '')
  if (child.status !== 0 || !info.completed || !info.accountingComplete) {
    if (info.checkpoint) progress.push('    node ' + program + ' --delivery=work --resume=.resource-records/' + info.runId + '/checkpoint.json', '')
    throw Error(label + ' 未完成或未对账，保留工作目录')
  }
  ids.push(info.runId)
  const root = join('.resource-records', info.runId)
  estimate = readdirSync(root, { recursive: true }).reduce((sum, name) => sum + statSync(join(root, name)).size, 0)
  working += estimate
  return summarizeRun(JSON.parse(readFileSync(join(root, 'result.json'))), label)
}

function expect(label, actual, expected) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw Error(label + ' 与基准不符，期望 ' + JSON.stringify(expected) + '，实得 ' + JSON.stringify(actual))
  }
}

try {
  const parent = measure('共同前缀', ['tools/run.mjs', 'balance-telemetry', ...fixed,
    '--mode=reincarnate', '--event-snapshots=true'])
  expect('首转时间与仙缘', [parent.final.seconds, parent.final.karma], [160080, '48'])
  const source = '.resource-records/' + parent.id + '/events/reincarnate-ready-life1-n1.json'
  const branch = mode => {
    const row = measure(mode, [program, ...fixed, '--derive-from=' + source, '--mind-seal=' + mode])
    expect('分支首转', row.settlements[0], { kind: 'reincarnation', seconds: 0, life: 1, karma: '48', dao: '0' })
    expect('转世消费', row.purchases.slice(0, 2), [
      { seconds: 900, id: 'pastLifeWisdom', cost: 8 }, { seconds: 900, id: 'artisanLegacy', cost: 40 },
    ])
    return row
  }
  const control = branch('control')
  expect('对照购买时点', control.purchased, 2281380)
  expect('对照首飞与清空', [control.firstAscension, control.sealsAtFirstReset], [2281380, 1095])
  const trial = branch('priority')
  expect('父快照', trial.parent.parentSha256, control.parent.parentSha256)
  const result = spawnSync(process.execPath, ['tools/balance-evidence.mjs', 'pack', batch, ...ids, '--release'], { stdio: 'inherit' })
  if (result.status !== 0) throw result.error || Error('归档或释放未完成，先核对批次')
} catch (err) {
  const file = join(dir, 'REPORT.md')
  if (!existsSync(file)) writeFileSync(file, ['# 心印法对照暂停', '', err.message, '', ...progress].join('\n'), { flag: 'wx' })
  throw err
}
