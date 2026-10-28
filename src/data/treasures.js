/**
 * 法宝 —— 专攻器具层（研究 → 技艺 → 法宝三层线的二级应用）。
 *
 * 2026-10-28 自技艺页独立（规则见 docs/DESIGN.md，参数见 docs/TABLES.md）：
 *   - 定位：专攻器具，只盯 1~2 个资源或一个场景，幅度约为技艺最高档的 1.5~2 倍；
 *     普适加成（多配方/多资源/产能/仓储）归技艺线。
 *   - 成本：炼成只花材料（原 cost.insight 按 1 insight = 4 stone 折算并入灵石），
 *     祭炼（refine）才花灵机 —— 「材料炼形、灵机炼意」。
 *   - 前置：needs.upgrades 统一指向技艺条目，补齐「研究 → 技艺 → 法宝」层级。
 *   - 猎场联动与扩域效果挂 refineUnlocks：祭炼达标才生效；旧档已达标等级直接生效。
 *     传音玉简的互市机缘为重设后的基础效果，炼成即得。
 *
 * 与技艺共用 research()/refineTreasure() 与 state.upgrades/state.treasureLevels 存档字段。
 */
export const TREASURES = [
  {
    id: 'spiritBanner',
    name: '聚灵幡',
    glyph: '幡',
    kind: 'treasure',
    cost: { wood: 600, stone: 380 },
    refine: { insight: 150 }, // 祭炼要打坐参悟：炼成只花材料，祭炼才花灵机
    desc: '按灵源考的图样缝成的幡，为气田引来浓聚的灵气。灵气产出 +70%。',
    effects: { ratio: { qi: 0.7 } },
    refineUnlocks: [
      { level: 3, effects: { ratio: { herb: 0.15 } }, desc: '幡面药纹渐显，药圃也沾了幡光。灵草产出再 +15%。' },
    ],
    needs: { upgrades: ['qiArt'], building: { id: 'logHouse', count: 1 } },
  },
  {
    id: 'alchemyCauldron',
    name: '九转丹炉',
    glyph: '炉',
    kind: 'treasure',
    cost: { pill: 10, herb: 600, stone: 900 },
    refine: { insight: 500, materials: { immortalHerb: 5, nineTurnPill: 1 }, materialFromLevel: 2 }, // 祭炼要打坐参悟：炼成只花材料，祭炼才花灵机
    desc: '炼丹术推演出的炉子，火候不必再靠手感，专攻丹道一脉。丹药与九转丹制作产出 +60%。',
    effects: { craftBonusByResource: { pill: 0.6, nineTurnPill: 0.6 } },
    refineUnlocks: [
      { level: 3, effects: { craftBonusByResource: { spiritLiquid: 0.5 } }, desc: '炉壁凝露成液，顺手也炼出好灵液。灵液制作产出 +50%。' },
    ],
    needs: { upgrades: ['alchemyFire'], building: { id: 'alchemyRoom', count: 1 } },
  },
  {
    id: 'flyingSword',
    name: '飞剑',
    glyph: '剑',
    kind: 'treasure',
    cost: { artifact: 14, ore: 2000, stone: 2600 },
    refine: { insight: 1500, materials: { steel: 2, spiritArtifact: 1 }, materialFromLevel: 2 }, // 祭炼要打坐参悟：炼成只花材料，祭炼才花灵机
    desc: '剑光穿林破岩，专司分割器胚。法器与灵器制作产出 +60%。',
    effects: { craftBonusByResource: { artifact: 0.6, spiritArtifact: 0.6 } },
    refineUnlocks: [
      { level: 1, effects: { huntSuccessBonus: 0.03 }, desc: '剑光出鞘，弟子猎杀成功率 +3 个百分点。' },
    ],
    needs: { upgrades: ['swordFlight'] },
  },
  {
    id: 'wardTalisman',
    name: '镇岳符',
    glyph: '镇',
    kind: 'treasure',
    cost: { talisman: 12, wood: 1000, stone: 1060 },
    refine: { insight: 600 }, // 祭炼要打坐参悟：炼成只花材料，祭炼才花灵机
    desc: '以镇守纹稳住林木与药圃的气机，专攻灾损减免。灵木、灵草灾损额外减免各40%，与护山大阵合计最多减免80%。',
    effects: { disasterGuardByResource: { wood: 0.4, herb: 0.4 } },
    refineUnlocks: [
      { level: 1, effects: { huntInjuryReduction: 0.2 }, desc: '符光护身，弟子猎杀受伤率 −20%。' },
    ],
    needs: { upgrades: ['runeTools'] },
  },
  {
    id: 'jadeSlip',
    name: '传音玉简',
    glyph: '简',
    kind: 'treasure',
    cost: { stone: 1360, talisman: 6 },
    refine: { insight: 600 }, // 祭炼要打坐参悟：炼成只花材料，祭炼才花灵机
    desc: '把讲经堂的道理刻进玉里，与邻宗道友传讯结缘。互市机缘概率 +5 个百分点（仍受总上限约束）。',
    effects: { fortuneBonus: 0.05 },
    needs: { upgrades: ['oralTeaching'] },
  },
  {
    id: 'astrolabe',
    name: '观星盘',
    glyph: '盘',
    kind: 'treasure',
    cost: { stone: 2360, artifact: 6 },
    refine: { insight: 1100 }, // 祭炼要打坐参悟：炼成只花材料，祭炼才花灵机
    desc: '照着星轨铸成的盘，推演天时不用再抬头，专司星轨推演之力。灵机产出 +60%。',
    effects: { ratio: { insight: 0.6 } },
    needs: { upgrades: ['starReading'] },
  },
  {
    id: 'calmMat',
    name: '静心蒲团',
    glyph: '蒲',
    kind: 'treasure',
    cost: { herb: 1400, wood: 1200, stone: 1540 },
    refine: { insight: 900 }, // 祭炼要打坐参悟：炼成只花材料，祭炼才花灵机
    desc: '坐在上面杂念自消，弟子也不那么爱闹了。宜居度 +10。',
    effects: { habitability: 10 },
    needs: { upgrades: ['zuowangArt'] },
  },
  {
    id: 'dustBell',
    name: '清尘铃',
    glyph: '尘',
    kind: 'treasure',
    cost: { wood: 300, ore: 80, talisman: 2, stone: 440 },
    refine: { insight: 400, materials: { ore: 25 }, materialFromLevel: 1 },
    desc: '玄铁铃铭刻固形纹，引导尘埃沉降，让居所保持洁净。宜居度 +12。',
    effects: { habitability: 12 },
    needs: { upgrades: ['runeTools'] },
  },
  {
    id: 'peaceBanner',
    name: '安居灵幡',
    glyph: '安',
    kind: 'treasure',
    cost: { plank: 8, spiritTalisman: 3, spiritLiquid: 6, stone: 3600 },
    refine: { insight: 3000, materials: { spiritTalisman: 1 }, materialFromLevel: 1 },
    desc: '灵木幡杆承载复合符文，灵符调节居所气机，静修与日常起居互不相扰。宜居度 +20。',
    effects: { habitability: 20 },
    needs: { upgrades: ['bondKnot'] },
  },
  {
    id: 'mountainPlate',
    name: '护山阵盘',
    glyph: '盘',
    kind: 'treasure',
    cost: { ore: 2500, talisman: 10, stone: 4840 },
    refine: { insight: 2200, materials: { arrayBase: 2, spiritTalisman: 1 }, materialFromLevel: 1 },
    desc: '阵纹落在器物上，比刻在山石上更灵，专司阵基一脉。阵基产出 +80%。',
    effects: { ratio: { arrayBase: 0.8 } },
    needs: { upgrades: ['arrayRefine'] },
  },
  {
    id: 'vowCauldron',
    name: '聚愿鼎',
    glyph: '鼎',
    kind: 'treasure',
    page: 'faith',
    cost: { faith: 2000, talisman: 12, stone: 4880 },
    refine: { insight: 2400 }, // 祭炼要打坐参悟：炼成只花材料，祭炼才花灵机
    desc: '祖师殿里那口鼎，把香客的愿力收得更干净。香火产出 +80%。',
    effects: { ratio: { faith: 0.8 } },
    needs: { upgrades: ['incenseInk'] },
  },
  {
    id: 'voidRing',
    name: '纳物戒',
    glyph: '戒',
    kind: 'treasure',
    cost: { stone: 14200, artifact: 25, wood: 4000 },
    refine: { insight: 6000, materials: { spiritTreasure: 1 }, materialFromLevel: 2 }, // 祭炼要打坐参悟：炼成只花材料，祭炼才花灵机
    desc: '须弥纳芥的小成之作：戒中别有洞天，专收猎场兽材。灵兽皮仓储 +300，灵兽骨仓储 +200。',
    effects: { storage: { beastHide: 300, beastBone: 200 } },
    needs: { upgrades: ['storeVoidArt'] },
  },
  {
    id: 'zhenyueSeal',
    name: '镇岳印',
    glyph: '印',
    kind: 'treasure',
    cost: { talisman: 50, artifact: 35, ore: 8000, stone: 25400 },
    refine: { insight: 12000 }, // 祭炼要打坐参悟：炼成只花材料，祭炼才花灵机
    desc: '一方玉印镇住山脉气眼，石脉应印而开。灵石产出 +100%。',
    effects: { ratio: { stone: 1.0 } },
    needs: { upgrades: ['arrayRefine'] },
  },
  {
    id: 'crystalLamp',
    name: '七宝晶灯',
    glyph: '灯',
    kind: 'treasure',
    cost: { crystal: 4, talisman: 12, stone: 1400 },
    refine: { insight: 1800 }, // 祭炼要打坐参悟：炼成只花材料，祭炼才花灵机
    desc: '晶纹精修的成品：七枚灵晶为芯，灯焰不摇，晶核成色更匀。灵晶制作产出 +60%。',
    effects: { craftBonusByResource: { crystal: 0.6 } },
    needs: { upgrades: ['crystalPolishing'] },
  },
  {
    id: 'trialBell',
    name: '试炼钟',
    glyph: '钟',
    kind: 'treasure',
    cost: { artifact: 6, steel: 3, stone: 3800 },
    refine: { insight: 2900 }, // 祭炼要打坐参悟：炼成只花材料，祭炼才花灵机
    desc: '试炼塔的晨钟：钟声一响，闻声而起，塔里塔外宜居度回稳。宜居度 +15。',
    effects: { habitability: 15 },
    refineUnlocks: [
      { level: 1, effects: { huntYieldBonus: 0.05 }, desc: '钟声激越，弟子历练出真知。猎杀收获 +5%。' },
    ],
    needs: { upgrades: ['breakthroughArt'] },
  },
  {
    id: 'starHammer',
    name: '锻星锤',
    glyph: '锤',
    kind: 'treasure',
    cost: { ore: 3000, steel: 6, artifact: 12, stone: 5200 },
    refine: { insight: 4200 }, // 祭炼要打坐参悟：炼成只花材料，祭炼才花灵机
    desc: '锤面星纹密布，专司淬玄一脉，玄钢折叠九次不起一层杂质。玄钢制作产出 +60%。',
    effects: { craftBonusByResource: { steel: 0.6 } },
    needs: { upgrades: ['artifactBatching'] },
  },
  {
    id: 'dipoleChest',
    name: '灵气分子匣',
    glyph: '匣',
    kind: 'treasure',
    cost: { crystal: 20, arrayBase: 5, stone: 6000 },
    refine: { insight: 5000 }, // 祭炼要打坐参悟：炼成只花材料，祭炼才花灵机
    desc: '《灵子论》的成果：匣中纹路收集离析出的灵气分子，减少输送逸散、提高有效回收量。灵气分子产出 +80%。',
    effects: { ratio: { qiParticle: 0.8 } },
    needs: { upgrades: ['particleRecover'] },
  },
  {
    id: 'yinyangPendant',
    name: '阴阳双鱼佩',
    glyph: '鱼',
    kind: 'treasure',
    cost: { spiritArtifact: 3, crystal: 30, stone: 7200 },
    refine: { insight: 5600, materials: { qiParticle: 8 }, materialFromLevel: 1 }, // 祭炼追加灵气分子，正合其题
    desc: '一玉双鲤，首尾相衔。两极之势引导解离后的正负灵子分流，减少复合与输送损耗。正灵子与负灵子产出 +70%。',
    effects: { ratio: { yangParticle: 0.7, yinParticle: 0.7 } },
    needs: { upgrades: ['heatExchange'] },
  },
  {
    id: 'annihilationLamp',
    name: '湮灭心灯',
    glyph: '焰',
    kind: 'treasure',
    cost: { spiritArtifact: 4, nineTurnPill: 8, stone: 8800 },
    refine: { insight: 6800, materials: { yangParticle: 4, yinParticle: 4 }, materialFromLevel: 1 }, // 灯芯吃的就是一对正负灵子
    desc: '灯芯稳住湮灭之势，持续成对供料才能维持灯焰，提高可回收灵能、减少散失。灵能产出 +80%。',
    effects: { ratio: { qiEnergy: 0.8 } },
    needs: { upgrades: ['poweredProduction'] },
  },
  {
    id: 'energyCore',
    name: '灵能枢',
    glyph: '枢',
    kind: 'treasure',
    cost: { steel: 12, crystal: 25, spiritArtifact: 3, stone: 10400 },
    refine: { insight: 8000 }, // 祭炼要打坐参悟：炼成只花材料，祭炼才花灵机
    desc: '持续消耗灵能的枢纽，专司供能：提供10单位加工供能容量。基础维持每秒消耗灵能0.1，加工加速按实际负荷耗能。供能容量与维持费随祭炼同比增长，断供或停用时失效。',
    effects: { processingPowerCapacity: 10 },
    refineUnlocks: [
      { level: 3, effects: { processingPowerCapacity: 4 }, desc: '枢纹再开一层，供能容量再 +4。' },
    ],
    upkeep: { qiEnergy: 0.1 },
    needs: { upgrades: ['poweredProduction'] },
  },
  {
    id: 'immortalJade',
    name: '仙灵玉',
    glyph: '玉',
    kind: 'treasure',
    cost: { crystal: 40, immortalForce: 2, spiritArtifact: 4, stone: 12800 },
    refine: { insight: 9600, materials: { immortalForce: 2 }, materialFromLevel: 1 }, // 祭炼继续吃仙灵力，正合其题
    desc: '仙灵力凝成的玉髓，稳住聚合之势、减少逸散。仙灵力产出 +80%。',
    effects: { ratio: { immortalForce: 0.8 } },
    refineUnlocks: [
      { level: 5, effects: { ratio: { immortalForce: 0.15 } }, desc: '玉髓温养愈透，仙灵力产出再 +15%。' },
    ],
    needs: { upgrades: ['spiritDistribution'] },
  },
  {
    // 玄铁工具一套三件：斧（伐木）、镐（采矿）、百炼（矿工合璧）。
    // 斧与百炼工具使用岗位加成；玄铁镐只增加矿石，避免放大玄铁与天然灵石。
    id: 'ironAxe',
    name: '玄铁斧',
    glyph: '斧',
    kind: 'treasure',
    cost: { ore: 60, wood: 400, stone: 360 },
    refine: { insight: 300, materials: { ore: 40 }, materialFromLevel: 2 }, // 祭炼要打坐参悟：炼成只花材料，祭炼才花灵机
    desc: '玄铁锻的斧头，刃口淬过灵泉，落斧时木纹自己让路。樵夫每人 +80% 灵木。',
    effects: { jobRatio: { woodcutter: 0.8 } },
    needs: { upgrades: ['forestryArt'] },
  },
  {
    id: 'ironPick',
    name: '玄铁镐',
    glyph: '镐',
    kind: 'treasure',
    cost: { ore: 80, wood: 200, stone: 360 },
    refine: { insight: 300, materials: { ore: 50 }, materialFromLevel: 2 },
    desc: '镐头是整块玄铁打出来的，一镐下去石屑自己裂。矿石产出 +80%。',
    effects: { ratio: { rock: 0.8 } },
    needs: { upgrades: ['prospectArt'] },
  },
  {
    id: 'temperedTools',
    name: '百炼工具',
    glyph: '具',
    kind: 'treasure',
    cost: { ore: 300, steel: 3, stone: 1400 },
    refine: { insight: 900, materials: { steel: 2, ore: 100 }, materialFromLevel: 2 },
    desc: '斧、镐、锯、凿各一件，按同一炉火反复锻打，彼此咬合得严丝合缝，专助矿工。矿工每人 +80% 矿石。',
    effects: { jobRatio: { miner: 0.8 } },
    needs: { upgrades: ['liquidReflux'] },
  },
  {
    // 2026-10-28 新增：补齐灵草线「研究 → 技艺 → 法宝」三层断点的专攻法宝。
    id: 'herbPouch',
    name: '百草囊',
    glyph: '囊',
    kind: 'treasure',
    cost: { herb: 800, wood: 400, stone: 600 },
    refine: { insight: 600, materials: { immortalHerb: 1 }, materialFromLevel: 2 }, // 祭炼续以仙草，正合其题
    desc: '露培法一脉相传的药囊，缝入百草纹样，晨露未晞时收尽药圃精华。灵草产出 +80%。',
    effects: { ratio: { herb: 0.8 } },
    needs: { upgrades: ['dewNurtureArt'] },
  },
]

export const TREASURE_MAP = Object.fromEntries(TREASURES.map((t) => [t.id, t]))
