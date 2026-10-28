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
  /** 机缘掉落按产能定价时，单次最多给仓储的份额（同事件奖励口径）。 */
  FORTUNE_STORAGE_SHARE: 0.2,
  /** 机缘产出按产能秒数定价的秒数。 */
  FORTUNE_RATE_SECONDS: 120,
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
    desc: '谷中医药汤泉常年不冷，缺的是灵草入药。愿以灵石换灵草。',
    pays: { herb: 300 },
    gains: { stone: 25 },
    fortune: [
      { lootRate: { insight: 120 }, floor: { insight: 40 } },
      { loot: { immortalHerb: 2 } },
      { loot: { immortalHerb: 4 }, deepBondOnly: true },
    ],
  },
  {
    id: 'ironMountain',
    name: '黑铁山',
    glyph: '铁',
    desc: '以矿立宗，炉火昼夜不熄，柴薪却年年见底。愿以灵石玄铁换灵木。',
    pays: { wood: 600 },
    gains: { stone: 30, ore: 20 },
    fortune: [
      { lootRate: { insight: 120 }, floor: { insight: 40 } },
      { loot: { steel: 2 } },
      { loot: { steel: 4 }, deepBondOnly: true },
    ],
  },
  {
    id: 'sumeruTemple',
    name: '须弥寺',
    glyph: '寺',
    desc: '古刹香火鼎盛，收拢念力却少门路。愿以灵石换香火。',
    pays: { faith: 150 },
    gains: { stone: 20 },
    fortune: [
      { lootRate: { insight: 120 }, floor: { insight: 40 } },
      { loot: { spiritTalisman: 1 } },
      { loot: { spiritTalisman: 2 }, deepBondOnly: true },
    ],
  },
  {
    // 秘银的炼虚前唯一稳定来源：定价偏高，只换不回，防止用基础资源套利。
    id: 'silverGorge',
    realm: 5,
    name: '银溪谷',
    glyph: '银',
    desc: '谷中银脉丰而炉火弱，缺的是砌炉的灵石与锻炉的玄铁。元婴起可换取少量秘银，催引宗门凝晶。',
    pays: { ore: 500, stone: 300 },
    gains: { mithril: 3 },
    fortune: [
      { lootRate: { insight: 120 }, floor: { insight: 40 } },
      { loot: { mithril: 1 } },
      { loot: { mithril: 2 }, deepBondOnly: true },
    ],
  },
  {
    // 灵晶的少量补充渠道：定价刻意偏高且受信符限流，不能替代凝晶产线。
    id: 'starCliff',
    realm: 4,
    name: '星崖观',
    glyph: '星',
    desc: '观星炼晶，晶核成色极稳，却少灵机推演与香火定纹。愿以灵晶换道札与香火。',
    pays: { insight: 900, faith: 120 },
    gains: { crystal: 10 },
    fortune: [
      { lootRate: { insight: 120 }, floor: { insight: 40 } },
      { loot: { crystal: 5 } },
      { loot: { crystal: 10 }, deepBondOnly: true },
    ],
  },
]

export const DIPLOMACY_SECT_MAP = Object.fromEntries(DIPLOMACY_SECTS.map((s) => [s.id, s]))
