<script setup>
/**
 * 藏宝阁：法宝独立页（2026-10-28 自技艺页拆出）。
 * 法宝是「研究 → 技艺 → 法宝」三层的二级应用：专攻 1~2 个资源或场景，
 * 炼成只花材料、祭炼才花灵机；场景联动与扩域效果挂祭炼解锁。
 */
import { TREASURES } from '@/data/treasures'
import UpgradeTable from './UpgradeTable.vue'

// 香火专属条目（聚愿鼎）只在香火页出现，避免两处重复购买。
const list = TREASURES.filter((t) => t.page !== 'faith')
</script>

<template>
  <UpgradeTable
    :list="list"
    kind="treasure"
    title="藏宝阁"
    hint="专攻器具：针对单一资源或场景的极大加成，材料炼形、灵机炼意"
    note="法宝由技艺解锁；炼成后可反复祭炼，祭炼达标解锁场景与扩域效果"
  />
</template>
