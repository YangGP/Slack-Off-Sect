/**
 * 宗门外交 —— 数据：把过剩资源换成紧缺的稀缺资源。
 *
 * 五家宗门、固定汇率 + 机缘骰；关系等级提升所得并解锁专属机缘。
 * 交易不付冷却，改与猎杀共用「信符」（warrant）：每回互市消耗 50 枚，
 * 备猎与互市抢同一份凭信（来源：执符使岗位）。
 * 方案与决策见 docs/ROADMAP.md D6。
 */

/** 全局参数：信符为单一旋钮，后续按实测调整。 */
export const DIPLOMACY = {
  /** 每回互市消耗的信符（与猎杀出征共用同一资源，见 resources.js 的 warrant）。 */
  WARRANT_COST: 50,
  /** 机缘骰基础概率。 */
  FORTUNE_BASE: 0.08,
  /** 每座山门（启用中）加的概率。 */
  FORTUNE_PER_GATE: 0.01,
  /** 机缘概率上限。 */
  FORTUNE_CAP: 0.35,
  /** 开放境界：筑基起（3），与《山野猎法》看齐；实际还受《邻宗往来》研究与山门约束。 */
  MIN_REALM: 3,
}

/**
 * 宗门关系等级（2026-10-28）：长期互市积累好感，收益按宗独立。
 * 积分：每回成功互市 +1，触发机缘再 +1；随转世/飞升/身死重置（模块切片换新）。
 */
export const RELATION_TIERS = [
  { id: 0, name: '初识', min: 0, fortuneBonus: 0, gainBonus: 0 },
  { id: 1, name: '相熟', min: 30, fortuneBonus: 0.02, gainBonus: 0 },
  { id: 2, name: '友好', min: 100, fortuneBonus: 0.04, gainBonus: 0.04 },
  { id: 3, name: '深交', min: 300, fortuneBonus: 0.06, gainBonus: 0.08 },
]

/** 关系点数上限（sanitize 用） */
export const RELATION_MAX_POINTS = 9999

export const DIPLOMACY_SECTS = [
  {
    id: 'herbValley',
    name: '药泉谷',
    glyph: '泉',
    desc: '灵泉滋养药圃，出产灵草，偶得仙草；谷中以灵石维持泉阵。',
    pays: { stone: 25 },
    gains: { herb: 200 },
    fortune: [{ loot: { immortalHerb: 2 } }, { loot: { immortalHerb: 4 }, deepBondOnly: true }],
  },
  {
    id: 'ironMountain',
    name: '黑铁山',
    glyph: '铁',
    desc: '以矿立宗，出产玄铁与玄钢，常收灵木以备炉火。',
    pays: { wood: 600 },
    gains: { ore: 40 },
    fortune: [{ loot: { steel: 2 } }, { loot: { steel: 4 }, deepBondOnly: true }],
  },
  {
    id: 'sumeruTemple',
    name: '须弥寺',
    glyph: '寺',
    desc: '寺中养护一片灵木，收取香火以稳固林中符阵。',
    pays: { faith: 150 },
    gains: { wood: 900 },
    fortune: [{ loot: { spiritTalisman: 1 } }, { loot: { spiritTalisman: 2 }, deepBondOnly: true }],
  },
  {
    id: 'silverGorge',
    realm: 5,
    name: '银溪谷',
    glyph: '银',
    desc: '谷中矿脉丰厚，以矿石换取砌炉的灵石与锻炉的玄铁，偶尔附送秘银。',
    pays: { ore: 60, stone: 30 },
    gains: { rock: 720 },
    warrantCost: 20,
    sample: { mithril: 1 },
    extra: { resource: 'mithril', chance: 0.3, min: 1, max: 3 },
    fortune: [{ loot: { mithril: 2 } }, { loot: { mithril: 3 }, deepBondOnly: true }],
  },
  {
    id: 'starCliff',
    realm: 4,
    name: '星崖观',
    glyph: '星',
    desc: '观星聚气，出产灵石与少量灵晶，常收灵机推演与香火定纹。',
    pays: { insight: 300, faith: 40 },
    gains: { stone: 160 },
    sample: { crystal: 10 },
    fortune: [{ loot: { crystal: 10 } }, { loot: { crystal: 15 }, deepBondOnly: true }],
  },
]

export const DIPLOMACY_SECT_MAP = Object.fromEntries(DIPLOMACY_SECTS.map((s) => [s.id, s]))
