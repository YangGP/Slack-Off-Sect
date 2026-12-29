/** 保持拆分前的执行顺序；新增用例在对应功能文件编写，再在这里登记。 */
import * as startup from './startup.mjs'
import * as catalog from './catalog.mjs'
import * as buildings from './buildings.mjs'
import * as economy from './economy.mjs'
import * as disciples from './disciples.mjs'
import * as simulation from './simulation.mjs'
import * as storage from './storage.mjs'
import * as automation from './automation.mjs'
import * as progression from './progression.mjs'
import * as research from './research.mjs'
import * as crafting from './crafting.mjs'
import * as events from './events.mjs'
import * as saves from './saves.mjs'
import * as hunting from './hunting.mjs'
import * as diplomacy from './diplomacy.mjs'
import * as power from './power.mjs'
import * as materials from './materials.mjs'
import * as money from './money.mjs'
import * as extensions from './extensions.mjs'
import * as karmashop from './karmashop.mjs'
import * as samsara from './samsara.mjs'

export const smokeChecks = [
  automation.idleCraftAdvice,
  automation.idleProtectionDetails,
  economy.knowledgeIncomeFeedback,
  buildings.knowledgeBuildingDiscount,
  catalog.dataIntegrity,
  samsara.samsaraLifecycle,
  samsara.worldTraining,
  startup.initialState,
  storage.uncappedCrafting,
  storage.warehouseConsolidation,
  buildings.buildingActions,
  buildings.buildingMaintenanceCompatibility,
  buildings.housingKarma,
  buildings.spiritQuarryInfusion,
  economy.incomeBreakdown,
  disciples.discipleArrivals,
  storage.purchaseReachability,
  automation.automaticCrafting,
  automation.processingFuelReserveRegression,
  research.researchVisibility,
  research.researchCostProgression,
  crafting.manualCrafting,
  progression.researchAndAscension,
  progression.focusedRealmBills,
  events.randomEvents,
  saves.saveSerialization,
  simulation.botDiplomacy,
  simulation.botEarlyStorage,
  simulation.populationPacing,
  simulation.playerBot,
  simulation.longRunningStability,
  progression.reincarnation,
  karmashop.karmaShop,
  progression.karmaSoftCap,
  research.researchUnlocks,
  catalog.resourceSourcesAndSinks,
  hunting.huntingLoop,
  hunting.treasureHuntRegression,
  hunting.legacyMissionRegression,
  hunting.pinnedTeamRegression,
  extensions.discipleCultivationRegression,
  extensions.discipleBudgetRegression,
  extensions.discipleFocusRegression,
  extensions.discipleReviewRegression,
  diplomacy.diplomacyTrade,
  diplomacy.diplomacyRelationsRegression,
  power.particleChain,
  power.midgameReinvestment,
  power.immortalInvestmentFlow,
  progression.pacingSettlementAndBudget,
  events.eventCategories,
  storage.storageAndRefinement,
  materials.goldenCoreProduction,
  money.moneyDomain,
  progression.breakthroughRisk,
  progression.faithProgression,
  extensions.industryScenarios,
  extensions.discipleScenarios,
  extensions.offlineScenarios,
]

// 日常只检查核心动作；长模拟、全表遍历和专项边界由 --full 或 --group 显式选择。
export const quickSmokeChecks = [
  startup.initialState,
  buildings.buildingActions,
  buildings.housingKarma,
  economy.incomeBreakdown,
  automation.automaticCrafting,
  crafting.manualCrafting,
  progression.researchAndAscension,
  saves.saveSerialization,
  money.moneyDomain,
]

// 使用导出名，避免打包时同名函数被改名后 --group 失效。独立检查漏登时直接报错。
export function smokeGroups() {
  const groups = new Map()
  const suites = [startup, catalog, buildings, economy, disciples, simulation, storage, automation,
    progression, research, crafting, events, saves, hunting, diplomacy, power, materials, money,
    extensions, karmashop, samsara]
  // 这三项由 huntingLoop 调用，也可以单独选择。
  const nested = [hunting.huntSupplyRegression, hunting.instantHuntRegression, hunting.automaticHuntRegression]
  for (const suite of suites) {
    for (const [name, check] of Object.entries(suite)) {
      if (typeof check !== 'function') continue
      if (groups.has(name) || name === 'architecture') throw Error('重复检查组：' + name)
      if (!smokeChecks.includes(check) && !nested.includes(check)) throw Error('完整检查漏登：' + name)
      groups.set(name, check)
    }
  }
  const registered = new Set(groups.values())
  if (new Set(smokeChecks).size !== smokeChecks.length || smokeChecks.some(check => !registered.has(check)) ||
    new Set(quickSmokeChecks).size !== quickSmokeChecks.length || quickSmokeChecks.some(check => !smokeChecks.includes(check))) {
    throw Error('检查清单存在重复或未登记的函数')
  }
  return groups
}
