<script setup>
import { ui, actions, state } from '@/game/store'
import { fmt, fmtAmount, fmtTime } from '@/game/format'
</script>

<template>
  <div v-if="ui.offlineReport" class="mask" @click.self="actions.dismissOffline()">
    <div class="dialog">
      <div class="dialog-head">闭关归来</div>
      <div class="dialog-body">
        <div class="small dim">
          你离开了 <b class="good">{{ fmtTime(ui.offlineReport.awaySeconds) }}</b
          >，弟子们替你打理了宗门<template v-if="ui.offlineReport.capped">
            （离线收益最多结算 {{ fmtTime(ui.offlineReport.simulatedSeconds) }}，修习《龟息功》可延长）</template
          >。
        </div>

        <div v-if="ui.offlineReport.estimated" class="small dim" style="padding-top: 4px">
          长离线的收益为估算，可能与在线挂机不同。
        </div>

        <div v-if="ui.offlineReport.disciples > 0" class="small good" style="padding-top: 4px">
          另有 {{ ui.offlineReport.disciples }} 名弟子慕名而来。
        </div>

        <div v-if="ui.offlineReport.readyToBreak > 0" class="small" style="padding-top: 4px">
          {{ ui.offlineReport.readyToBreak }} 名弟子修满，可突破；自动突破遵循培养方针与材料保留。
        </div>
        <div v-if="ui.offlineReport.automation" class="small" style="padding-top: 4px">
          离线自动培养：
          <template v-if="ui.offlineReport.automation.washed">洗髓 {{ ui.offlineReport.automation.washed }} 人次 · </template>
          <template v-if="ui.offlineReport.automation.fed">服丹 {{ ui.offlineReport.automation.fed }} 份 · </template>
          突破成功 {{ ui.offlineReport.automation.success }} 次，失败 {{ ui.offlineReport.automation.failed }} 次
          <template v-if="ui.offlineReport.automation.skipped">，{{ ui.offlineReport.automation.skipped }} 人次受预算、材料或目标限制跳过</template>。
        </div>

        <table class="grid" v-if="ui.offlineReport.gains.length" style="margin-top: 6px">
          <tbody>
            <tr v-for="g in ui.offlineReport.gains" :key="g.id">
              <td class="dim nowrap">{{ g.name }}</td>
              <td class="num good">+{{ fmtAmount(g.amount) }}</td>
            </tr>
          </tbody>
        </table>
        <div v-else class="empty">
          这段闭关没有净增的库存：可能库房已满、供料不足，或收获刚好被口粮与维护吃掉。
        </div>
      </div>
      <div class="dialog-foot">
        <button class="btn primary" @click="actions.dismissOffline()">继续摸鱼</button>
      </div>
    </div>
  </div>
</template>
