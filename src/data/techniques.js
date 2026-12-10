/**
 * 技艺 —— 通用增益层（工艺优化，一级应用）。
 *
 * 2026-10 两线重组（方案见 docs/CRAFT-PROGRESSION.md#研究与解锁）后，本页只保留技艺条目：
 *   技艺（kind 省略）：自己练出来的手艺 —— 通用产量、仓储、灵机、防灾等普适增益，
 *                     门禁看建筑（藏经阁、药圃…），彼此串成链；
 *                     配方知识在修真页，设备扩产、节料与专业增益在本页。
 *
 * 2026-10-28 法宝迁出至 treasures.js（专攻器具层，前置统一改挂本页技艺），
 * 形成「修真研究 → 技艺 → 法宝」三层线；技艺之间串成链（引气诀 → 阵法精要 → 灵泉灌溉）。
 */
import { insertAfter } from './modules.js'
import { WORLD_TECHNIQUES } from './worldFacilities.js'
import { HUNT_TECHNIQUES, HUNT_TECHNIQUE_ANCHOR } from '../modules/hunting/data.js'

const CORE_TECHNIQUES = [
  {
    id: 'craftTempo', name: '疾炼法', glyph: '疾',
    cost: { insight: 4000 }, effects: {},
    desc: '以阵纹统筹自动配方，解锁工位2×灵气超载。加工间隔固定，每批多做的份数消耗灵气。',
    needs: { upgrades: ['intuition', 'arrayAssembly', 'liquidArt'] },
  },
  // 研究成果的应用升级：保留原有 ID、费用和效果，归入工坊式技艺层。
  {"id":"forgeBatchStandards","name":"炉批定标","glyph":"批","cost":{"insight":22000,"steel":16,"artifact":10,"ore":3000},"effects":{"ratio":{"ore":0.2},"craftBonusByResource":{"steel":0.2},"craftSpeedByRecipe":{"refineSteel":0.25}},"needs":{"upgrades":["artifactLore","spiritSmelting","temperTheory"],"building":{"id":"forge","count":1},"recipes":["refineSteel"]},"desc":"选矿与炉批一体定标。玄铁产出+20%，玄钢制作产出+20%、自动加工效率+25%。"},
  {"id":"scriptureEditing","name":"典籍编校","glyph":"典","cost":{"insight":8000,"paper":40,"daoNote":20},"effects":{"craftSpeedByRecipe":{"recordDaoNote":0.5,"compileDaoTreatise":0.5}},"needs":{"realm":5,"upgrades":["preachArt","crystalTheory","paperArt"],"building":{"id":"academy","count":1},"recipes":["recordDaoNote","compileDaoTreatise"]},"desc":"道札、道论自动加工效率各+50%。"},
  {"id":"diagramDrafting","name":"阵图分绘","glyph":"阵","cost":{"insight":20000,"daoTreatise":4,"talisman":30},"effects":{"craftSpeedByRecipe":{"drawArrayDiagram":0.5}},"needs":{"realm":6,"upgrades":["crystalTheory","compositeRune","astrologyArt","paperArt"],"building":{"id":"observatory","count":1},"recipes":["drawArrayDiagram"]},"desc":"阵图自动加工效率+50%。"},
  {"id":"compositeMolds","name":"复合符模","glyph":"复","cost":{"insight":24000,"arrayBase":12,"spiritTalisman":4,"steel":8},"effects":{"craftSpeedByRecipe":{"drawSpiritTalisman":0.5,"drawRuneStone":0.5}},"needs":{"realm":6,"upgrades":["compositeRune"],"building":{"id":"talismanHall","count":1},"recipes":["drawSpiritTalisman","drawRuneStone"]},"desc":"灵符、灵纹石自动加工效率各+50%。"},
  {"id":"incenseInk","name":"香墨定配","glyph":"香","cost":{"insight":16000,"faith":2000,"spiritLiquid":20,"daoTreatise":2},"effects":{"craftCostReduction":{"drawSpiritTalisman":0.1}},"needs":{"realm":5,"upgrades":["compositeRune"],"building":{"id":"talismanHall","count":1},"recipes":["drawSpiritTalisman"]},"desc":"灵符配方全部原料费用减少10%，同层节料上限50%。"},
  {"id":"herbNurturing","name":"草脉温养","glyph":"草","cost":{"insight":12000,"herb":2000,"spiritLiquid":12,"immortalHerb":2},"effects":{"processingFuelDiscount":{"nursery":0.25}},"needs":{"realm":5,"upgrades":["spiritCultivation"],"building":{"id":"herbGarden","count":1},"recipes":["growImmortalHerb"]},"desc":"育草工位的自动加工动力费用降低25%。"},
  {"id":"mithrilRefining","name":"秘银精炼","glyph":"秘","cost":{"insight":40000,"mithril":8,"rock":3000,"daoTreatise":4},"effects":{"craftCostReduction":{"refineMithril":0.1}},"needs":{"realm":7,"upgrades":["mithrilArt"],"building":{"id":"forge","count":1},"recipes":["refineMithril"]},"desc":"提炼秘银全部原料费用减少10%。"},
  {"id":"arcaneGoldBlending","name":"玄金配比","glyph":"玄","cost":{"insight":60000,"arcaneGold":6,"mithril":12,"spiritLiquid":40},"effects":{"craftCostReduction":{"smeltArcaneGold":0.1}},"needs":{"realm":8,"upgrades":["arcaneGoldArt"],"building":{"id":"forge","count":1},"recipes":["smeltArcaneGold"]},"desc":"熔炼玄金全部原料费用减少10%。"},
  {"id":"crystalSilverFusion","name":"晶银合炼","glyph":"晶","cost":{"insight":90000,"crystalSilver":4,"crystal":24,"arrayDiagram":2},"effects":{"craftSpeedByRecipe":{"fuseCrystalSilver":0.5}},"needs":{"realm":9,"upgrades":["crystalSilverArt"],"building":{"id":"forge","count":1},"recipes":["fuseCrystalSilver"]},"desc":"复合晶银自动加工效率+50%。"},
  {"id":"mortarMixing","name":"灵土拌合","glyph":"灵","cost":{"insight":24000,"ironMortar":8,"arrayBase":6,"daoTreatise":2},"effects":{"craftSpeedByRecipe":{"mixSpiritMortar":0.5,"reinforceSpiritMortar":0.5}},"needs":{"realm":6,"upgrades":["spiritMortarArt","ironMortarArt"],"building":{"id":"workshop","count":1},"recipes":["mixSpiritMortar","reinforceSpiritMortar"]},"desc":"两种混灵土自动加工效率各+50%。"},
  {"id":"treasureCoCasting","name":"灵宝合铸","glyph":"灵","cost":{"insight":60000,"spiritArtifact":4,"nineTurnPill":4,"spiritTalisman":8,"daoTreatise":4},"effects":{"craftSpeedByRecipe":{"forgeSpiritTreasure":0.5}},"needs":{"realm":7,"upgrades":["artifactLore"],"building":{"id":"forge","count":1},"recipes":["forgeSpiritTreasure","forgeSpiritArtifact","refineNineTurnPill","drawSpiritTalisman"]},"desc":"铸灵宝自动加工效率+50%，仍须三线材料。"},
  { id: 'tradeRoutes', name: '互市定约', glyph: '贸', cost: { insight: 3000, daoNote: 20, stone: 300 },
    needs: { realm: 4, upgrades: ['neighborContacts'] }, effects: { jobRatio: { huntPlanner: 0.25 } },
    desc: '约定定期互市，执符使产出+25%，可开启每60秒自动交易并设置材料与信符保留。', note: '解锁自动互市', module: 'diplomacy' },
  {
    id: 'masonryArt',
    name: '营造技艺',
    glyph: '艺',
    cost: { insight: 1500 },
    desc: '料有定尺、工有定法，调配与浇筑愈发熟练，同样的原料可制成更多建材。',
    effectDesc: '混灵土与玄铁混灵土制作产出提高。',
    effects: { craftBonusByResource: { spiritMortar: 0.1, ironMortar: 0.1 } },
    needs: { upgrades: ['earthArt'], building: { id: 'warehouse', count: 1 } },
  },
  {
    id: 'crystalPolishing',
    name: '晶纹精修',
    glyph: '琢',
    cost: { insight: 12800, crystal: 8, daoNote: 16 },
    desc: '精修固形纹排列，减少结晶损耗。凝晶每份耗料减少20%（保留小数成本），金丹起凝晶加工效率 +25%。',
    effects: { craftCostReduction: { condenseCrystal: 0.2 }, craftSpeedByRecipe: { condenseCrystal: 0.25 } },
    needs: { upgrades: ['precipitateTheory'] },
  },
  {
    id: 'breakthroughArt',
    name: '破境心法',
    glyph: '破',
    cost: { insight: 2000, stone: 1500, pill: 30 },
    desc: '破境时少走弯路，花费降低 15%。',
    effectDesc: '因此破境时省下一成半材料，冲关更从容。',
    effects: { breakthroughDiscount: 0.15 },
    needs: { upgrades: ['qiGazing', 'alchemyArt', 'alchemyFire', 'earthArt', 'qiLiquid'] },
  },
  {
    id: 'waterworkshop',
    name: '流水作坊',
    glyph: '流',
    cost: { insight: 900, plank: 30, ore: 600 },
    desc: '引山泉推水轮，木作工位的自动加工动力费用降低25%。',
    effects: { processingFuelDiscount: { woodwork: 0.25 } },
    needs: { upgrades: ['intuition', 'arrayAssembly'] },
  },
  {
    id: 'paperCraft',
    name: '造纸技艺',
    glyph: '纸',
    cost: { insight: 1200, wood: 700, herb: 200 },
    desc: '从选料、沤浆到抄帘，把纸坊的手感变成可传授的工序。金丹起抄造灵纸加工效率 +50%，每份灵木用量减少 10%。',
    effects: { craftSpeedByRecipe: { makePaper: 0.5 }, craftCostReduction: { makePaper: 0.1 } },
    needs: { upgrades: ['paperWorks'] },
  },
  {
    id: 'stoneCraft',
    name: '石作技艺',
    glyph: '石',
    cost: { insight: 1200, rock: 700, ore: 250 },
    desc: '按石纹定凿口、以衬垫护边角，石材的成料率不再靠运气。金丹起压制石材加工效率 +50%，每份矿石用量减少 10%。',
    effects: { craftSpeedByRecipe: { cutStone: 0.5 }, craftCostReduction: { cutStone: 0.1 } },
    needs: { upgrades: ['stoneWorks'] },
  },
  {
    id: 'spiritSaw',
    name: '灵纹锯阵',
    glyph: '锯',
    cost: { insight: 32000, plank: 80, steel: 20, crystal: 15 },
    desc: '以灵纹驱动锯阵。金丹起木作加工容量 +100%，解板加工效率 +50%；每份木板灵木用量减少15%，扩产仍需稳定供料。',
    effects: { processingFuelDiscount: { woodwork: 0.4 }, craftSpeedByRecipe: { sawPlank: 0.5 }, craftCostReduction: { sawPlank: 0.15 } },
    // 造价含灵晶，而灵晶要「凝晶原理 → 凝晶工艺」才产得出：列进前置，避免先露面却找不到来源。
    needs: { upgrades: ['timberCraft', 'waterworkshop', 'crystalPolishing'] },
  },
  {
    id: 'spiritCultivation',
    name: '百草育灵',
    glyph: '育',
    cost: { insight: 28000, pill: 80, immortalHerb: 15, crystal: 15 },
    desc: '轮作养地，提纯药性。灵草产出 +95%，丹药制作产出 +50%，仙草制作产出 +30%。',
    effects: { ratio: { herb: 0.95 }, craftBonusByResource: { pill: 0.5, immortalHerb: 0.3 } },
    // 造价含灵晶，而灵晶要「凝晶原理 → 凝晶工艺」才产得出：列进前置，避免先露面却找不到来源。
    needs: { upgrades: ['herbRotation', 'alchemyFire', 'crystalPolishing'] },
  },
  {
    id: 'swordFlight',
    name: '御剑术',
    glyph: '剑',
    cost: { insight: 12000, ore: 4000, artifact: 18, steel: 6 },
    desc: '御剑运木探矿，剑火淬炼器胚。灵木与玄铁产出 +20%，法器、灵器与灵宝制作产出 +10%。',
    effects: { ratio: { wood: 0.2, ore: 0.2 }, craftBonusByResource: { artifact: 0.1, spiritArtifact: 0.1, spiritTreasure: 0.1 } },
    // 御剑术与灵流要诀分别承接高阶与基础产能投资。
    needs: { upgrades: ['deepShaft', 'artifactLore', 'infuseTheory'], building: { id: 'forge', count: 1 } },
  },
  {
    id: 'spiritSmelting',
    name: '灵火冶炼',
    glyph: '冶',
    cost: { insight: 36000, steel: 25, artifact: 40, crystal: 15 },
    desc: '灵场调节炉温与淬炼节拍。金丹起炼器加工容量 +100%，淬钢加工效率 +50%；玄钢每份耗料减少15%，法器与灵器减少10%。材料费用保留小数。',
    effects: { processingFuelDiscount: { forge: 0.4 }, craftSpeedByRecipe: { refineSteel: 0.5 }, craftCostReduction: { refineSteel: 0.15, forgeArtifact: 0.1, forgeSpiritArtifact: 0.1 } },
    needs: { upgrades: ['deepShaft', 'artifactLore', 'swordFlight', 'temperTheory'] },
  },
  {
    id: 'alchemyFire',
    name: '丹火纯青',
    glyph: '火',
    cost: { insight: 185, herb: 900, pill: 6 },
    desc: '火候拿捏到分毫不差，出炉的成色都不一样。丹药、凝元丹与九转丹制作产出 +5%。',
    effects: { craftBonusByResource: { pill: 0.05, condensePill: 0.05, nineTurnPill: 0.05 } },
    // 解耦炼器术：丹道工艺可独立推进（见 docs/CRAFT-PROGRESSION.md#材料研究与兼容）。
    needs: { upgrades: ['alchemyArt'], building: { id: 'alchemyRoom', count: 1 } },
  },
  // ---------- D5＋D9：丹道效率专精（三项连续） ----------
  {
    id: 'pillBatching',
    name: '丹火定候',
    glyph: '候',
    cost: { insight: 8000, herb: 4000, pill: 40 },
    desc: '丹火分段定候，减少开炉波动。采药制丹加工效率 +25%，不改变每份用料与产出。',
    effects: { craftSpeedByRecipe: { refinePill: 0.25 } },
    needs: { recipes: ["refinePill"], upgrades: ['spiritCultivation'], building: { id: 'alchemyRoom', count: 1 } },
  },
  {
    id: 'condensePillBatching',
    name: '凝元分炉',
    glyph: '炉',
    cost: { insight: 16000, condensePill: 12, spiritLiquid: 40 },
    desc: '分炉凝元，火候与投料各走专线。凝元炼丹加工效率 +25%，不改变每份用料与产出。',
    effects: { craftSpeedByRecipe: { condensePill: 0.25 } },
    needs: { recipes: ["condensePill"], upgrades: ["spiritCultivation","alchemyEssence","liquidArt"], building: { id: 'alchemyRoom', count: 1 } },
  },
  {
    id: 'nineTurnBatching',
    name: '连炉九转',
    glyph: '转',
    cost: { insight: 30000, nineTurnPill: 4, crystal: 20 },
    desc: '连炉承接九转火候，减少反复起炉。九转炼丹加工效率 +50%，不改变每份用料与产出。',
    effects: { craftSpeedByRecipe: { refineNineTurnPill: 0.5 } },
    needs: { recipes: ["refineNineTurnPill"], upgrades: ["spiritCultivation","alchemyEssence","liquidArt","crystalPolishing"], building: { id: 'pillFurnace', count: 1 } },
  },
  {
    id: 'flowField',
    name: '灵流要诀',
    glyph: '流',
    cost: { insight: 1800, wood: 200, ore: 120 },
    desc: '把山间灵流理成沟渠，樵夫、采药人与矿工顺着流势干活，原料自己多出一截。灵木、灵草与玄铁产出各 +30%。',
    effects: { ratio: { wood: 0.3, herb: 0.3, ore: 0.3 } },
    // 研究按灵机费用与仓容推进；建筑、配方保留各自条件。
    needs: { upgrades: ['forestryArt', 'herbStudy'] },
  },
  {
    id: 'spiritCanal',
    name: '灵渠网络',
    glyph: '渠',
    cost: { insight: 6000, wood: 800, rock: 400 },
    desc: '把山间灵流引成渠网，木、药与矿料顺流而下。灵木、灵草与玄铁产出 +25%。',
    effectDesc: '因此采集顺着流势走：灵木、灵草与玄铁产出各 +25%。',
    effects: { ratio: { wood: 0.25, herb: 0.25, ore: 0.25 } },
    needs: { upgrades: ['flowField'] },
  },
  {
    id: 'liquidIrrigation',
    name: '灵液灌圃',
    glyph: '圃',
    cost: { insight: 9000, spiritLiquid: 8, herb: 800 },
    desc: '以灵液按节气灌圃，药性更足。灵草产出 +40%。',
    effectDesc: '因此圃中灵草更盛：灵草产出 +40%。',
    effects: { ratio: { herb: 0.4 } },
    needs: { upgrades: ['spiritCanal', 'liquidArt'] },
  },
  {
    id: 'veinInfuse',
    name: '矿脉通灵',
    glyph: '脉',
    cost: { insight: 8000, stone: 600, ore: 400 },
    desc: '以灵流疏通矿脉，玄铁与灵石更易采出。玄铁与灵石产出 +25%。',
    effectDesc: '因此矿脉贯通：玄铁与灵石产出各 +25%。',
    effects: { ratio: { ore: 0.25, stone: 0.25 } },
    needs: { upgrades: ['prospectStudy', 'spiritCanal'] },
  },
  {
    id: 'liquidVault',
    name: '液藏之术',
    glyph: '藏',
    cost: { insight: 12000, spiritLiquid: 12, plank: 20 },
    desc: '将凝液封灵原理用于气库。谷仓自身容量 +100%，灵气总仓容 +30%；灵液与灵晶无需仓容。',
    effectDesc: '强化谷仓并增加灵气缓冲，不为液态加工品另设仓库。',
    effects: { storageRatio: { qi: 0.3 }, buildingStorageRatio: { granary: 1 } },
    needs: { upgrades: ['qiPurify'], building: { id: 'granary', count: 1 } },
  },
  {
    id: 'runeVault',
    name: '符匣分装',
    glyph: '匣',
    cost: { insight: 16000, talisman: 20, plank: 30 },
    desc: '以符纹分隔香火与灵子。法藏自身容量 +200%，另保留香火总仓容 +50%、三类灵子总仓容 +25%。',
    effectDesc: '分格禁制扩充香火与三类灵子仓容。',
    effects: { storageRatio: { faith: 0.5, qiParticle: 0.25, yangParticle: 0.25, yinParticle: 0.25 }, buildingStorageRatio: { arcaneVault: 2 } },
    needs: { upgrades: ['arrayStandards'], building: { id: 'arcaneVault', count: 1 } },
  },
  {
    id: 'treasureVault',
    name: '药材保藏',
    glyph: '龛',
    cost: { insight: 20000, artifact: 12, pill: 30 },
    desc: '在库房内设置通风药架与隔潮矿匣，替代独立药藏。灵草总仓容 +50%，玄铁总仓容 +25%；加工品无需仓容。',
    effectDesc: '灵草仓容 +50%，玄铁仓容 +25%。',
    effects: { storageRatio: { herb: 0.5, ore: 0.25 } },
    needs: { upgrades: ['forgeArt', 'alchemyFire'], building: { id: 'warehouse', count: 1 } },
  },
  {
    id: 'particleRecover',
    name: '分子回用',
    glyph: '回',
    cost: { insight: 12000, daoTreatise: 8, qiParticle: 1200, crystal: 20, arrayBase: 8 },
    desc: '首座分灵阵产出后，可将一批分子和道论投入回收研究，为后续偏极和仙灵聚合扩产。灵气分子产出 +30%；基础耗气不降低，回用与扩阵均非破境前置。',
    effectDesc: '因此分子少逸散：灵气分子产出 +30%。',
    effects: { ratio: { qiParticle: 0.3 } },
    needs: { upgrades: ['particleTheory'], building: { id: 'splitArray', count: 1 } },
  },
  { effectDesc: '开放五类生产设施灵能改造，清零后手动重建。', id: 'poweredProduction', name: '灵能营造', glyph: '能', cost: { insight: 40000, daoTreatise: 4, steel: 8, crystal: 8 }, effects: {}, needs: { realm: 7, upgrades: ['energyApplication'] }, desc: '开放五类基础生产设施的灵能改造。改造清空本类数量，需手动重建并持续供能。' },

  {
    id: 'heatExchange', name: '冷凝换热', glyph: '冷',
    cost: { insight: 4800, steel: 6, arrayBase: 4, spiritLiquid: 10 },
    desc: '以晶核阵循环冷凝余热。每座运行中的晶核阵提供的冷却容量翻倍；高负荷加工共用冷却回路，散热不足时自动降载。',
    effects: { processingCoolingRatio: 1 },
    needs: { upgrades: ['liquidReflux', 'crystalPolishing'], building: { id: 'crystalArray', count: 1 } },
  },
  // ---------- 工程技艺：设备容量、加工效率与单位耗料 ----------
  {
    id: 'arrayStandards', name: '阵基规制', glyph: '规',
    cost: { insight: 350, plank: 6, ore: 150 },
    desc: '统一阵基尺寸与导灵接口，减少装配对位时间。阵基加工效率 +50%；不改变每份用料与收益。',
    effects: { craftSpeedByRecipe: { assembleArrayBase: 0.5 } },
    needs: { upgrades: ['arrayAssembly'], building: { id: 'talismanHall', count: 1 } },
  },
  {
    id: 'liquidReflux', name: '凝液回流', glyph: '回',
    cost: { insight: 1800, steel: 4, arrayBase: 3 },
    desc: '在凝液工位加设回流纹，捕集未凝气流。每份灵液耗气减少15%，手动与自动凝液均适用。',
    effects: { craftCostReduction: { condenseLiquid: 0.15 } },
    needs: { upgrades: ['liquidArt', 'steelWorking'] },
  },
  {
    id: 'runeStamping', name: '定纹模刻', glyph: '模',
    cost: { insight: 2400, steel: 6, arrayBase: 4, crystal: 3 },
    desc: '以预制纹模重复刻制标准构件。符箓与阵基加工效率 +100%；灵符仍需精密刻纹，继续共用符箓堂容量。',
    effects: { craftSpeedByRecipe: { drawTalisman: 1, assembleArrayBase: 1 } },
    // 造价里的灵晶要「凝晶工艺」才产得出：把该工艺列进前置，避免条目先露面却找不到来源。
    needs: { upgrades: ['arrayStandards', 'shapeRune', 'crystalCraft', 'etchTheory'], building: { id: 'talismanHall', count: 1 } },
  },
  // ---------- 单族技艺：由「修真应用·原理」资格承接 ----------
  {
    id: 'runeTools', name: '灵纹器具', glyph: '器',
    cost: { insight: 10000, talisman: 8, plank: 20 },
    desc: '以标准灵纹器具批量刻制符箓与阵基。符箓、阵基制作产出 +20%。',
    effects: { craftBonusByResource: { talisman: 0.2, arrayBase: 0.2 } },
    needs: { upgrades: ['qiRune', 'arrayAssembly', 'etchTheory'] },
  },
  {
    id: 'crystalCalib', name: '晶纹校准', glyph: '校',
    cost: { insight: 12000, crystal: 8, talisman: 20 },
    desc: '校准晶纹间距与灵液配比。灵液、灵晶制作产出 +20%。',
    effects: { craftBonusByResource: { spiritLiquid: 0.2, crystal: 0.2 } },
    needs: { upgrades: ['crystalCraft', 'crystalPolishing', 'precipitateTheory'] },
  },

  // ---------- D5＋D9：炼器效率专精（三项连续） ----------

  {
    id: 'artifactBatching',
    name: '器胚连锻',
    glyph: '锻',
    cost: { insight: 16000, steel: 20, crystal: 8 },
    desc: '器胚连续锻打，减少换炉等待。淬炼法器加工效率 +25%，不改变每份用料与产出。',
    effects: { craftSpeedByRecipe: { forgeArtifact: 0.25 } },
    needs: { recipes: ["forgeArtifact"], upgrades: ["artifactLore","spiritSmelting","temperTheory","forgeArt","crystalPolishing"], building: { id: 'forge', count: 1 } },
  },
  {
    id: 'spiritArtifactBatching',
    name: '连炉铸灵',
    glyph: '铸',
    cost: { insight: 30000, spiritArtifact: 4, crystal: 20 },
    desc: '连炉温养，灵器出得更快。铸灵器加工效率 +50%，不改变每份用料与产出。',
    effects: { craftSpeedByRecipe: { forgeSpiritArtifact: 0.5 } },
    needs: { recipes: ["forgeSpiritArtifact"], upgrades: ["artifactLore","spiritSmelting","temperTheory","forgeArt","crystalPolishing","compositeRune"], building: { id: 'forge', count: 1 } },
  },
  // 自修真页迁入：阵道精通的成果兑现，灵气主线的增益出口
  {
    id: 'arrayRefine', name: '阵纹精研', glyph: '纹',
    cost: { insight: 80000, talisman: 45, artifact: 20, crystal: 20 },
    desc: '一横一竖都有讲究。灵气产出 +60%，阵基、灵晶与灵符制作产出 +30%，符箓制作产出 +20%。',
    effects: { ratio: { qi: 0.6 }, craftBonusByResource: { arrayBase: 0.3, crystal: 0.3, spiritTalisman: 0.3, talisman: 0.2 } },
    needs: { upgrades: ['arrayMastery'] },
  },
  // ---------- 采集与种植：四条基础线 ----------
  {
    id: 'qiArt',
    name: '引气诀',
    glyph: '引',
    cost: { insight: 6, wood: 120 },
    desc: '最粗浅的吐纳法门，却是一切的开端。灵气产出 +10%。',
    effects: { ratio: { qi: 0.1 } },
    needs: { upgrades: ['qiOrigin'], building: { id: 'library', count: 1 } },
  },
  {
    id: 'forestryArt',
    name: '伐木要术',
    glyph: '伐',
    cost: { insight: 9, wood: 260 },
    desc: '顺纹下斧，省力三成。灵木产出 +20%。',
    effects: { ratio: { wood: 0.2 } },
    needs: { upgrades: ['qiArt'], building: { id: 'lumberYard', count: 1 } },
  },
  {
    id: 'prospectArt',
    name: '矿脉经',
    glyph: '脉',
    cost: { insight: 45, ore: 120, wood: 300 },
    desc: '看石色便知矿脉走向。玄铁产出 +20%。',
    effects: { ratio: { ore: 0.2 } },
    // 修真页另有「探矿术」（开放炼铁炉），这里改名避免同名混淆
    needs: { upgrades: ['prospectStudy'], building: { id: 'ironFurnace', count: 1 } },
  },
  {
    id: 'herbLore',
    name: '百草辨',
    glyph: '辨',
    cost: { insight: 45, herb: 150, wood: 300 },
    desc: '识得三百味灵草，采药不再空手而归。灵草产出 +20%。',
    effects: { ratio: { herb: 0.2 } },
    needs: { upgrades: ['herbStudy'], building: { id: 'herbGarden', count: 1 } },
  },
  // ---------- 四条线的第二层（链式前置） ----------
  {
    id: 'timberCraft',
    name: '铁木工艺',
    glyph: '铁',
    cost: { insight: 90, wood: 900, ore: 120 },
    desc: '用玄铁加固斧柄锯条，伐木快得不像话。灵木产出 +25%。',
    effects: { ratio: { wood: 0.25 } },
    needs: { upgrades: ['forestryArt'], building: { id: 'ironFurnace', count: 1 } },
  },
  {
    id: 'mountainChant',
    name: '入山谣',
    glyph: '谣',
    cost: { insight: 70, wood: 450 },
    desc: '樵夫的号子顺着山势走，一唱一和，斧子就轻了三分。樵夫产出 +30%。',
    effects: { jobRatio: { woodcutter: 0.3 } },
    needs: { upgrades: ['forestryArt'], buildings: [{ id: 'lumberYard', count: 1 }, { id: 'logHouse', count: 1 }] },
  },
  {
    id: 'deepShaft',
    name: '深邃坑道',
    glyph: '深',
    cost: { insight: 145, ore: 700, wood: 300 },
    desc: '顺着矿脉往深处打，玄铁自己往外冒。玄铁产出 +25%。',
    effects: { ratio: { ore: 0.25 } },
    needs: { upgrades: ['prospectArt'], building: { id: 'ironFurnace', count: 1 } },
  },
  {
    id: 'herbRotation',
    name: '药圃轮作',
    glyph: '轮',
    cost: { insight: 130, herb: 700, wood: 240 },
    desc: '四时轮种、地力不竭。灵草产出 +25%。',
    effects: { ratio: { herb: 0.25 } },
    needs: { upgrades: ['herbLore'], building: { id: 'herbGarden', count: 1 } },
  },
  {
    id: 'dewNurtureArt',
    name: '露培法',
    glyph: '培',
    cost: { insight: 160, herb: 800, spiritLiquid: 4 },
    desc: '晨露未干时下圃培土，仙草成活率高出一截。仙草制作产出 +15%。',
    effects: { craftBonusByResource: { immortalHerb: 0.15 } },
    needs: { upgrades: ['herbRotation'], building: { id: 'herbGarden', count: 1 } },
  },
  {
    id: 'spiritIrrigation',
    name: '灵泉灌溉',
    glyph: '泉',
    cost: { insight: 185, stone: 500, wood: 1200 },
    desc: '沿聚灵大阵梳理田间气脉，让引气与灌溉相互滋养。灵气产出 +15%。',
    effects: { ratio: { qi: 0.15 } },
    needs: { upgrades: ['fieldTillage'], building: { id: 'gatheringArray', count: 1 } },
  },

  // ---------- 仓储 ----------
  {
    id: 'caseStackArt',
    name: '叠匣术',
    glyph: '叠',
    cost: { insight: 260, stone: 1500, wood: 900, talisman: 3 },
    desc: '分格装箱、减少搬运空隙。每座库房自身容量 +100%，通用仓储 +1200（仅有限资源），灵机总仓容 +30%；加工品无需仓容。',
    // 灵机仓容百分比：定额给建筑，比例给技艺与研究应用（后者如 upgrades.js 的液藏之术 / 符匣分装），分工明确。
    effects: { buildingStorageRatio: { warehouse: 1 }, storageAll: 1200, storageRatio: { insight: 0.3 } },
    // 造价含符箓，而符箓要「符文入门 → 符箓堂」才产得出：列进前置，避免先露面却找不到来源。
    needs: { building: { id: 'warehouse', count: 1 }, upgrades: ['talismanArt'] },
  },

  // 仓储·加固线：
  // 对**已建成的仓储**再乘一遍上限 —— 同样几座库房，越到后期存得越多，
  // 不必靠盖几十座谷仓去顶破境要的那笔灵气。定额给建筑，比例给技艺与研究应用（见 caseStackArt 注）。
  {
    id: 'storeFrameArt',
    name: '加固仓架',
    glyph: '固',
    cost: { insight: 180, wood: 400, rock: 300 },
    desc: '横梁加铁箍、立柱下石础。库房与谷仓自身容量各 +50%，另保留灵气与基础物资总仓容 +20%。',
    effects: { buildingStorageRatio: { warehouse: 0.5, granary: 0.5 }, storageRatio: { qi: 0.2, wood: 0.2, rock: 0.2, stone: 0.2, ore: 0.2, herb: 0.2 } },
    // 起点补「库房 ≥ 1」：与《叠匣术》同口径，仓储技艺一律先有仓库再谈加固（见 docs/CRAFT-PROGRESSION.md#材料研究与兼容）。
    needs: { upgrades: ['earthArt'], building: { id: 'warehouse', count: 1 } },
  },
  {
    id: 'storeStoneArt',
    name: '叠石固本',
    glyph: '叠',
    cost: { insight: 1400, stone: 4000, ore: 2000 },
    desc: '以混灵土扩充原有仓房，承接元婴阶段大宗储备。库房与谷仓自身容量各 +200%，另保留灵气与基础物资总仓容 +35%。',
    effects: {
      buildingStorageRatio: { warehouse: 2, granary: 2 },
      storageRatio: { qi: 0.35, wood: 0.35, rock: 0.35, stone: 0.35, ore: 0.35, herb: 0.35 },
    },
    needs: { realm: 5, upgrades: ['storeFrameArt', 'earthEssence', 'spiritMortarArt'] },
  },
  {
    id: 'storeVoidArt',
    name: '须弥纳芥',
    glyph: '芥',
    cost: { insight: 6000, stone: 12000, plank: 60, crystal: 20 },
    desc: '以空间规制强化现有仓储。库房与谷仓自身容量各 +300%，法藏 +100%；另保留灵气与基础物资总仓容 +60%、仙灵力 +100%，同类加成相加。',
    effects: {
      buildingStorageRatio: { warehouse: 3, granary: 3, arcaneVault: 1 },
      storageRatio: { qi: 0.6, wood: 0.6, rock: 0.6, stone: 0.6, ore: 0.6, herb: 0.6, immortalForce: 1 },
    },
    needs: { upgrades: ['storeStoneArt', 'capacityRune'] },
  },

  // ---------- 宜居度 ----------
  {
    id: 'bondKnot',
    name: '安居结',
    glyph: '结',
    cost: { insight: 90, wood: 400, faith: 100 },
    desc: '同门腰间都佩一枚结，人心齐了，干活也带劲。宜居度 +4。',
    effects: { habitability: 4 },
    // 造价里的香火要「香火愿 → 山门 → 香使」才产得出：列进前置，避免先露面却找不到来源。
    needs: { building: { id: 'logHouse', count: 1 }, upgrades: ['incenseVow'] },
  },

  // ---------- 灵机 ----------
  {
    id: 'oralTeaching',
    name: '口传心授',
    glyph: '授',
    cost: { insight: 35, wood: 400 },
    desc: '当面讲解、抄录归档。灵机产出 +10%，典籍库自身提供的灵机与道札仓容 +40%。',
    effects: { ratio: { insight: 0.1 }, buildingStorageRatio: { scriptureArchive: 0.4 } },
    needs: { upgrades: ['qiMeasure'], building: { id: 'scriptureArchive', count: 1 } },
  },
  {
    id: 'starReading',
    name: '星象推演',
    glyph: '象',
    cost: { insight: 105, talisman: 8, herb: 300 },
    desc: '把星轨当算筹，推得比抄书快。灵机产出 +15%，灵机仓容 +50%。',
    effects: { ratio: { insight: 0.15 }, storageRatio: { insight: 0.5 } },
    needs: { upgrades: ['oralTeaching'], building: { id: 'academy', count: 1 } },
  },
  {
    id: 'zuowangArt',
    name: '坐忘功',
    glyph: '忘',
    cost: { insight: 125, wood: 600, stone: 300 },
    desc: '坐忘则神凝，悟道者一坐便是一昼夜。悟道者产出 +35%，灵机仓容 +60%。',
    effects: { jobRatio: { scholar: 0.35 }, storageRatio: { insight: 0.6 } },
    needs: { upgrades: ['starReading'], building: { id: 'library', count: 1 } },
  },

  {
    id: 'scriptureDebate',
    name: '经义互证',
    glyph: '证',
    cost: { insight: 3000, plank: 20, arrayBase: 4, daoNote: 4 },
    desc: '分席研读、相互诘问，以阵基记录论证中的分歧。悟道者产出 +25%，与坐忘功的岗位加成相加。',
    effects: { jobRatio: { scholar: 0.25 } },
    needs: { upgrades: ['zuowangArt'], building: { id: 'academy', count: 1 } },
  },
  {
    id: 'celestialDeduction',
    name: '观象参同',
    glyph: '参',
    cost: { insight: 12000, crystal: 20, arrayBase: 8, talisman: 20, daoTreatise: 4 },
    desc: '用灵晶留存星象，以阵基和符箓反复验算，将观测与经义相互印证。悟道者产出 +35%，与已有岗位加成相加。',
    effects: { jobRatio: { scholar: 0.35 } },
    needs: { upgrades: ['scriptureDebate', 'astrologyArt'], building: { id: 'observatory', count: 1 } },
  },

]

/** 核心技艺 + 可选模块（猎杀）贡献的技艺，按锚点插回保持原顺序 */
export const TECHNIQUES = [...insertAfter(CORE_TECHNIQUES, HUNT_TECHNIQUE_ANCHOR, HUNT_TECHNIQUES), ...WORLD_TECHNIQUES]
