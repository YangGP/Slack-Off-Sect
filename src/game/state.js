import { withResourceAction, replaceResourceValues, setResourceValue } from './resourceObservation'
import { SAVE_VERSION, assertSaveShape, validateState } from './saveSchema'
import { gameNow, resetRuntimeCounters } from './context'
import { RESOURCES } from '@/data/resources'
import { schoolActive, schoolCapacity } from '@/data/worldFacilities'
import { JOBS } from '@/data/jobs'
import { DEFAULT_QUICK_CRAFTS, DEFAULT_CRAFT_RESERVES } from '@/data/crafts'
import { defaultModules } from '@/data/modules'
import { migrateState } from './migrations'
import { initialModuleState, rehydrateModules, resetModules } from './moduleRegistry'
import { ZERO, money, moneyIsPositive, moneyMax } from './decimal'
import { D7_RULESET, createFaithProgression, normalizeFaithProgression } from '@/data/faith'
import { KARMA_PERK_MAP, createKarmaProgression, normalizeKarmaProgression } from '@/data/karmaShop'
import { hasRebuildPlan, perkLevel, rebuildUnlocked } from './systems/karmaShop'
import { decodeMoneyFields } from './moneyFields'
import { createAnalyticsState } from './analyticsState'
import { WAREHOUSE_CAPACITY_VERSION } from '@/data/buildings'
import { STORAGE_MERGE_VERSION } from '@/data/storage'
import { createSamsara, createWorlds, createChallenge, daoReward, rememberDisciple } from '@/data/samsara'

/**
 * 初始状态。所有可存档数据都在这里定义。
 * 说明：state.buildings 只保存“已建造过”的条目，未建造的按数量 0 处理。
 *
 * **开局真的什么都没有**：0 灵气、0 弟子、没有任何建筑。
 * 第一步只能点「吸取天地灵气」把灵气攒够，然后盖起第一座聚灵阵。
 *
 * 金额字段（资源、仓容、经济累计、制作进度与目标、口粮累计）一律初始化成 Decimal；
 * ZERO 是不可变值，允许在多个字段间共享引用。时间与计数域仍为 Number。
 */
