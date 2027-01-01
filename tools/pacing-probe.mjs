/** 轻量进度探针：调用同一 measurePacing，但不写资源记录，用于选择正式样本参数。不可作为正式流水。 */
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { measurePacing, pacingOptions } from './lib/pacing-scenario.mjs'

const raw = process.argv.slice(2)
let out = null
const args = []
for (let i = 0; i < raw.length; i++) {
  if (raw[i].startsWith('--out=')) out = raw[i].slice(6)
  else args.push(raw[i])
}
const options = { ...pacingOptions(args), record: false }
const started = performance.now()
const result = await measurePacing(options)
const slim = {
  strategy: result.strategy, options: result.options, wallSeconds: result.wallSeconds,
  simulatedSeconds: result.simulatedSeconds, stopReason: result.stopReason, completed: result.completed,
  ascensions: result.ascensions.map(a => ({ seconds: a.seconds, life: a.life, lifeSeconds: a.lifeSeconds, gain: a.gainExact, daoGain: a.daoGainExact, verified: a.verified, population: a.before?.population, realm: a.before?.realm })),
  reincarnations: result.reincarnations.map(a => ({ seconds: a.seconds, life: a.life, lifeSeconds: a.lifeSeconds, gain: a.gainExact, daoGain: a.daoGainExact, verified: a.verified, population: a.before?.population, realm: a.before?.realm, karma: a.before?.karma })),
  deaths: result.deaths.map(a => ({ seconds: a.seconds, life: a.life, realm: a.realm, target: a.target, chance: a.chance, deathKarma: a.gainExact })),
  attempts: result.attempts.length,
  firstReach: result.firstReach,
  checkpoints: result.checkpoints.map(c => ({ seconds: c.seconds, life: c.life, realm: c.realm, population: c.population, karma: c.karma, dao: c.dao })),
  shopActions: result.shopActions,
  automationActions: result.automationActions,
  automationEvidence: result.automationEvidence,
  final: { seconds: result.final.seconds, life: result.final.life, realm: result.final.realm, population: result.final.population, karma: result.final.karma, dao: result.final.dao, perks: result.final.perks, settings: result.final.settings, disciples: result.final.disciples },
  elapsedMs: Math.round(performance.now() - started)
}
if (out) {
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, JSON.stringify(slim, null, 2))
}
console.log(JSON.stringify({ out, simulatedSeconds: slim.simulatedSeconds, stopReason: slim.stopReason, ascensions: slim.ascensions, reincarnations: slim.reincarnations, deaths: slim.deaths, wallSeconds: slim.wallSeconds, elapsedMs: slim.elapsedMs, finalRealm: slim.final.realm, finalLife: slim.final.life, shopActions: slim.shopActions.length, automationActions: slim.automationActions.length, automationEvidence: slim.automationEvidence }))
