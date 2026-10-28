<script setup>
/**
 * 技艺页：数值修饰层（工艺优化，一级应用）。
 * 自己练出来的手艺 —— 通用产量、仓储、灵机、防灾等普适增益，门禁看建筑；
 * 法宝已拆至藏宝阁（TreasurePanel），本页只展示技艺。
 */
import UpgradeTable from './UpgradeTable.vue'
import { TECHNIQUES } from '@/data/techniques'

// 香火专属条目只在香火页出现，避免两处重复购买。
const list = TECHNIQUES.filter((t) => t.page !== 'faith')
</script>

<template>
  <UpgradeTable
    :list="list"
    kind="technique"
    title="技艺"
    hint="掌握工艺，强化专业产出"
  />
</template>
