/** 轻量经营观察。与 balance:track 共用策略、随机流、决策与结算，不写资源流水。 */
import { money } from '../src/game/decimal.js'
import { REALMS, ASCEND_REALM_INDEX } from '../src/data/realms.js'
import { measurePacing, pacingOptions } from './lib/pacing-scenario.mjs'
import { housingRows } from './lib/housing.mjs'

const args = process.argv.slice(2)
if (args.includes('--help')) {
  console.log(`npm run balance -- [小时=4] [初始仙缘=0] [种子=12345] [industry] [--json]
  --wall-seconds=600 --visits=active --decision-seconds=5 --batch-actions=1
  --mode=observe|reincarnate --reincarnate-realm=6 --reincarnate-population=0
  observe 到达渡劫即停止，不代为飞升。industry 只用于破境必成的对照。
  完整飞升、跨世比较与持久化报告使用 npm run balance:track。`)
} else {
  const positional = [], flags = new Map()
  for (const arg of args) {
    if (!arg.startsWith('--')) { positional.push(arg); continue }
    const match = /^--([a-z-]+)=(.+)$/.exec(arg)
    const key = arg === '--json' ? 'json' : match?.[1]
    if (!key || flags.has(key) || (key === 'json' && match)) throw Error('无效或重复参数 ' + arg)
    flags.set(key, match?.[2] ?? true)
  }
  const [hours = '4', initial = '0', seed = '12345', variant] = positional
  const mode = flags.get('mode') ?? 'observe'
  if (positional.length > 4 || variant && variant !== 'industry' || !['observe', 'reincarnate'].includes(mode)) throw Error('用法见 --help')
  const json = flags.has('json')
  flags.delete('json')
  flags.delete('mode')
  const params = { hours, seed, 'trace-limit': 0 }
  const allowed = ['wall-seconds', 'visits', 'decision-seconds', 'batch-actions', 'events', 'faith', 'reserve', 'aids', 'projects']
  if (mode === 'reincarnate') {
    params.reincarnations = 1
    params['stop-after-reincarnation'] = true
    allowed.push('reincarnate-realm', 'reincarnate-population')
  } else params['stop-realm'] = ASCEND_REALM_INDEX
  for (const [key, value] of flags) {
    if (!allowed.includes(key)) throw Error('此模式不支持 --' + key)
    params[key] = value
  }
  if (variant === 'industry') params.outcomes = 'guaranteed'
  const options = pacingOptions(Object.entries(params).map(([key, value]) => '--' + key + '=' + value))
  if (options.hours > 168 || options.hours * 3600 < 1) throw Error('短模拟支持 1 秒至 168 小时')
  const initialKarma = money(initial)
  const run = measurePacing(options, undefined, { initialKarma })
  const rows = housingRows(run)
  const reached = run.completed || run.stopReason === 'realm-target' || mode === 'observe' && run.stopReason === 'horizon'
  if (json) {
    console.log(JSON.stringify({ mode, initialKarma: initialKarma.toString(), reached, ...run, housingRows: rows }))
  } else {
    console.log(`策略 ${run.strategy}，种子 ${options.seed}，初始仙缘 ${initialKarma}，破境 ${options.outcomes}，目标 ${mode}`)
    for (const r of rows) {
      console.log(`${(r.seconds / 3600).toFixed(3)}h 第${r.life}世 ${REALMS[r.realm].name} ${r.event}  弟子 ${r.population}/${r.capacity}  基础仙缘 ${r.base}  转世预览 ${r.reincarnation ?? '未开放'}  飞升预览 ${r.ascension ?? '未开放'}  本次实得 ${r.gain ?? '—'}  余额 ${r.balance}`)
    }
    const f = run.final
    console.log(`停止原因 ${run.stopReason}，实际推进 ${run.simulatedSeconds}s，破境 ${run.attempts.length} 次，身死 ${run.deaths.length} 次`)
    console.log('住宅数量', f.housing.homes, '扩建仓容缺口资源', f.housing.blocked)
    console.log('期末资源', f.resources)
    console.log('推进诊断', JSON.stringify(f.diagnostics))
  }
  if (!reached) process.exitCode = 2
}
