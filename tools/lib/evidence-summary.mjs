import { money, ZERO } from '../../src/game/decimal.js'

const total = (events, key) => events.reduce((sum, event) => sum.plus(event[key] ?? 0), ZERO).toString()

// 在同一个时钟上截取窗口。期末余额只取实存，不把预览或尚未结算的末世算进去。
function credits(run, seconds) {
  const before = event => event.seconds <= seconds
  const ascensions = run.ascensions.filter(before)
  const reincarnations = run.reincarnations.filter(before)
  const deaths = run.deaths.filter(before)
  return {
    seconds, ascensions: ascensions.length, reincarnations: reincarnations.length, deaths: deaths.length,
    karma: total([...ascensions, ...reincarnations, ...deaths], 'gainExact'),
    dao: total(ascensions, 'daoGainExact'), deathKarma: total(deaths, 'gainExact'),
  }
}

export function summarizeRun(run, label) {
  const ledger = run.recording.report
  const parent = run.derivedMeta || run.derived
  const first = run.ascensions[0]
  const policy = run.decisionSummary.mindSeal || []
  const timing = reason => policy.find(row => row.reason === reason && row.life === first?.life)?.seconds
  const elapsed = run.simulatedSeconds
  const start = parent?.parentElapsed ?? 0
  const at = seconds => seconds == null ? null : start + seconds
  const last = credits(run, elapsed)
  const { mindSeal, ...conditions } = run.options
  const trial = ['control', 'priority'].includes(mindSeal)
  const events = (rows, kind) => rows.map(({ seconds, life, gainExact, daoGainExact }) =>
    ({ kind, seconds, life, karma: gainExact, dao: daoGainExact ?? '0' }))
  return {
    id: ledger.runId, label, strategy: run.strategy, seed: run.options.seed, parent, start,
    stopReason: run.stopReason, firstAscension: at(first?.seconds), firstPopulation: first?.before.population,
    firstKarma: first?.gainExact, firstDao: first?.daoGainExact,
    final: last, balance: run.final.moneyExact, realm: run.final.realm, population: run.final.population,
    windows: [14, 28, 30].filter(day => day * 86400 <= elapsed).map(day => credits(run, day * 86400)),
    mindSeal: run.options.mindSeal, purchased: at(timing('purchased')),
    sealsMade: ledger.recipeOutputs?.condenseAscensionSeal ?? '0',
    sealsPaid: run.attempts.reduce((sum, row) => sum.plus(row.cost?.ascensionSeal ?? 0), ZERO).toString(),
    sealsAtFirstReset: first?.before.resources.ascensionSeal,
    decisions: policy,
    ...(run.options.mindSeal !== undefined && {
      settlements: [...events(run.reincarnations, 'reincarnation'), ...events(run.ascensions, 'ascension'),
        ...events(run.deaths, 'death')].sort((a, b) => a.seconds - b.seconds),
      regressions: run.attempts.filter(x => x.result === 'regression').length,
      perks: run.final.perks,
    }),
    ...(trial && {
      conditions,
      eligible: at(policy.find(row => row.eligible && row.life === first?.life)?.seconds),
      mahayanaSeconds: Object.entries(run.exposure).filter(([key]) => key.startsWith(first?.life + ':9:'))
        .reduce((sum, [, bucket]) => sum + bucket.seconds, 0),
      purchases: run.shopActions.map(({ seconds, id, cost }) => ({ seconds, id, cost })),
    }),
  }
}

// 从检查点独立复算，发现截止时钟、真实结算或资源镜像不一致时不能释放原件。
export function checkSettlement(run, checkpoint, summary) {
  const sim = checkpoint.simulator
  const ledger = run.recording.report
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  if (!sim.terminal || sim.elapsed !== run.simulatedSeconds ||
      !same(credits(sim, sim.elapsed), summary.final) ||
      (sim.ascensions[0]?.seconds ?? null) !== (run.ascensions[0]?.seconds ?? null) ||
      summary.windows.some(row => !same(credits(sim, row.seconds), row))) {
    throw Error('检查点与实际结算不一致：' + summary.id)
  }
  for (const id of ['karma', 'dao']) {
    const balance = money(ledger.closing[id])
    if (!balance.eq(summary.balance[id]) || !balance.eq(sim.state.resources[id].value) ||
        !balance.eq(sim.state[id].value)) throw Error('期末余额不一致：' + summary.id + ' ' + id)
  }
}

