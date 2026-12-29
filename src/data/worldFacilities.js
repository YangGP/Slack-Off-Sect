/** 小界单座设施；维护与分流由同一预算结算，拥有本身不提供被动收益。 */
export const WORLD_RESEARCH = [
  { id: 'worldVeinGuidance', name: '界脉导引', glyph: '界', cost: { insight: 60000, daoTreatise: 8, arrayDiagram: 1 }, effects: {}, needs: { realm: 8, world: 'spirit' }, desc: '首个聚灵采集点之后，开放矿脉、灵能设施、聚灵洞府和凝髓台等设施。' },
  { id: 'marrowSynthesis', name: '澄髓合炼', glyph: '髓', cost: { insight: 120000, daoTreatise: 16, arrayDiagram: 3 }, effects: {}, needs: { realm: 9, world: 'marrow' }, desc: '首个洗髓采集点之后，开放药园、洗髓灵泉、悟道古树和造化丹炉等设施。' },
  { id: 'worldWallTuning', name: '界壁调律', glyph: '壁', cost: { insight: 180000, daoTreatise: 24, arrayDiagram: 5 }, effects: {}, needs: { realm: 9, world: 'guard' }, desc: '首个护道采集点之后，开放镇界碑、协灵阵、传道碑林和雷劫台。' },
]

const additions = [
  ['spirit','silverVein','秘银矿脉',{ heavenBrick:6, worldBeam:2, mithril:12 },'每分流2.7仙灵力产6秘银，受矿工专长加成。',{ product:'mithril', unit:2.7, yield:6, job:'miner' }],
  ['spirit','crystalVein','灵晶矿脉',{ heavenBrick:6, worldBeam:2, crystal:40 },'每分流2.7仙灵力产12灵晶，受矿工专长加成。',{ product:'crystal', unit:2.7, yield:12, job:'miner' }],
  ['spirit','energyVault','界域灵库',{ heavenBrick:8, worldBeam:3, arrayBase:10 },'启用增加灵能定额仓容19000，无需驻守，不减逸散。'],
  ['spirit','energyResonance','灵能共鸣阵',{ heavenBrick:10, worldBeam:4, spiritArtifact:2 },'分流仙灵力增强湮灭炉毛产，受阵徒专长加成，最高18%。',{ branch:true, q50:2.7, limit:0.15 }],
  ['marrow','worldHerbGarden','小界药园',{ heavenBrick:10, worldBeam:3, immortalHerb:12 },'每分流0.54清灵髓产6仙草，受采药专长加成。',{ product:'immortalHerb', unit:0.54, yield:6, job:'herbalist' }],
  ['spirit','spiritRetreat','聚灵洞府',{ heavenBrick:6, arrayBase:8 },'开启聚灵随修。',{ school:true }],
  ['marrow','marrowSpring','洗髓灵泉',{ heavenBrick:10, worldBeam:2, clearMarrow:2 },'开启洗髓随修。',{ school:true }],
  ['guard','guardianSteles','传道碑林',{ heavenBrick:12, worldCore:1, worldSand:3 },'开启护道随修。',{ school:true }],
  ['spirit','veinExtractor','凝髓台',{ heavenBrick:10, worldBeam:4, mithril:20, crystal:40 },'需任一矿脉。让出两脉各25%产量，每36秘银或72灵晶凝1地脉灵髓。',{ requires:['silverVein','crystalVein'] }],
  ['marrow','ancientNursery','万年药圃',{ heavenBrick:12, worldBeam:4, immortalHerb:30 },'需小界药园。让出药园25%产量，每18仙草培育1万年灵参。',{ requires:['worldHerbGarden'] }],
  ['guard','thunderTerrace','雷劫台',{ heavenBrick:15, worldCore:2, crystalSilver:3, worldSand:3 },'每分流21.6镇界砂产1雷劫精华，受阵徒专长加成。',{ product:'thunderEssence', unit:21.6, yield:1, job:'farmer' }],
  ['marrow','wisdomTree','悟道古树',{ worldBeam:6, immortalHerb:50, clearMarrow:3 },'手动培育悟道果与造化莲子。',{ workshop:true }],
  ['marrow','fortuneFurnace','造化丹炉',{ heavenBrick:12, worldBeam:5, nineTurnPill:2 },'手动炼制参髓丹与护劫丹。',{ workshop:true }],
].map(([world,id,name,cost,desc,extra]) => ({
  world,id,name,cost,desc,research: WORLD_RESEARCH.find(r => r.needs.world === world).id,
  branch: !!extra?.product, ...extra,
}))

export const WORLD_RECIPES = {
  wisdomFruit: { facility:'wisdomTree', cost:{ ancientGinseng:1, veinEssence:1, immortalHerb:10 }, desc:'指定已有天赋升一级，最高三级' },
  fortuneSeed: { facility:'wisdomTree', cost:{ ancientGinseng:3, veinEssence:2, clearMarrow:5 }, desc:'随机领悟一条新类别的一级天赋，最多三条' },
  ginsengPill: { facility:'fortuneFurnace', cost:{ ancientGinseng:1, veinEssence:1, condensePill:2 }, desc:'化神至大乘补本境5%修为，溢出不留存' },
  tribulationPill: { facility:'fortuneFurnace', cost:{ thunderEssence:1, veinEssence:1, crystalSilver:1 }, desc:'下次冲击合体至渡劫时普通成功率加5个百分点，失败损失再减25%' },
}

