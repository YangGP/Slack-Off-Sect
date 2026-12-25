import * as E from '../src/game/engine.js'
import { CRAFTS, craftCost } from '../src/data/crafts.js'
import { money, moneyMax, ZERO } from '../src/game/decimal.js'
import { createBot } from './player-bot.mjs'
import { nextHome } from './lib/housing.mjs'

// 以真实结算为目标。复用产业依赖图、扩仓和建筑估价，不调用旧机器人的整轮 act。
export function createOptimizer(state, derived, policy) {
  const planner = createBot(state, derived, policy)
  const stock = id => state.resources[id] ?? ZERO
  const room = (id, amount) => money(derived.max[id] ?? 0).gte(amount)
  const fits = cost => Object.entries(cost).every(([id, n]) => room(id, n))
  const free = (cost, reserve) => Object.entries(cost).every(([id, n]) =>
    stock(id).minus(n).gte(reserve[id] ?? 0))
  const build = id => {
    E.buyBuilding(state, derived, id, 1)
    return 'build:' + id
  }

  function job(importing) {
    const jobs = state.disciples.jobs
    const idle = E.idleDisciples(state)
    const choices = ['scholar', 'woodcutter', 'miner', 'herbalist', 'incenseKeeper']
    if (importing) choices.unshift('huntPlanner')
    const open = choices.filter(id => derived.unlockedJobs.includes(id))
    const farmers = state.realm >= 4 ? Math.floor(state.disciples.total / 3) : 0
    const missing = open.find(id => !jobs[id]) ||
      (jobs.farmer < farmers && derived.unlockedJobs.includes('farmer') ? 'farmer' : null)
    if (!idle && !missing) return
    let id = missing
    let change = 1
    if (!idle) {
      id = Object.keys(jobs).filter(k => jobs[k] > 1 && k !== 'farmer').sort((a,b) => jobs[b] - jobs[a])[0]
      change = -1
    } else if (derived.netQi.lt(0) && derived.unlockedJobs.includes('farmer')) id = 'farmer'
    else if (!id) {
      const score = key => {
        const res = E.JOBS.find(j => j.id === key).resource
        return E.moneyToNumber(stock(res).div(moneyMax(1, derived.max[res] ?? 0))) + (jobs[key] || 0) /
          (Math.max(1, state.disciples.total) * (key === 'scholar' ? 2 : 1))
      }
      id = open.filter(k => k !== 'huntPlanner').sort((a,b) => score(a) - score(b))[0]
    }
    if (!id) return
    E.setJob(state, derived, id, (jobs[id] || 0) + change)
    return 'job:' + id
  }

  // 递归找缺料链上现在能做的一步。每次只按界面的单份、¼、½、全部之一。
  function supply(goal, reserve = {}, path = new Set()) {
    for (const [id, amount] of Object.entries(goal)) {
      if (id === 'wood' && E.countOf(state, 'hut') && stock('qi').lt(derived.max.qi.times(0.9))) continue
      if (stock(id).gte(amount) || path.has(id) || !room(id, amount)) continue
      const recipe = CRAFTS.find(c => c.out === id && E.isCraftUnlocked(state, c))
      if (!recipe) continue
      const cost = craftCost(derived, recipe)
      const want = money(amount).minus(stock(id)).div(E.craftYield(derived, recipe)).ceil()
      const max = E.maxCraftableMoney(state, derived, recipe.id)
      const limit = Object.entries(cost).reduce((n, [r, v]) =>
        E.moneyMin(n, stock(r).minus(reserve[r] ?? 0).div(v).floor()), want)
      if (max.gte(1) && limit.gte(1)) {
        const times = [max, max.times(0.5).floor(), max.times(0.25).floor(), money(1)]
          .find(n => n.gte(1) && n.lte(limit))
        E.craft(state, derived, recipe.id, { times })
        return 'craft:' + recipe.id
      }
      const inputs = Object.fromEntries(Object.entries(cost).map(([r, n]) =>
        [r, E.moneyMin(derived.max[r] ?? 0, money(n).times(want).plus(reserve[r] ?? 0))]))
      const step = supply(inputs, reserve, new Set(path).add(id))
      if (step) return step
    }
  }

  function act() {
    if (!E.countOf(state, 'hut')) {
      const field = E.buildingCost(state, 'spiritField', 1)
      const hut = E.buildingCost(state, 'hut', 1)
      if (E.countOf(state, 'spiritField') < 5 && E.canAfford(state, field)) return build('spiritField')
      if (E.countOf(state, 'spiritField') && E.canAfford(state, hut)) return build('hut')
      if (E.countOf(state, 'spiritField') >= 5 && stock('qi').gte(100)) {
        const craft = supply({ wood: hut.wood })
        if (craft) return craft
      }
      E.drawQi(state, derived)
      return 'drawQi'
    }
    const imports = planner.importNeeds()
    if (state.realm < 3 && E.countOf(state,'spiritField') < 14 &&
        E.canAfford(state,E.buildingCost(state,'spiritField',1))) return build('spiritField')
    if ((imports.length || state.realm >= 4) && state.settings.autoTalentJobs) {
      state.settings.autoTalentJobs = false
      return 'manualJobs'
    }
    const work = job(imports.length > 0)
    if (work) return work
    // 长期备料前先补住额，避免每次都把建房所需的灵气换成灵液。
    if (state.realm >= 4 && state.disciples.total >= derived.maxDisciples) {
      const home = nextHome(state, derived, true)
      if (home && !home.blocked.length) {
        if (E.canAfford(state, home.cost)) return build(home.id)
        const prep = supply(home.cost)
        if (prep) return prep
        if (home.cost.qi && derived.netQi.gt(0) && stock('qi').lt(home.cost.qi)) {
          E.drawQi(state, derived)
          return 'drawQi'
        }
      }
    }
    for (const { sect } of imports) {
      const q = E.tradePreview(state, derived, sect.id)
      if (q.unlocked && q.warrantEnough && q.affordable && q.hasRoom) {
        E.tradeWithSect(state, derived, sect.id)
        E.recompute(state, derived)
        return 'trade:' + sect.id
      }
    }
    const next = policy.realmCost() || {}
    const { upgrades, buildings } = planner.prerequisites()
    const demand = planner.capacityDemand(next, upgrades, buildings)
    const short = Object.keys(demand).filter(id => !room(id, demand[id]))
    const research = derived.availableUpgrades.map(id => E.UPGRADE_MAP[id]).filter(u => u && policy.allowUpgrade(u))
      .map(u => {
        const cost = E.researchCost(state, u)
        const storage = short.some(r => u.effects?.storageRatio?.[r] > 0)
        // 尽早兑现全局破境折扣，其次解决硬前置、仓容和产能。
        const rank = u.effects?.breakthroughDiscount ? 0 : storage ? 1 : upgrades.has(u.id) ? 2 :
          ['homePlanning','karmaSense','flowField','earthEssence'].includes(u.id) ? 3 : 4
        return { id: u.id, rank, cost, price: E.moneySum(Object.values(cost)) }
      }).filter(u => fits(u.cost)).sort((a,b) => a.rank - b.rank || a.price.cmp(b.price) || a.id.localeCompare(b.id))
    // 首件材料产出后建筑才会显示，备料只看前置，真正购买仍检查解锁。
    const required = [...buildings].filter(([id,n]) => E.countOf(state,id) < n && E.checkNeeds(state,E.buildingMeta(state,id).needs))
      .map(([id]) => ({ id, cost: E.buildingCost(state,id,1) })).filter(b => fits(b.cost))
    const target = research.find(u => u.rank <= 2 && !E.canAfford(state, u.cost)) || required.find(b => !E.canAfford(state,b.cost))
    const reserve = target?.cost || Object.fromEntries(Object.entries(next).filter(([id,n]) => room(id,n)))
    const buy = u => {
      if (!E.research(state, derived, u.id)) throw Error('研究报价已失效 ' + u.id)
      return 'research:' + u.id
    }
    const core = research.find(u => u.rank <= 2 && E.canAfford(state,u.cost))
    if (core) return buy(core)
    const project = required.find(b => derived.unlockedBuildings.includes(b.id) && E.canAfford(state,b.cost))
    if (project) return build(project.id)
    const protectedCost = { ...reserve }
    for (const [id, n] of Object.entries(next)) {
      if (room(id,n)) protectedCost[id] = moneyMax(protectedCost[id] ?? 0, n)
    }
    const optional = research.find(u => free(u.cost, protectedCost))
    if (optional) return buy(optional)
    const step = supply(reserve) || supply(policy.resourceGoals() || {}) || (target && supply(next, reserve))
    if (step) return step
    for (const goal of [...required, ...research.filter(u => u.rank <= 2)]) {
      const prep = supply(goal.cost, reserve)
      if (prep) return prep
    }
    if (planner.buildStep(0, protectedCost, short, buildings)) return 'expand'
    // 仓库、住宅等尚未备齐的加工品也要主动备货。
    for (const id of derived.unlockedBuildings) {
      const cost = E.buildingCost(state,id,1)
      if (!fits(cost)) continue
      const prep = supply(cost, protectedCost)
      if (prep) return prep
    }
    if (stock('qi').lt(derived.max.qi) && state.realm < 3) {
      E.drawQi(state, derived)
      return 'drawQi'
    }
    return 'wait'
  }
  return { act }
}
