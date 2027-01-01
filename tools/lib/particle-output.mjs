import { Dec } from '../../src/game/decimal.js'

const particles = new Set(['qiParticle', 'yangParticle', 'yinParticle'])

// 在线与离线均在结算后提供毛产出。下游同步消耗算投产，满仓截掉的部分不算。
export function observeParticleOutput(observer, onOutput) {
  return {
    begin: detail => observer?.begin(detail),
    end: (action, result) => observer?.end(action, result),
    mutation(event) {
      observer?.mutation(event)
      const { id, detail } = event
      if (!particles.has(id) || !detail.modelGross || detail.modelGross === '0') return
      if (new Dec(detail.modelGross).gt(detail.netClipped ?? 0)) onOutput(id)
    },
  }
}
