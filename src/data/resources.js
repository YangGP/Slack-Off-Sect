/**
 * 资源定义。
 * baseMax 为仓储上限的基数，实际上限 = baseMax + 建筑/修真/技艺提供的仓储。
 * hidden 资源默认不在顶栏显示（例如飞升后才启用的仙缘）。
 */
import { insertAfter } from './modules.js'
import { HUNT_RESOURCES, HUNT_RESOURCE_ANCHOR } from '../modules/hunting/data.js'

const CORE_RESOURCES = [
  {
    id: 'qi',
    name: '灵气',
    glyph: '气',
    color: '#8ee6d0',
    baseMax: 500,
    desc: '宗门根基。弟子靠它吐纳修炼，一切营造皆由此起。',
  },
  {
    id: 'warrant',
    name: '信符',
    glyph: '符',
    color: '#d8b98a',
    baseMax: 100,
    // 仓容完全独立：不套通用扩仓（比例为 0），也不乘仙缘仓储倍率（isolatedStorage）。
    storageWeight: 0,
    isolatedStorage: true,
    desc: '宗门开具的差遣凭信：入山猎妖每趟百枚，拜访邻宗互市每回五十枚。基础备百枚之量，执符堂每座再供 300；不套通用扩仓，也不乘仙缘仓储倍率。',
  },
  {
    id: 'wood',
    name: '灵木',
    glyph: '木',
    color: '#9fd98a',
    baseMax: 200,
    desc: '后山灵木，可作屋梁、承载符文的木符牌与阵材。',
  },
  {
    id: 'rock',
    name: '矿石',
    glyph: '岩',
    color: '#b0a99f',
    baseMax: 250,
    desc: '山上凿下的普通矿石。垒墙砌基用它，灌入灵气便成灵石。采掘与炉料都按小数结算。',
  },
  {
    id: 'stone',
    name: '灵石',
    glyph: '石',
    color: '#9fc7ff',
    baseMax: 150,
    desc: '含灵气的矿物。可从灵石矿开采，也可向石材灌入灵气制作；山下市集与阵道皆认它。',
  },
  {
    id: 'spiritLiquid',
    name: '灵液',
    glyph: '液',
    color: '#8cd6e8',
    baseMax: 80,
    storageWeight: 0.04,
    desc: '灵气凝成的液态精华，压在玉瓶里十年不散。凝晶、育仙草和灵石矿的可选注灵增产都以它为引。',
  },
  {
    id: 'crystal',
    name: '灵晶',
    glyph: '晶',
    color: '#b7a7ff',
    baseMax: 30,
    storageWeight: 0.02,
    desc: '以符纹约束灵液凝成的稳定晶核。金丹后用于聚灵设施、观星与高级阵法。',
  },
  {
    id: 'ore',
    name: '玄铁',
    glyph: '铁',
    color: '#c8b7a6',
    baseMax: 150,
    desc: '深山玄铁，炼器之根本。',
  },
  {
    id: 'herb',
    name: '灵草',
    glyph: '草',
    color: '#a8e07a',
    baseMax: 150,
    desc: '药圃所产，炼丹必需。',
  },
  {
    id: 'plank',
    name: '木板',
    glyph: '板',
    color: '#c9a87c',
    baseMax: 50,
    storageWeight: 0.15,
    desc: '灵木刨出的精料。原木只配搭棚，正经殿宇的梁柱斗拱都要它。',
  },
  {
    id: 'cutStone',
    name: '石材',
    glyph: '砌',
    color: '#c9c1b4',
    baseMax: 60,
    storageWeight: 0.15,
    desc: '按纹理压制成块的营造石材。殿基、墙脚与塔身砌体都从它起。',
  },
  {
    id: 'paper',
    name: '灵纸',
    glyph: '纸',
    color: '#e3d6b8',
    baseMax: 50,
    storageWeight: 0.1,
    desc: '灵木沤浆抄成的纸。记事、成册、起稿、刻符都先落在纸上——有纸，才留得住灵机。',
  },
  {
    id: 'daoNote', name: '道札', glyph: '札', color: '#d8c99f',
    baseMax: 50, storageWeight: 0.04,
    desc: '将研读与试验所得记在灵木书札上。用于中期研究、科研建设与汇编道论。',
  },
  {
    id: 'daoTreatise', name: '道论', glyph: '论', color: '#b5c8eb',
    baseMax: 20, storageWeight: 0.015,
    desc: '汇集道札、交互论证而成的理论成果。用于灵子研究、高级技艺与绘制阵图。',
  },
  {
    id: 'arrayDiagram', name: '阵图', glyph: '图', color: '#c6b5eb',
    baseMax: 10, storageWeight: 0.005,
    desc: '将道论落实为符纹、阵位与工序齐备的工程图。用于湮灭、仙灵研究和高级建设。',
  },
  {
    id: 'steel',
    name: '玄钢',
    glyph: '钢',
    color: '#b8c4d0',
    baseMax: 30,
    storageWeight: 0.04,
    desc: '玄铁反复折叠锻打，杂质尽去 —— 一剑之锋，从此有了骨。',
  },
  {
    id: 'arrayBase',
    name: '阵基',
    glyph: '基',
    color: '#c9a87c',
    baseMax: 20,
    storageWeight: 0.03,
    desc: '木板搭骨、玄铁固结，导灵纹与固形纹直接刻入材料。金丹期宗门设施共用的阵法构件。',
  },
  {
    id: 'runeStone',
    name: '灵纹石',
    glyph: '纹',
    color: '#b9c7e8',
    baseMax: 20,
    storageWeight: 0.05,
    desc: '用符箓在石材上印入导灵纹的营造构件。高塔与奇观的砌体用它承托阵纹。',
  },
  {
    id: 'spiritMortar',
    name: '混灵土',
    glyph: '土',
    color: '#b8c4d0',
    baseMax: 100,
    storageWeight: 0.04,
    desc: '灵石研磨成粉，以灵液胶结成可浇筑、可刻纹的建材。用于地基、池壁与仓库。',
  },
  {
    id: 'ironMortar',
    name: '玄铁混灵土',
    glyph: '砼',
    color: '#b8c4d0',
    baseMax: 60,
    storageWeight: 0.025,
    desc: '以玄铁骨架增强混灵土，承受大型殿宇与阵法的结构负荷。',
  },
  {
    id: 'mithril',
    name: '秘银',
    glyph: '银',
    color: '#b8c4d0',
    baseMax: 30,
    storageWeight: 0.015,
    desc: '从矿石中提炼的储灵金属，适合容纳灵气与稳定灵子。用于储灵内衬和高级合金。',
  },
  {
    id: 'arcaneGold',
    name: '玄金',
    glyph: '金',
    color: '#b8c4d0',
    baseMax: 20,
    storageWeight: 0.01,
    desc: '灵液浸炼玄铁与秘银形成的储灵合金，适合顶级器身、阵体和灵子设施。',
  },
  {
    id: 'crystalSilver',
    name: '晶银',
    glyph: '晶',
    color: '#b8c4d0',
    baseMax: 20,
    storageWeight: 0.008,
    desc: '秘银承托灵晶的有序结构，气机稳定、控制精确，是顶级阵眼与控制核心的材料。',
  },
  {
    id: 'immortalHerb',
    name: '仙草',
    glyph: '仙',
    color: '#a8e6a1',
    baseMax: 20,
    storageWeight: 0.02,
    desc: '以灵泉与灵液培育，草叶上凝着露似的灵光。',
  },
  {
    id: 'pill',
    name: '丹药',
    glyph: '丹',
    color: '#ffb46b',
    baseMax: 50,
    storageWeight: 0.1,
    desc: '服之安神定气，助弟子破境；参悟丹道育养后可直接服用补入修为。',
  },
  {
    // 二级丹：补 pill 与 nineTurnPill 之间的断层（见 docs/CRAFT-PROGRESSION.md#材料研究与兼容）。
    // 承接元婴～化神的中阶研究费用与护道，使高阶丹不再只依赖一件法宝。
    id: 'condensePill',
    name: '凝元丹',
    glyph: '丹',
    color: '#ffca80',
    baseMax: 30,
    storageWeight: 0.03,
    desc: '以元气凝形、君臣相济的二品灵丹，药力较丹药更纯，是元婴后常服的进境之物。',
  },
  {
    id: 'nineTurnPill',
    name: '九转丹',
    glyph: '丹',
    color: '#ffb347',
    baseMax: 10,
    storageWeight: 0.01,
    desc: '九转九炼，一炉只出数枚，可作高阶破境材料，也可直接服用补入大量修为。',
  },
  {
    id: 'talisman',
    name: '符箓',
    glyph: '符',
    color: '#ffe08a',
    baseMax: 50,
    storageWeight: 0.1,
    desc: '以灵纸起稿定形、刻入简单符文的成品。可镇妖避劫，也能换些香火钱。',
  },
  {
    id: 'spiritTalisman',
    name: '灵符',
    glyph: '灵',
    color: '#ffe9b0',
    baseMax: 15,
    storageWeight: 0.015,
    desc: '以玄钢符牌承载纳灵纹，灵液注灵、香火辅助定纹而成的高阶符。金属载体能承托更强气机。',
  },
  {
    id: 'artifact',
    name: '法器',
    glyph: '器',
    color: '#d7a6ff',
    baseMax: 50,
    storageWeight: 0.06,
    desc: '御剑飞行的门面，也是宗门的战力。',
  },
  {
    id: 'spiritArtifact',
    name: '灵器',
    glyph: '灵',
    color: '#c9a6ff',
    baseMax: 10,
    storageWeight: 0.01,
    desc: '玄钢加固法器，内部刻入相互协作的复合符文，器物开始自行运转气机。',
  },
  {
    id: 'spiritTreasure',
    name: '灵宝',
    glyph: '宝',
    color: '#ffd6f5',
    baseMax: 5,
    storageWeight: 0.003,
    // 它不是"某种材料炼上去"，而是三条进阶支线**合起来**才成的一件东西
    desc: '灵器为骨、九转丹为髓、灵符为纹 —— 三样缺一，都只是半件宝物。',
  },
  {
    id: 'qiParticle',
    name: '灵气分子',
    glyph: '分',
    color: '#c9b8ff',
    baseMax: 100,
    desc: '从灵气中离析、集中收集的稳定分子：正负两枚灵子相抱而成，其外中和。过偏极阵输入解离之力，才分出自由正负灵子。',
  },
  {
    id: 'yangParticle',
    name: '正灵子',
    glyph: '阳',
    color: '#ffd0a8',
    baseMax: 50,
    desc: '灵气分子解离后携带正灵荷的一端，常用于外放、生发与光热之势；既可疗伤，也可造成灼伤。',
  },
  {
    id: 'yinParticle',
    name: '负灵子',
    glyph: '阴',
    color: '#a8c8ff',
    baseMax: 50,
    desc: '灵气分子解离后携带负灵荷的一端，常用于收敛、封护与保存。普通相遇可复合，满足受控阵形与转换门槛才会湮灭。',
  },
  {
    id: 'qiEnergy',
    name: '灵能',
    glyph: '能',
    color: '#fff2a8',
    baseMax: 1000,
    desc: '正负灵子湮灭时释放的至纯灵力。极不稳定，会自己逸散 —— 所以只能靠持续湮灭维持。',
  },
  {
    id: 'immortalForce',
    name: '仙灵力',
    glyph: '仙',
    color: '#e6c8ff',
    baseMax: 100,
    storageWeight: 0.5,
    desc: '灵气分子在灵能充沛处吸能聚合而成的稳定高阶结构，飞升前最后一种基础材料。炼虚后发现；稳定不逸散，用于后期研究、营造、法宝与成道准备。',
  },
  {
    id: 'ascensionSeal',
    name: '飞升阵印',
    glyph: '印',
    color: '#fff2a8',
    baseMax: 400,
    storageWeight: 0.01,
    noProduction: true,
    desc: '以湮灭灵能反复固结秘银与灵符，刻成稳定的飞升阵印。不会逸散，用于渡劫准备。',
  },
  {
    id: 'insight',
    // 改名（原「灵机」）：灵机 = 悟道所得的"机制" —— 一字兼顾"顿悟"与"可推演的机理"，
    // 与灵质（灵气/灵液/灵晶）、粒子（灵气分子/正负灵子）、能量（灵能）同一套科学修真的口径。
    // id 保持 insight 不变，旧存档不受影响。
    name: '灵机',
    glyph: '机',
    color: '#8ab4ff',
    baseMax: 200,
    desc: '弟子悟道所得的灵机。可推演功法、参悟境界，也可用于祭炼法宝。',
  },
  {
    id: 'faith',
    name: '香火',
    glyph: '香',
    color: '#ff9fb0',
    baseMax: 100,
    desc: '山下香客的念力，可安稳人心、招徕门徒。冲关时可供奉祈愿，增加突破成功率；需求与加成因目标境界而异，后期需更多香火抵御更强天劫。',
  },
  {
    id: 'vow',
    name: '愿力',
    glyph: '愿',
    color: '#ffc48a',
    baseMax: Infinity,
    noProduction: true,
    storageWeight: 0,
    desc: '香客念力经《凝愿法》立成的大愿。本世积累，可投入仪轨或证心；转世、飞升与身死时清空。',
  },
  {
    id: 'daoHeart',
    name: '道心',
    glyph: '心',
    color: '#8be0c8',
    baseMax: Infinity,
    noProduction: true,
    storageWeight: 0,
    desc: '以愿力证得的心性，跨轮回积累。用于永久修持，不随转世、飞升或身死清空。',
  },
  {
    id: 'dao',
    name: '道果',
    glyph: '果',
    color: '#c9a0ff',
    baseMax: Infinity,
    hidden: true,
    noProduction: true,
    desc: '舍下独自成仙之机，携回留给后来者的修行传承。飞升时按在宗弟子的本世境界进度贡献与同心度结算：基础 1 颗加培养道果，用于仙途商店永久培养修持；余额不提高产出或仙缘。',
  },
  {
    id: 'karma',
    name: '仙缘',
    glyph: '缘',
    color: '#ffd76b',
    baseMax: Infinity,
    hidden: true,
    noProduction: true,
    desc: '转世与飞升带走的因果。每点仙缘永久提升全局产出与有限仓储容量；也可在「仙缘」页修持永久特权。产出每点 +1%（软上限 +200%），仓储每点 +0.05%（软上限 +50%）；累计修持投入的前50点仍与余额合计提供基础产出，仓储和道树只计余额。',
  },
]