export function createInitialState(now = Date.now()) {
  const resources = {}
  for (const r of RESOURCES) resources[r.id] = ZERO

  const jobs = {}
  for (const j of JOBS) jobs[j.id] = 0

  return {
    version: SAVE_VERSION,
    ruleset: D7_RULESET,
    createdAt: now,
    lastTickAt: now,
    lastSaveAt: now,

    resources,
    // 曾经拥有过的资源才会显示在左栏
    seen: { qi: true },
    // 各资源的历史最高水位：建筑「渐进露出」用它判定
    peak: {},

    disciples: { total: 0, jobs, members: [], nextId: 1, rootSeed: now >>> 0,
      talentSeed: (now ^ 0x6d2b79f5) >>> 0, recruitSeed: (now ^ 0x1b873593) >>> 0, talentVersion: 2, cultivationVersion: 1, peak: 0, autoClock: 0,
      heritage: { counts: Array(11).fill(0) }, growthMigration: 1 },
    samsara: createSamsara(),
    worlds: createWorlds(),
    challenge: createChallenge(),
    invitationTimer: 0,
    invitations: 3,
    rebuild: { buildings: {}, upgrades: [], crafts: {}, treasures: {}, active: false },
    rebuildSlot: null,
    rebuildOptions: { buildings: true, upgrades: true, crafts: true, treasures: true },
    // 弟子自动前来的计时（秒）
    arrivalTimer: 0,
    // 历法：已经过去的天数（小数，1 天 = CALENDAR.DAY_SECONDS 秒）
    totalDays: 0,
    /**
     * 法宝祭炼等级：{ 法宝id: 级数 }
     * 0 或缺失 = 只炼成、未祭炼；每级让该法宝的效果 ×(1 + 0.3×级数)
     */
    treasureLevels: {},
    /**
     * 自动制作的计时：{ 配方id: { wait, made } }
     *   wait  距离下一次加工还有多少秒
     *   made 这一轮自动做了几份（界面显示用）
     */
    craftTimers: {},
    craftOrders: {},
    batchCraftVersion: 1,
    qiLiquidVersion: 2,
    alchemyProgressionVersion: 1,
    legacyNineTurnPill: false,
    scriptureArchiveVersion: 1,
    beastRetirementVersion: 1,
    uncappedCraftVersion: 1,
    warehouseCapacityVersion: WAREHOUSE_CAPACITY_VERSION,
    legacyWarehouseCounts: { depot: 0, mysticVault: 0 },
    warehouseMergeVersion: STORAGE_MERGE_VERSION,
    legacyStorage: {},

    buildings: {},
    // 兼容旧档免费首屋的拆除记录；新建首屋同样支付木料。
    starterHutBuilt: false,
    starterHutStanding: false,
    upgrades: {},
    upgradeEnabled: {},
    achievements: {},
    craftProgress: {},
    autoCraft: {},
    craftTargets: {},

    // 可选模块的状态切片（如猎杀任务的 state.hunting）；随本世重置
    ...initialModuleState(),

    realm: 0,
    karma: ZERO,
    burnedKarma: ZERO,
    dao: ZERO,
    habitabilityPenalty: 0,
    starvationTimer: 0,
    leaveTimer: 0,
    buffs: [],
    /** 未决选择（{ id, at }）；妖兽威胁另存 deadline 与 herbLoss。 */
    pendingChoice: null,
    // 金丹周边事务：安宁期与同类威胁冷却，随本世重置。
    affairs: { beastPeaceUntil: 0, beastCooldownUntil: 0 },

    // GA4 平衡采集的持久元数据：世身份、本世时钟、首次到达表与上一世摘要。
    analytics: createAnalyticsState(),
    // D7 香火修持：本世仪轨等级、永久道心修持等级与累计道心。
    faithProgression: createFaithProgression(),
    karmaProgression: createKarmaProgression(),

    log: [],
    logSeq: 0,
    nextEventAt: now + 90000,

    stats: {
      totalQi: ZERO,
      totalInsight: ZERO,
      totalFaith: ZERO,
      lifeInsight: ZERO,
      /** 做过几次选择（选择类事件） */
      choicesMade: 0,
      crafted: {},
      craftCount: 0,
      buildingsBuilt: 0,
      recruits: 0,
      disasters: 0,
      playTime: 0,
      ascensions: 0,
      reincarnations: 0,
      breakthroughDeaths: 0,
      bestRealm: 0,
      offlineGains: ZERO,
      eventsSeen: 0,
      /** 手动「吸取天地灵气」的次数 */
      clicks: 0,
    },

    settings: {
      autosave: true,
      autoCraftOn: true,
      autoTalentJobs: true,
      // 招募模式：'auto' 弟子自动前来（默认）／'manual' 主动招募（需《招贤纳士》解锁）
      recruitMode: 'auto',
      omenBellEnabled: true,
      // 自动突破不得击穿「upkeep × N 秒」的灵气底线（保留旧设置标识）。
      trainingQiFloorSeconds: 30,
      // 宗门破境材料保留：开启时批量突破与自动突破不得动用宗门下一境破境材料（单人手动不受限）
      sectBreakthroughReserve: true,
      // 自动突破（需《因材施教》）：开启后有效离线也执行；旧档默认关闭。
      autoBreakthrough: false,
      // 目标境界上限：'sect' 不高于当前宗门境界（默认），或具体境界下标（止步该境）
      autoBreakthroughCap: 'sect',
      // 适用人选：'focus' 仅重点名单（默认）／'all' 全部弟子
      autoBreakthroughScope: 'focus',
      // E.3 培养方针：natural 自然修行／focus 重点培养（默认，沿用旧自动突破优先重点）／
      // universal 普遍培养／laggard 后进扶持／ascension 全员飞升。方针本身不打开任何自动开关。
      disciplePolicy: 'focus',
      // 重点弟子的方针覆盖：'inherit' 跟随全宗，其余同上。
      disciplePolicyFocus: 'inherit',
      // E.3 新增自动消费开关：全部默认关闭；开启还需本世/研究前置，配置方针不会打开。
      autoDisciplePill: false,
      autoDisciplePillItem: 'auto',
      autoDiscipleWash: false,
      autoDiscipleWashTarget: 'heaven',
      // 自动护道：仅配合已开启且本次可执行的自动突破，不预扣闲置护道。
      autoDiscipleGuard: false,
      // 玩家设置的其他材料/丹药保留量（资源 id → 金额；缺省视为 0）。
      discipleReserves: {},
      // 终极准备预留人数：按 FINAL_PREPARATION_COST × 人数动态计算，默认 0。
      finalPreparationReserveCount: 0,
      processingModes: {},
      offlineProgress: true,
      // 匿名平衡统计：关闭后立即停止发送，不补发。
      analyticsEnabled: false,
      craftReservePercent: 20,
      // 仅新档写入建议保留；旧档保持缺省，可在逐项保留中手动调整。
      craftReserves: Object.fromEntries(Object.entries(DEFAULT_CRAFT_RESERVES).map(([id, amount]) => [id, money(amount)])),
      autoCraftPriority: 'infuseStone',
      quickCrafts: [...DEFAULT_QUICK_CRAFTS],
      // 兼容旧存档字段；注册模块始终启用
      modules: defaultModules(),
    },

    ui: {
      tab: 'sect',
      jobBulk: 1,
      // 宗门页筛选：all / affordable / owned / toggle / <建筑分组 id>
      sectFilter: 'all',
      // 技艺页筛选：all / skill / treasure
      skillFilter: 'all',
      craftFilter: 'all',
      collapsedResourceGroups: {},
      huntResourceVisibility: {},
    },
  }
}