export function evidenceReport(rows, bytes, files) {
  const h = seconds => seconds == null ? '—' : (seconds / 3600).toFixed(2)
  const amount = n => money(n).toFixed(2)
  const lines = ['# 数值测量结果', '',
    '本轮 ' + rows.length + ' 条记录已完成并通过对账。首飞从新档起算，时长和到账按各自的观察窗口计算，包含死亡补偿。共同前缀和派生分支不能累加。', '',
    '| 路线 | 种子 | 终点 | 时长 h | 首飞 h | 转世 / 飞升 / 身死 | 仙缘到账 | 道果到账 | 期末仙缘 / 道果 |',
    '| --- | --- | --- | ---: | ---: | --- | ---: | ---: | --- |']
  for (const row of rows) {
    const x = row.final
    const stop = { ascensions: '飞升', reincarnations: '转世', window: '到期' }[row.stopReason]
    lines.push(`| ${row.label} | ${row.seed} | ${stop} | ${h(x.seconds)} | ${h(row.firstAscension)} | ${x.reincarnations} / ${x.ascensions} / ${x.deaths} | ${amount(x.karma)} | ${amount(x.dao)} | ${amount(row.balance.karma)} / ${amount(row.balance.dao)} |`)
  }
  const focused = rows.filter(row => row.mindSeal && row.mindSeal !== 'off' && row.firstAscension != null &&
    row.conditions.lives === 1 && row.conditions.endMode === 'settlements')
  if (focused.length) {
    lines.push('', '## 心印法与阵印', '', '| 路线 | 首次可付 / 研究时点 h | 大乘耗时 h | 退境 | 阵印制作 / 冲关支付 | 首飞清空 | 首飞人数 | 首飞仙缘 / 道果 |',
      '| --- | --- | ---: | ---: | --- | ---: | ---: | --- |')
    for (const row of focused) {
      lines.push(`| ${row.label} | ${h(row.eligible)} / ${h(row.purchased)} | ${h(row.mahayanaSeconds)} | ${row.regressions} | ${row.sealsMade} / ${row.sealsPaid} | ${row.sealsAtFirstReset} | ${row.firstPopulation} | ${amount(row.firstKarma)} / ${amount(row.firstDao)} |`)
    }
    for (const row of focused) {
      const levels = Object.entries({ ...row.perks.karmaLevels, ...row.perks.daoLevels })
        .filter(([, n]) => n > 0).map(([id, n]) => id + ' ×' + n)
      const block = row.decisions.find(x => x.reason === 'reserve')
      const paid = row.decisions.find(x => x.reason === 'purchased' && row.start + x.seconds === row.purchased)
      lines.push('', row.label + ' 期末权益为 ' + (levels.join('、') || '无') + '。' +
        (block ? '曾被 ' + block.reserve.resource + ' 预留阻挡。' : '') +
        (paid ? '研究前后渡劫阵印报价为 ' + paid.quote + ' → ' + paid.quoteAfter + '。' : '未观察到购买。'))
    }
    const control = focused.find(x => x.mindSeal === 'control')
    const trial = focused.find(x => x.mindSeal === 'priority')
    if (focused.length === 2 && control?.parent?.parentSha256 && trial?.parent?.parentSha256 === control.parent.parentSha256 &&
        control.strategy === trial.strategy && JSON.stringify(control.conditions) === JSON.stringify(trial.conditions)) {
      lines.push('', '优先研究组减对照组的首飞时差为 ' + h(trial.firstAscension - control.firstAscension) +
        ' 小时，负数表示提前。' + (trial.purchased == null || control.purchased == null || trial.purchased >= control.purchased
          ? '未观察到配对的提前购买，无法判断提前研究的收益。' : '仅反映这一组实际决策，未验证其他种子。'))
    } else if (control && trial) lines.push('', '未找到唯一一组同快照、同参数的对照，暂不计算首飞时差。')
  }
  if (rows.some(row => row.windows.length)) {
    lines.push('', '## 共同观察窗口', '', '| 路线 | 天数 | 飞升次数 | 仙缘到账 | 道果到账 |', '| --- | ---: | ---: | ---: | ---: |')
    for (const row of rows) for (const w of row.windows) {
      lines.push(`| ${row.label} | ${w.seconds / 86400} | ${w.ascensions} | ${amount(w.karma)} | ${amount(w.dao)} |`)
    }
  }
  const mib = (bytes / 1048576 / rows.length).toFixed(2)
  if (Number(mib) > 15) {
    const sizes = {}
    for (const [name, meta] of Object.entries(files)) {
      const kind = name.endsWith('.jsonl') ? '流水分片' : name.split('/').at(-1)
      sizes[kind] = (sizes[kind] || 0) + meta.size
    }
    const top = Object.entries(sizes).sort((a, b) => b[1] - a[1]).slice(0, 3)
    lines.push('', '平均归档超过 15 MiB。原件中体积最大的三类为 ' +
      top.map(([kind, size]) => kind + ' ' + (size / 1048576).toFixed(1) + ' MiB').join('、') + '。')
  }
  lines.push('', '每条路线平均归档 ' + mib + ' MiB。未结算收益未计入。完整参数、逐笔记录与检查点见 [证据包](evidence.zip)。', '')
  return lines.join('\n')
}
