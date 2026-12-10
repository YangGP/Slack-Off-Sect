/** 工位仅决定哪些自动配方共用批量档位。 */
export const PROCESSING_STATIONS = [
  { id: 'woodwork', name: '木作工位' },
  { id: 'forge', name: '炼器工位' },
  { id: 'inscription', name: '刻纹工位' },
  { id: 'alchemy', name: '丹道工位' },
  { id: 'condensation', name: '凝聚工位' },
  { id: 'nursery', name: '育草工位' },
]

export const PROCESSING_STATION_MAP = Object.fromEntries(PROCESSING_STATIONS.map(s => [s.id, s]))
export const PROCESSING_MODES = {
  normal: { batch: 1, cooling: 0 },
  overload: { batch: 2, cooling: 1, fuel: 'qi', rate: 10, unlock: 'craftTempo' },
  energy: { batch: 5, cooling: 3, fuel: 'qiEnergy', rate: 0.1, unlock: 'energyApplication' },
  energyHigh: { batch: 10, cooling: 7, fuel: 'qiEnergy', rate: 0.1, unlock: 'energyCore' },
}
export const PROCESSING_MODE_ORDER = ['energyHigh', 'energy', 'overload', 'normal']

export function processingModeUnlocked(state, mode) {
  if (!Object.hasOwn(PROCESSING_MODES, mode)) return false
  const { unlock } = PROCESSING_MODES[mode]
  return (!unlock || !!state.upgrades?.[unlock]) && (mode !== 'energyHigh' || !!state.upgrades?.energyApplication)
}
export const RECIPE_STATIONS = {
  recordDaoNote: 'inscription', compileDaoTreatise: 'inscription', drawArrayDiagram: 'inscription',
  sawPlank: 'woodwork', cutStone: 'woodwork', makePaper: 'woodwork', mixSpiritMortar: 'woodwork', reinforceSpiritMortar: 'woodwork',
  forgeArtifact: 'forge', refineSteel: 'forge', forgeSpiritArtifact: 'forge',
  forgeSpiritTreasure: 'forge', refineMithril: 'forge', smeltArcaneGold: 'forge',
  fuseCrystalSilver: 'forge',
  drawTalisman: 'inscription', assembleArrayBase: 'inscription', drawSpiritTalisman: 'inscription', drawRuneStone: 'inscription',
  refinePill: 'alchemy', condensePill: 'alchemy', refineNineTurnPill: 'alchemy',
  condenseLiquid: 'condensation', condenseCrystal: 'condensation',
  growImmortalHerb: 'nursery',
}