/**
 * 修正旧存档里缺失的字段，保证结构完整。
 *
 * 三段顺序固定：**先按字段解析/清洗金额**（v3 字符串或旧 number → Decimal），
 * 再执行涉及金额算术的历史迁移，最后做目标状态校验。v1/v2 的金额若已丢失精度不再补偿。
 */
export function normalizeState(state, { now = Date.now(), preferMembers = false } = {}) {
  assertSaveShape(state)
  const decoded = decodeMoneyFields(state)
  const fresh = createInitialState(now)
  const normalized = validateState(migrateState(decoded, fresh, { preferMembers }), fresh)
  // 成员占用等属于运行时字段：读档后按活动任务重新标记（仅启用的模块）。
  rehydrateModules(normalized)
  const hunting = new Set(Object.values(normalized.hunting?.missions || {})
    .filter(m => m.status === 'active').flatMap(m => m.snapshots.map(s => s.id)))
  // 模块恢复时可能已经标记了旧名单，按猎杀、主驻守、随修的优先级统一重建。
  for (const member of normalized.disciples.members) member.onMission = hunting.has(member.id)
  for (const entry of Object.values(normalized.worlds)) {
    const member = normalized.disciples.members.find(m => m.id === entry.memberId)
    if (member && entry.level > 0 && !hunting.has(member.id)) { member.onMission = true; member.roleId = null }
    else entry.memberId = null
  }
  for (const [id, entry] of Object.entries(normalized.worlds)) {
    const saved = entry.pupils
    entry.pupils = []
    if (!entry.memberId || !schoolActive(normalized, id)) continue
    for (const p of saved) {
      if (entry.pupils.length >= schoolCapacity(entry)) break
      const m = normalized.disciples.members.find(m => m.id === p?.id)
      if (!m || m.onMission || m.realm >= 10 || hunting.has(m.id)) continue
      m.onMission = true
      m.roleId = null
      entry.pupils.push({ id:m.id, returnJob:JOBS.some(j => j.id === p.returnJob) ? p.returnJob : null })
    }
  }
  for (const id of Object.keys(normalized.disciples.jobs)) normalized.disciples.jobs[id] = 0
  for (const member of normalized.disciples.members) if (member.roleId) normalized.disciples.jobs[member.roleId]++
  return normalized
}

/**
 * 重开前结算在宗弟子的仙缘，重置后加入永久余额。
 *
 * 默认从空资源重修；购买「随身遗物」后按等级携带固定灵气与灵机。
 */
/** 转世：与飞升清空的东西完全一样，只记在转世计数上 */
export function resetForReincarnation(state, karmaGain) {
  return resetForRebirth(state, karmaGain, 'reincarnation')
}

/** 飞升：清空一切（含修真 / 技艺·法宝），记在 ascensions 上 */
export function resetForAscension(state, karmaGain) {
  return resetForRebirth(state, karmaGain, 'ascension')
}

/**
 * 转世重修（飞升与转世共用的重置）：
 * 清空 资源 / 弟子 / 建筑 / 修真 / 技艺·法宝 / 境界 / 制作进度；
 * 保留 成就 / 统计 / 仙缘（karma）。
 * 区别只有两处：门槛（化神期 vs 渡劫期）与统计里记哪一个计数。
 */
