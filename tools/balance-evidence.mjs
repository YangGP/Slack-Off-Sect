/** Only registered, reconciled, terminal runs can be delivered. Never glob the workspace. */
import {
  closeSync, copyFileSync, constants, existsSync, lstatSync, mkdirSync, mkdtempSync,
  openSync, readFileSync, readdirSync, realpathSync, rmdirSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { Zip, ZipDeflate, unzipSync } from 'fflate'
import { checkSettlement, evidenceReport, summarizeRun } from './lib/evidence-summary.mjs'

const records = '.resource-records'
const results = '.ds/test-results/2026-12-17-karma-dao-pacing'
const bundle = '.smoke-balance-track/balance-telemetry.js'
const program = basename(bundle)
const [action, batch, ...args] = process.argv.slice(2)
const check = (ok, message) => { if (!ok) throw Error(message) }
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const json = path => JSON.parse(readFileSync(path))
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const chunk = /^records-\d{6}\.jsonl$/
const allowed = /^(?:(?:manifest|coverage|result|report|report\.rebuilt|failure|summary|checkpoint(?:\.previous)?)\.json|summary\.md|(?:blockers|flows|housing|losses|resources|samples|spending|stages|totals)\.csv|events\/[a-z0-9-]+\.json)$/
const prefix = id => records + '/' + id + '/'
// 恢复时隔离的旧尾片只作事故证据，不能重复计入正式流水。
const validName = name => name === program || allowed.test(name) || chunk.test(name) || /^records-\d{6}\.jsonl\.orphan-\d+$/.test(name)
const safeDir = (path, create = false) => {
  if (create && !existsSync(path)) mkdirSync(path)
  check(lstatSync(path).isDirectory() && realpathSync(path) === resolve(path), '目录不安全：' + path)
}
const file = path => {
  check(lstatSync(path).isFile(), '拒绝链接或非普通文件：' + path)
  return readFileSync(path)
}
check(['pack', 'verify', 'release', 'restore'].includes(action) && /^[\p{L}0-9][\p{L}0-9_-]{0,95}$/u.test(batch || ''),
  '用法：balance:evidence pack <批次> <运行编号...> [--release] | verify <批次> | restore 或 release <批次> <运行编号...>')
const dir = results + '/' + batch
const zipPath = dir + '/evidence.zip'
const report = dir + '/REPORT.md'
const registry = args.includes('--registry')
const releasing = action === 'release' || args.includes('--release')
check(!args.includes('--release') || action === 'pack', '--release 只适用于 pack')
const creating = action === 'pack'
let path = ''
for (const part of dir.split('/')) {
  path = path ? path + '/' + part : part
  safeDir(path, creating)
}
const selection = args.filter(x => x !== '--release')
const registered = {}
if (registry) {
  check(batch === 'stage2-2026-12-20' && same(selection, ['--registry']), '仅支持已核对的第二阶段登记表')
  safeDir(dir + '/scripts')
  const proven = json(dir + '/stage2-summary.json').provenance
  for (const [label, { id }] of Object.entries(json(dir + '/scripts/registry.json'))) {
    check(uuid.test(id) && proven[label]?.id === id, '原始登记表不匹配：' + label)
    registered[id] = { label, digest: proven[label].resultSha256 }
  }
  check(Object.keys(registered).length === 19, '登记数量不符')
} else {
  for (const id of selection) {
    check(uuid.test(id) && !registered[id], '运行编号无效或重复：' + id)
    registered[id] = { label: id }
  }
}
const ids = Object.keys(registered)
check(action === 'verify' ? !ids.length : ids.length, '请明确列出运行编号')
if (action !== 'verify') safeDir(records, action === 'restore')

function list(id) {
  const root = prefix(id)
  safeDir(root)
  const names = readdirSync(root).flatMap(name => {
    if (name !== 'events') return [name]
    safeDir(root + name)
    return readdirSync(root + name).map(event => 'events/' + event)
  })
  for (const name of names) check(validName(name), '未登记文件：' + root + name)
  return names.sort()
}

function pack(target) {
  const index = { version: 1, batch, rows: [], files: {}, programs: [], runs: {} }
  const fd = openSync(target, 'wx')
  const zip = new Zip((err, data) => {
    if (err) throw err
    writeFileSync(fd, data)
  })
  function add(name, data) {
    check(!index.files[name], '重复条目：' + name)
    index.files[name] = { size: data.length, sha256: hash(data) }
    const entry = new ZipDeflate(name, { level: 6 })
    zip.add(entry)
    entry.push(data, true)
  }
  try {
    for (const name of ['tools/balance-evidence.mjs', 'tools/balance-mind-seal.mjs', 'tools/lib/evidence-summary.mjs', 'src/game/decimal.js', 'package.json']) {
      add(name, file(name))
    }
    if (registry) {
      safeDir(dir + '/manifest')
      for (const name of ['scripts/registry.json', 'scripts/summarize-stage2.mjs', 'scripts/audit-runs.mjs',
        'manifest/source-freeze.json', 'manifest/measurement-tool.diff.txt', 'run-audit.json', 'stage2-summary.json']) {
        add('history/' + name, file(dir + '/' + name))
      }
    }
    for (const id of ids) {
      const names = list(id)
      const manifest = json(prefix(id) + 'manifest.json')
      if (!index.files[bundle]) {
        if (!names.includes(program)) safeDir('.smoke-balance-track')
        add(bundle, file(names.includes(program) ? prefix(id) + program : bundle))
      }
      check(manifest.completed && manifest.runId === id &&
        manifest.sources[resolve(bundle)] === index.files[bundle].sha256, '运行未完成或测量程序不匹配：' + id)
      index.runs[id] = { node: manifest.node, options: manifest.options, runInfo: manifest.runInfo,
        initialStartedAt: manifest.initialStartedAt, sourcesSha256: hash(JSON.stringify(manifest.sources)) }
      for (const name of names) {
        const data = file(prefix(id) + name)
        if (name === program) {
          check(hash(data) === index.files[bundle].sha256, '运行程序有变化：' + id)
          index.programs.push(id)
          continue
        }
        if (name === 'result.json') {
          const run = JSON.parse(data)
          const label = registry ? registered[id].label : [run.options.mindSeal, id.slice(0, 8)].filter(x => x && x !== 'off').join('-')
          index.rows.push(summarizeRun(run, label))
        }
        add(prefix(id) + name, data)
      }
      console.error('已压缩 ' + index.rows.length + '/' + ids.length + ' ' + id)
    }
    add('index.json', Buffer.from(JSON.stringify(index, null, 2)))
    zip.end()
  } finally { closeSync(fd) }
}

// 校验每个条目，逐路线解压以限制内存。首条路线在独立目录写回磁盘并从磁盘重算。
function verify(target) {
  const bytes = file(target)
  const seen = new Set()
  const unpack = filter => unzipSync(bytes, { filter: entry => filter(entry.name) })
  const header = unpack(name => {
    check(!seen.has(name), '重复条目：' + name)
    seen.add(name)
    return name === 'index.json'
  })
  const index = JSON.parse(Buffer.from(header['index.json']))
  const { rows, files } = index
  check(index.version === 1 && index.batch === batch && seen.size === Object.keys(files).length + 1 &&
    rows.length && new Set(rows.map(x => x.id)).size === rows.length, '批次或目录不符')
  const snapshots = new Map()
  let rawBytes = 0, count = 0
  function validate(name, data) {
    const meta = files[name]
    check(meta && data?.length === meta.size && hash(data) === meta.sha256, '校验失败：' + name)
    seen.delete(name)
  }
  const common = unpack(name => !name.startsWith(records + '/') && name !== 'index.json')
  for (const [name, data] of Object.entries(common)) validate(name, data)
  check(common[bundle], '缺少测量程序')
  // 每个工作目录有独立的程序备份，包内只保存一份。还原与原件比对共用相同映射。
  function materialize(id) {
    const root = prefix(id)
    const data = unpack(name => name.startsWith(root))
    if (index.programs?.includes(id)) {
      check(!data[root + program], '程序副本重复：' + id)
      data[root + program] = common[bundle]
      files[root + program] = files[bundle]
    }
    return data
  }
  for (const row of rows) {
    const { id } = row
    const root = prefix(id)
    check(uuid.test(id), '非法运行编号')
    const data = materialize(id)
    const names = Object.keys(data).map(key => key.slice(root.length))
    for (const name of names) {
      check(validName(name), '非法文件名：' + name)
      validate(root + name, data[root + name])
      rawBytes += data[root + name].length
      count++
    }
    const temporary = row === rows[0] ? mkdtempSync(join(dir, '.verify-')) : null
    if (temporary) extract(temporary, data, root)
    const parse = name => temporary ? json(join(temporary, name)) : JSON.parse(Buffer.from(data[root + name]))
    const m = parse('manifest.json')
    const run = parse('result.json')
    const rep = run.recording.report
    check(m.runId === id && rep.runId === id && m.completed && run.completed && rep.completed &&
      m.stopReason === run.stopReason && rep.stopReason === run.stopReason &&
      rep.accountingComplete && !Object.keys(rep.residual).length && !rep.observationResiduals.length &&
      rep.records === m.seq && same(rep, parse('report.json')), '对账失败：' + id)
    check(Object.entries(m.sources).some(([key, digest]) =>
      key.replaceAll('\\', '/').endsWith('/' + bundle) && digest === files[bundle].sha256), '程序摘要不匹配：' + id)
    check(m.files.length === names.filter(name => chunk.test(name)).length, '分片数量不符：' + id)
    let seq = 0
    for (const part of m.files) {
      const meta = files[root + part.name]
      check(chunk.test(part.name) && meta?.sha256 === part.sha256 && meta.size === part.bytes &&
        part.firstSeq === seq + 1 && part.lastSeq === seq + part.count, '分片不一致：' + root + part.name)
      seq = part.lastSeq
    }
    check(seq === m.seq && same(summarizeRun(run, row.label), row), '汇总不一致：' + id)
    for (const name of names.filter(x => x.startsWith('events/') || x.startsWith('checkpoint'))) {
      const { payload, sha256 } = parse(name)
      check(payload.runId === id && hash(JSON.stringify(payload)) === sha256, '快照损坏：' + root + name)
      if (name === 'checkpoint.json') checkSettlement(run, payload, row)
      if (name.startsWith('events/')) snapshots.set(root + name, sha256)
    }
    check(names.includes('checkpoint.json'), '缺少检查点：' + id)
    if (temporary) removeCopies(temporary, names)
  }
  check(seen.size === 1 && seen.has('index.json'), '证据包内有未识别文件')
  for (const { parent } of rows) if (parent) {
    const name = prefix(parent.parentRunId) + 'events/' + basename(parent.parentCheckpoint)
    check(parent.parentSha256 && snapshots.get(name) === parent.parentSha256, '缺少匹配父快照：' + name)
  }
  for (const id of ids) {
    check(rows.some(row => row.id === id), '包内缺少指定运行：' + id)
    if (registry) check(files[prefix(id) + 'result.json'].sha256 === registered[id].digest, '历史结果摘要不符：' + id)
  }
  console.error(JSON.stringify({ verified: rows.length, count, rawBytes, zipBytes: bytes.length, archiveSha256: hash(bytes) }))
  return { rows, files, materialize, size: bytes.length }
}

function extract(dest, data, root) {
  safeDir(dest)
  for (const [key, bytes] of Object.entries(data)) {
    const name = key.slice(root.length)
    check(key.startsWith(root) && validName(name), '非法还原路径')
    if (name.startsWith('events/')) safeDir(join(dest, 'events'), true)
    const target = join(dest, name)
    writeFileSync(target, bytes, { flag: 'wx' })
    check(hash(file(target)) === hash(bytes), '写回校验失败：' + name)
  }
}

function removeCopies(root, names) {
  safeDir(root)
  if (existsSync(join(root, 'events'))) safeDir(join(root, 'events'))
  for (const name of names) {
    const target = join(root, name)
    check(validName(name) && realpathSync(target) === resolve(target) && lstatSync(target).isFile(), '拒绝越界：' + target)
    unlinkSync(target)
  }
  if (existsSync(join(root, 'events'))) rmdirSync(join(root, 'events'))
  rmdirSync(root)
}

function release({ files, rows }) {
  check(file(report).length && same(rows.map(x => x.id).sort(), [...ids].sort()), '释放需保留报告且明确指定整批编号')
  const plans = new Map()
  for (const id of ids) {
    const root = prefix(id)
    const names = list(id)
    check(same(names, Object.keys(files).filter(x => x.startsWith(root)).map(x => x.slice(root.length)).sort()),
      '原件目录有变化：' + id)
    for (const name of names) check(hash(file(root + name)) === files[root + name].sha256, '原件已变化：' + root + name)
    plans.set(root, names)
  }
  for (const other of readdirSync(records)) {
    if (ids.includes(other)) continue
    const root = join(records, other)
    if (lstatSync(root).isFile()) continue
    safeDir(root)
    const manifest = join(root, 'manifest.json')
    if (!existsSync(manifest)) continue
    const text = file(manifest).toString()
    check(!ids.some(id => text.includes(id)), '仍被其他运行引用：' + manifest)
  }
  for (const [root, names] of plans) removeCopies(root, names)
  console.error('已释放核验过的运行目录 ' + plans.size + ' 个')
}

if (creating) {
  check(!existsSync(zipPath) && (registry || !existsSync(report)), '已有同名交付物，拒绝覆盖')
  const temp = zipPath + '.' + randomUUID() + '.tmp'
  let result
  try {
    pack(temp)
    result = verify(temp)
    copyFileSync(temp, zipPath, constants.COPYFILE_EXCL)
    check(hash(file(temp)) === hash(file(zipPath)), '归档发布校验失败')
  } finally {
    if (existsSync(temp)) unlinkSync(temp)
  }
  if (!registry) writeFileSync(report, evidenceReport(result.rows, result.size, result.files), { flag: 'wx' })
  if (releasing) release(result)
} else {
  const result = verify(zipPath)
  if (releasing) release(result)
  if (action === 'restore') {
    for (const id of ids) check(!existsSync(prefix(id)), '已有运行，拒绝覆盖：' + id)
    for (const id of ids) {
      const root = prefix(id)
      mkdirSync(root)
      extract(root, result.materialize(id), root)
    }
  }
}
console.log(JSON.stringify({ action, archive: zipPath, report, ids }))