export const WORLD_FACILITIES = [
  { id: 'returnRing', name: '归元环', world: 'spirit', research: 'worldVeinGuidance', cost: { heavenBrick: 6, mithril: 8, arrayBase: 6 }, desc: '本界灵能维护减少15%（校准后25%），额外支付基础天砖维护的10%。' },
  { id: 'spiritHub', name: '通灵枢', world: 'spirit', research: 'worldVeinGuidance', cost: { heavenBrick: 8, worldBeam: 3, spiritArtifact: 2 }, branch: true, q50: 2.7, limit: 0.2, improved: 0.3, technique: 'spiritDistribution', desc: '分流仙灵力降低凝聚工位的冷却需求，上限20%（配流后30%）。' },
  { id: 'marrowPool', name: '澄髓池', world: 'marrow', research: 'marrowSynthesis', cost: { heavenBrick: 15, worldBeam: 4, condensePill: 8, nineTurnPill: 2 }, desc: '清髓额外产出25%（循养后40%）；每有效级每小时另耗灵草1800、灵液7.2，缺料只停强化。' },
  { id: 'marrowFurnace', name: '丹髓炉', world: 'marrow', research: 'marrowSynthesis', cost: { worldBeam: 6, arcaneGold: 8, clearMarrow: 2 }, branch: true, q50: 0.54, limit: 0.2, improved: 0.3, technique: 'marrowTiming', desc: '分流清髓支援所选凝元丹或九转丹自动效率，上限20%（定候后30%）。' },
  { id: 'boundaryStele', name: '镇界碑', world: 'guard', research: 'worldWallTuning', cost: { heavenBrick: 20, worldCore: 2, worldSand: 4 }, branch: true, q50: 0.9, limit: 0.15, improved: 0.25, technique: 'boundaryQuota', desc: '分流镇界砂降低三界原天砖维护，上限15%（定额后25%）；不减归元环附加。' },
  { id: 'cooperativeArray', name: '协灵阵', world: 'guard', research: 'worldWallTuning', cost: { worldBeam: 8, worldCore: 2, crystalSilver: 4, spiritTalisman: 8 }, branch: true, q50: 0.9, limit: 0.1, improved: 0.15, technique: 'cooperativeAccounting', desc: '分流镇界砂降低精舍、洞府和洞天的灵能档维护，上限10%（分账后15%）。' },
  ...additions,
]
export const WORLD_FACILITY_MAP = Object.fromEntries(WORLD_FACILITIES.map(f => [f.id, f]))
export const WORLD_LIVING_TARGETS = ['mansion', 'caveDwelling', 'grotto']
export const WORLD_TECHNIQUES = [
  ['returnCalibration', '归元校准', 'returnRing', { insight: 30000, daoTreatise: 4, mithril: 6 }, '归元环本界灵能减耗提高至25%。'],
  ['spiritDistribution', '通灵配流', 'spiritHub', { insight: 40000, daoTreatise: 6, worldBeam: 2 }, '通灵枢冷却需求减免上限提高至30%。'],
  ['herbalCirculation', '药液循养', 'marrowPool', { insight: 60000, daoTreatise: 8, nineTurnPill: 4 }, '澄髓池额外产出提高至40%，草液单耗不变。'],
  ['marrowTiming', '丹髓定候', 'marrowFurnace', { insight: 60000, daoTreatise: 8, clearMarrow: 2 }, '丹髓炉配方效率支援上限提高至30%。'],
  ['boundaryQuota', '镇界定额', 'boundaryStele', { insight: 80000, arrayDiagram: 2, worldSand: 6 }, '镇界碑天砖维护减免上限提高至25%。'],
  ['cooperativeAccounting', '协灵分账', 'cooperativeArray', { insight: 80000, arrayDiagram: 2, crystalSilver: 4 }, '协灵阵限定灵能维护减免上限提高至15%。'],
].map(([id, name, facility, cost, desc]) => {
  const f = WORLD_FACILITY_MAP[facility]
  return { id, name, glyph: name[0], cost, effects: {}, desc, effectDesc: desc,
    needs: { realm: f.world === 'spirit' ? 8 : 9, upgrades: [f.research], world: f.world, worldFacility: { world: f.world, id: facility } } }
})

export const schoolActive = (state, id) => WORLD_FACILITIES.some(f =>
  f.school && f.world === id && state.worlds[id].facilities?.[f.id]?.built && state.worlds[id].facilities[f.id].on && state.upgrades[f.research])
export const schoolCapacity = entry => Math.min(10, 2 * Math.min(entry.level, entry.capacity + 1))

export function normalizeWorldFacilities(raw, world) {
  const result = {}
  let budget = 0
  for (const f of WORLD_FACILITIES.filter(f => f.world === world)) {
    const r = raw?.[f.id]
    const built = r?.built === true
    const requested = built && f.branch && [0.25, 0.5].includes(r?.share) ? r.share : 0
    const share = budget + requested <= 0.5 ? requested : 0
    budget += share
    result[f.id] = { built, on: built && !f.branch && r?.on === true, share,
      ...(f.id === 'marrowFurnace' ? { recipe: ['condensePill', 'refineNineTurnPill'].includes(r?.recipe) ? r.recipe : null } : {}) }
  }
  return result
}