export function resetForRebirth(state, karmaGain, kind = 'ascension', options = {}) {
  return withResourceAction(state, { type: 'resetForRebirth', id: null }, () => {
    const fresh = createInitialState(gameNow(state))
    const earnedDao = options.daoGain ?? (kind === 'ascension' ? daoReward(state) : ZERO)
    const exitName = { ascension: '普通飞升', reincarnation: '转世', death: '宗门身死', challengeReset: '挑战重置', challengeFailure: '集体渡劫失败' }[kind] || '重修'
    for (const member of state.disciples.members) rememberDisciple(state, member, member.collectiveAscended ? '飞升圆满' : '随世而去·' + exitName)
    const savedPlan = { buildings: Object.fromEntries(Object.entries(state.buildings).map(([id, entry]) => [id, entry.count])),
      upgrades: Object.keys(state.upgrades).filter(id => state.upgrades[id]), crafts: { ...state.autoCraft },
      treasures: perkLevel(state, 'rebuildArts') ? { ...state.treasureLevels } : {}, active: false }
    resetRuntimeCounters(state)

    // 道心与永久修持跨轮回保留；愿力、仪轨与一次性专属研究随本世清空。
    const keptFaith = normalizeFaithProgression(state.faithProgression)
    const keptDaoHeart = moneyMax(ZERO, state.resources?.daoHeart ?? ZERO)
    const keptPeakDaoHeart = moneyMax(keptDaoHeart, state.peak?.daoHeart ?? ZERO)
    replaceResourceValues(state, { ...fresh.resources, daoHeart: keptDaoHeart }, { source: 'resetForRebirth' })
    // 先恢复空资源的可见状态，再发放永久修持携带的遗物。
    state.seen = { qi: true, ...(moneyIsPositive(keptDaoHeart) ? { daoHeart: true } : {}) }
    state.peak = moneyIsPositive(keptPeakDaoHeart) ? { daoHeart: keptPeakDaoHeart } : {}
    state.faithProgression = { ...createFaithProgression(), cultivation: { ...keptFaith.cultivation }, totalDaoHeart: keptFaith.totalDaoHeart }
    state.karmaProgression = normalizeKarmaProgression(state.karmaProgression)
    for (const [id, level] of Object.entries(state.karmaProgression.levels)) {
      const kit = KARMA_PERK_MAP[id]?.effect?.startKit
      if (!kit || level <= 0) continue
      for (const res of Object.keys(kit)) {
        const amount = money(kit[res] ?? 0).times(level)
        if (!moneyIsPositive(amount)) continue
        const value = (state.resources[res] ?? ZERO).plus(amount)
        setResourceValue(state, res, value, { source: 'karmaShop:startKit' })
        state.seen[res] = true
        state.peak[res] = moneyMax(state.peak[res] ?? ZERO, value)
      }
    }
    state.disciples = { ...fresh.disciples, jobs: { ...fresh.disciples.jobs }, members: [] }
    state.worlds = createWorlds()
    state.challenge = createChallenge()
    state.invitationTimer = 0
    state.invitations = 3
    if (hasRebuildPlan(savedPlan)) state.rebuild = savedPlan
    state.rebuild.active = hasRebuildPlan(state.rebuild) && rebuildUnlocked(state) && perkLevel(state, 'rebuildAuto') > 0
    state.arrivalTimer = 0
    state.buildings = {}
    state.starterHutBuilt = false
    state.starterHutStanding = false
    state.upgrades = {}
    state.upgradeEnabled = {}
    state.treasureLevels = {}
    state.craftProgress = {}
    state.craftTimers = {}
    state.craftOrders = {}
    state.batchCraftVersion = 1
    state.warehouseCapacityVersion = WAREHOUSE_CAPACITY_VERSION
    state.legacyWarehouseCounts = { depot: 0, mysticVault: 0 }
    state.warehouseMergeVersion = STORAGE_MERGE_VERSION
    state.legacyStorage = {}
    state.alchemyProgressionVersion = 1
    state.legacyNineTurnPill = false
    state.scriptureArchiveVersion = 1
    state.autoCraft = {}
    state.craftTargets = {}
    state.realm = 0
    // 仙缘与道果是金额：加法走 Decimal，不能原生相加（会把数值拼成字符串）。
    state.karma = moneyMax(ZERO, state.karma ?? ZERO).plus(karmaGain ?? ZERO)
    // 飞升按在宗贡献结道果；挑战失败可结部分，普通转世与手动重置不给。
    state.dao = moneyMax(ZERO, state.dao ?? ZERO).plus(earnedDao)
    if (moneyIsPositive(earnedDao)) state.samsara.automation = true
    // 永久货币镜像立即同步：转世/飞升后 resources.karma/dao 必须与顶层字段同值，
    // 否则界面与下一次写档会出现两套金额（旧实现只在读档校验里补镜像）。
    setResourceValue(state, "karma", state.karma, { source: 'game/state.js:resetForRebirth' })
    setResourceValue(state, "dao", state.dao, { source: 'game/state.js:resetForRebirth' })
    state.habitabilityPenalty = 0
    state.starvationTimer = 0
    state.leaveTimer = 0
    state.buffs = []
    state.pendingChoice = null
    state.affairs = { ...fresh.affairs }
    resetModules(state, fresh)
    state.stats.lifeInsight = ZERO
    if (kind === 'reincarnation' || kind === 'challengeReset' || kind === 'challengeFailure') state.stats.reincarnations = (state.stats.reincarnations || 0) + 1
    else if (kind === 'death') state.stats.breakthroughDeaths = (state.stats.breakthroughDeaths || 0) + 1
    else state.stats.ascensions += 1
    state.nextEventAt = gameNow(state) + 90000
    state.lastTickAt = gameNow(state)
    state.ui.tab = 'karma'
    return state

  })
}