/** 稳定加工品可以累积；原料、粒子及能量仍由有限仓容约束。 */
export const UNCAPPED_CRAFTED_RESOURCES = new Set([
  'plank', 'cutStone', 'paper', 'daoNote', 'daoTreatise', 'arrayDiagram', 'steel', 'arrayBase', 'runeStone',
  'spiritMortar', 'ironMortar', 'mithril', 'arcaneGold', 'crystalSilver',
  'spiritLiquid', 'crystal', 'immortalHerb', 'pill', 'condensePill', 'nineTurnPill',
  'talisman', 'spiritTalisman', 'artifact', 'spiritArtifact', 'spiritTreasure', 'ascensionSeal',
])
for (const resource of CORE_RESOURCES) {
  if (UNCAPPED_CRAFTED_RESOURCES.has(resource.id)) resource.baseMax = Infinity
}

/** 核心资源 + 可选模块（猎杀）贡献的资源，按锚点插回保持原顺序 */
const WORLD_RESOURCES = [
  ['heavenBrick', '天砖', '砖'], ['worldBeam', '界梁', '梁'], ['worldCore', '界枢', '枢'],
  ['clearMarrow', '清灵髓', '髓'], ['worldSand', '镇界砂', '砂'],
].map(([id, name, glyph]) => ({ id, name, glyph, color: '#a3cfc0', baseMax: Infinity, noProduction: true,
  desc: id === 'clearMarrow' ? '洗髓小界所得，用于渡劫弟子个人终极准备。' : id === 'worldSand' ? '护道小界所得，用于全宗集体渡劫。' : '天工坊合成的世界建设材料，本世消耗、轮回清空。' }))
export const RESOURCES = [...insertAfter(CORE_RESOURCES, HUNT_RESOURCE_ANCHOR, HUNT_RESOURCES), ...WORLD_RESOURCES]

export const RESOURCE_MAP = Object.fromEntries(RESOURCES.map((r) => [r.id, r]))

/** 资源显示名，未知 id 原样返回；各组件与效果文案统一走这里。 */
export function resourceName(id) {
  return RESOURCE_MAP[id]?.name || id
}

/** 顶栏显示顺序（隐藏资源另算） */
export const VISIBLE_RESOURCES = RESOURCES.filter((r) => !r.hidden).map((r) => r.id)

/** 左栏按用途分组；混合来源的灵石、玄铁仍属于基础原料。 */
export const RESOURCE_GROUPS = [
  { id: 'cultivation', name: '修行资源', resources: ['qi', 'insight', 'warrant'] },
  { id: 'faith', name: '香火修持', resources: ['faith', 'vow', 'daoHeart'] },
  { id: 'knowledge', name: '知识典籍', resources: ['daoNote', 'daoTreatise', 'arrayDiagram'] },
  { id: 'basic', name: '基础资源', resources: ['wood', 'rock', 'ore', 'herb', 'stone'] },
  { id: 'materials', name: '加工材料', resources: ['plank', 'cutStone', 'paper', 'steel', 'arrayBase', 'runeStone', 'spiritMortar', 'ironMortar', 'mithril', 'arcaneGold', 'crystalSilver', 'spiritLiquid', 'crystal', 'immortalHerb'] },
  { id: 'crafted', name: '丹符器物', resources: ['pill', 'condensePill', 'nineTurnPill', 'talisman', 'spiritTalisman', 'artifact', 'spiritArtifact', 'spiritTreasure'] },
  { id: 'hunting', name: '猎杀物资', resources: ['beastHide', 'beastBone', 'spiritFur', 'innerCore', 'spiritCore', 'beastEssencePill', 'spiritMarrowPill', 'healingHerb', 'huntSupply', 'huntRecovery', 'huntCharm'] },
  { id: 'worlds', name: '世界仙材', resources: ['heavenBrick', 'worldBeam', 'worldCore', 'clearMarrow', 'worldSand'] },
  { id: 'energy', name: '灵子与灵能', resources: ['qiParticle', 'yangParticle', 'yinParticle', 'qiEnergy', 'immortalForce', 'ascensionSeal'] },
]
