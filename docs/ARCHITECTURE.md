# 摸鱼宗门 · 项目架构与代码功能模块分析

> 记录时间：2026-11-12　｜　对应代码版本：v0.425　｜　分析范围：`src/` 全量源码（不含 `tools/`、`.smoke-*`、`cat-zh-master/` 等外部产物）

## 1. 项目概览与技术栈

| 项目 | 情况 |
| :--- | :--- |
| 框架 | Vue 3（`vue ^3.5.43`，`<script setup>` 组合式 API） |
| 构建 | Vite 8（`vite ^8.3.3` + `@vitejs/plugin-vue`） |
| 语言 | JavaScript（无 TypeScript） |
| 状态管理 | 未使用 Pinia/Vuex：单例 `reactive` 状态 + `computed` 派生视图，位于 `src/game/store.js` |
| UI 框架 | 无第三方 UI 库，手写 CSS（`src/styles/main.css`），组件自带 scoped 样式 |
| 数值层 | `decimal.js` 自定义 40 位精度实例，统一封装在 `src/game/decimal.js` |
| 工程检查 | 自研 Node 脚本（`tools/*.mjs`）：smoke、DOM、审计、平衡模拟，无 Vitest/Jest |
| 当前版本 | v0.425（`package.json`、`src/data/changelog.js`） |
| 发布 | GitHub Pages，`main` 为正式版，`dev1` 为 `/dev/` 预览版（存档键前缀隔离） |

### 目录结构树（`src/`）

```text
src/
├─ main.js                  # 启动入口：初始化游戏 → 挂载 App → 启动主循环
├─ App.vue                  # 页面骨架：顶栏、三栏布局、面板路由、事件弹窗调度
├─ styles/main.css          # 全局样式
├─ data/                    # 静态配置表 + 数据纯函数（无 Vue/DOM 依赖）
│  ├─ config.js             # 全局数值常量（Tick、离线、口粮、宜居度等）
│  ├─ resources.js / buildings.js / upgrades.js / techniques.js / crafts.js
│  ├─ realms.js / events.js / disciples.js / talents.js / jobs.js / achievements.js
│  ├─ calendar.js / industry.js / productionStages.js / worldFacilities.js
│  ├─ faith.js / karmaShop.js / samsara.js   # 香火、仙缘、轮回/道果
│  ├─ modules.js / storage.js               # 模块清单元数据、旧档仓容合并
│  └─ flavor.js / narrative.js / craftPresentation.js / changelog.js
├─ game/                    # 游戏引擎与状态层
│  ├─ store.js              # Vue 适配层：state/derived/ui/actions/view（约 1150 行）
│  ├─ runtime.js            # 主循环定时器、自动存档、离线入口
│  ├─ engine.js             # 系统层公共出口（只 re-export，避免循环依赖）
│  ├─ state.js              # 初始状态、状态归一化、转世/飞升重置
│  ├─ save.js / saveSchema.js / migrations.js / moneyFields.js
│  ├─ context.js / decimal.js / numbers.js / format.js / pricing.js
│  ├─ clone.js / resourceObservation.js / analyticsState.js / deployment.js
│  ├─ effectsText.js / unlockText.js / eventPreview.js / staticMoneyCache.js
│  └─ systems/              # 纯规则系统（无 Vue 依赖）
│     ├─ simulation.js      # Tick 时间轴、逐秒结算、离线结算入口
│     ├─ economy.js         # 派生数据重算（recompute）
│     ├─ core.js            # 解锁判定、成本、支付、仓容、历法等基础规则
│     ├─ buildings.js / disciples.js / crafting.js / craftingRules.js
│     ├─ progression.js / events.js / faith.js / karmaShop.js / samsara.js
│     ├─ worldRules.js / offlinePlan.js / queries.js / knowledge.js / craftAdvice.js
├─ modules/                 # 可选玩法模块（猎杀、外交）
│  ├─ uiRegistry.js         # 模块界面贡献汇总
│  ├─ hunting/              # index.js（描述符）、system.js、data.js、ui.js、HuntPanel.vue
│  └─ diplomacy/            # index.js、system.js、data.js、ui.js、DiplomacyPanel.vue
├─ components/              # 约 37 个页面面板与通用组件
└─ analytics/               # GA4 平衡采集：collector.js（编排）、ga.js（适配器）
```

---

## 2. 核心引擎机制解析

### 2.1 驱动入口

1. `index.html` 加载 `src/main.js`。
2. `src/main.js` 依次执行：
   - `initializeGame()`（`src/game/store.js` L120-L161）：读取采集偏好 → 检测旧代存档 → `runtime.load()` 读档并归一化 → 初始化采集 → **离线收益结算** → 重置运行时钟。
   - `createApp(App).mount('#app')`。
   - `startLoop()`（`src/game/store.js` L304-L327）：等待离线 Promise 落定后，若采集授权仍是 `unknown` 则暂停启动，否则 `runtime.start()`。
3. `runtime.start()`（`src/game/runtime.js` L171-L176）注册 `setInterval(step, CONFIG.TICK_MS)`，**每 100ms 一次**（`CONFIG.TICK_MS`，见 `src/data/config.js` L12）。

### 2.2 Tick 结算链路

```text
setInterval(100ms)
  └─ runtime.step()                         // runtime.js L131-L161
       ├─ 计算现实时间差 dt
       ├─ dt ≤ 3s  → game.advance(dt)       // runtime.js L89-L102
       │    └─ engine.tick → systems/simulation.js tick
       │         └─ advanceTicks → createTickRunner → tickStep
       └─ dt > 3s  → deferAdvance（离线加载 UI）
            └─ game.advanceAsync → simulateOfflineAsync
                 ├─ ≤60s：逐秒精确推进（与在线一致）
                 └─ >60s：有界近似，最多 64 段（offlinePlan.js）
```

关键细节：

- **Tick 时间轴**（`src/game/systems/simulation.js` L53-L125）：`createTickRunner` 按 `TICK_SLICE_MS=1000ms` 切片，稳定生产场景允许 `MAX_SLICE_SECONDS=10s` 大步长；遇到**节气边界、Buff 到期、待决事件截止、模块期限**会切步，避免整步套用已过期加成。
- **单步结算 `tickStep`**（`src/game/systems/simulation.js` L127-L300）顺序：
  `recompute(经济重算)` → 弟子成长 → 妖兽威胁 → 资源产出/消耗 → 模块推进 → 灵能逸散 → 宜居度 → 弟子流失 → Buff 到期 → 自动制作 → 历法推进 → 弟子自动前来 → 成就 → 随机事件。
- **状态更新**：所有可存档数据写入 `reactive(state)`；`derived` 是每帧重算的经济派生快照（速率、仓容、倍率、供给等），不落盘。
- **经济重算**（`src/game/systems/economy.js` L948）：聚合建筑、研究、技艺/法宝、岗位、香火、仙缘、小界设施等 `effects`，求解维护费/加工燃料的**供给迭代**，生成 `derived.rates / max / expense / globalMult / habitability / worldPlan` 等。
- **视图响应**：组件直接消费 `state`、`derived`、`ui` 与 `view`（`src/game/store.js` L1079-L1141 的 computed 集合），Vue 响应式自动刷新。

### 2.3 存档与离线机制

**存档/读档**

- 存档键：`slack-off-sect.save.d7.v1`（旧代键 `slack-off-sect.save.v1` 只读保留），见 `src/game/save.js` L13-L14。
- `serialize`（`src/game/save.js` L23-L31）：按 `SAVE_FIELDS` 白名单深拷贝；`src/game/saveSchema.js` L20-L31 定义 `SAVE_VERSION=3` 与核心字段。
- 金额字段由 `src/game/moneyFields.js` 按显式路径在 Decimal ↔ 十进制字符串之间转换；时间/计数仍是 JSON Number。
- `restoreSave`（`src/game/save.js` L122-L146）→ `normalizeState`（`src/game/state.js` L196-L211）→ `src/game/migrations.js` 旧档迁移 → `validateState` 结构校验。
- **导出/导入**：`exportSave` 输出 base64（`btoa(encodeURIComponent(json))`），`parseImport` 同时接受 base64 与原始 JSON；异规则代际（`ruleset !== D7`）直接拒绝。入口在 `src/components/SettingsPanel.vue`。
- **自动存档**：`runtime.step` 累计 `CONFIG.AUTOSAVE_MS=20s` 后写入；`visibilitychange` 隐藏页、`beforeunload` 时调用 `saveNow()`。

**离线收益**

- `src/game/store.js` `applyOfflineProgress` L180-L234：`elapsed = now - lastSaveAt`，不足 30 秒不结算；上限取 `derived.offlineHours`（默认 `CONFIG.OFFLINE_CAP_HOURS=12h`，可被研究提升）。
- 结算通过 `game.simulateOfflineAsync` 分批执行，每批约 8ms 让出主线程，并回调 `onProgress` 更新进度条；完成后写离线报告 `ui.offlineReport`、记纪事、**立即落盘**，避免重复领取。
- 长离线算法见 `src/game/systems/simulation.js` `simulateOffline` L319-L394 与 `src/game/systems/offlinePlan.js`：≤60s 逐秒精确；>60s 等分最多 64 段 + 初始 Buff 到期边界，按段首状态一次结算，季节用加权平均，灵能用闭式解。
- UI 进度与报告：`App.vue` 中的离线遮罩、`src/components/OfflineModal.vue`。

---

## 3. 游戏模块与文件映射表

| 游戏模块 | 涉及的具体文件路径 | 文件职责说明（核心已加粗） | 模块间依赖/数据流向 |
| :--- | :--- | :--- | :--- |
| **资源与产出循环** | `src/data/resources.js`<br>`src/game/systems/economy.js`<br>`src/game/systems/simulation.js`<br>`src/components/ResourcePanel.vue`<br>`src/components/SourceBreakdown.vue` | **resources.js**：53 种资源目录、分组与可见性<br>**economy.js**：`recompute` 聚合全部效果并生成 `derived.rates/max/expense`<br>**simulation.js**：每 tick 按速率结算库存、仓容截断、累计统计<br>ResourcePanel/SourceBreakdown：资源栏与收支来源明细 | 所有玩法模块都通过 `resources` 读写库存；产出速率受建筑/研究/弟子/季节/Buff 影响；UI 只读 `state.resources` + `derived` |
| **建筑建设与宗门经营** | `src/data/buildings.js`<br>`src/game/systems/buildings.js`<br>`src/game/systems/core.js`<br>`src/data/productionStages.js`<br>`src/components/SectPanel.vue`<br>`src/components/BuildingButton.vue` | **buildings.js**：建筑造价、效果、分组、前置<br>**systems/buildings.js**：买/拆/启停/注灵/供能/阶段切换<br>core.js：`buildingCost`、`maxAffordable`、解锁判定<br>productionStages.js：5 座高阶设施的灵能化变体 | 建筑 `effects.prod/ratio/storage/upkeep` 被 `economy.recompute` 消费；仓容影响所有资源；UI 操作经 `store.actions` 调系统层后重算 |
| **研究与修真主线** | `src/data/upgrades.js`<br>`src/game/systems/progression.js`<br>`src/components/CultivationPanel.vue`<br>`src/components/UpgradeTable.vue` | **upgrades.js**：`CULTIVATION` 修真解锁树，聚合 `ALL_UPGRADES`<br>**progression.js**：`research()` 校验前置/扣料/写入 `state.upgrades`<br>UpgradeTable：三层表格展示可参悟/已参悟与成本 | 研究效果进入 `derived`（倍率、解锁、自动功能）；研究前置同时决定建筑/配方/岗位是否解锁 |
| **技艺与法宝祭炼** | `src/data/techniques.js`<br>`src/game/systems/progression.js`<br>`src/game/systems/core.js`<br>`src/components/SkillPanel.vue`<br>`src/components/UpgradeTable.vue` | **techniques.js**：通用技艺 + `kind:'treasure'` 法宝<br>**progression.js**：`refineTreasure()` 祭炼升级<br>core.js：`treasureLevel/treasureMult/refineCost` | 法宝祭炼等级存于 `state.treasureLevels`；效果 ×(1+0.3×等级) 计入经济重算；与修仙研究共用 UpgradeTable |
| **弟子招募与岗位分配** | `src/data/disciples.js`<br>`src/data/jobs.js`<br>`src/game/systems/disciples.js`<br>`src/components/JobPanel.vue`<br>`src/components/DisciplePanel.vue` | **disciples.js**：灵根、招募档位、成长/突破公式、名册归一化<br>**systems/disciples.js**：岗位设置、批量分配、招募、逐出、自动专长分工<br>jobs.js：6 个核心岗位 + 猎杀岗位；JobPanel为独立岗位页，DisciplePanel负责名册、培养与招募 | 岗位产出进入 `derived.rates`；人口上限影响 `maxDisciples`；弟子同时消耗灵气口粮；猎杀模块占用弟子 `onMission` |
| **弟子培养、突破与天赋** | `src/data/disciples.js`<br>`src/data/talents.js`<br>`src/game/systems/disciples.js`<br>`src/components/DisciplePanel.vue` | **systems/disciples.js**：`advanceDiscipleGrowth`、`breakthroughDisciples`、重点名单/护道/自动突破；**systems/samsara.js**：服丹预览与实付<br>talents.js：先天天赋抽取与效果<br>DISCIPLE_GROWTH：自然修炼、成功率；CULTIVATION_ITEMS：固定药效；DiscipleDetail/DiscipleCultivation：个人详情与共享服丹界面 | 弟子突破消耗宗门破境材料；自动突破受设置预算与境界上限约束；培养进度在 tick 中推进 |
| **宜居度与人口流失** | `src/data/config.js`<br>`src/game/systems/core.js`<br>`src/game/systems/simulation.js`<br>`src/components/HabitabilityTip.vue` | **core.js `habitabilityEffects`**：环境/岗位拥挤/流失概率三条边界<br>**simulation.js**：断供下滑、恢复、25s/60s 流失判定<br>config.js：全部宜居度常量 | 宜居度由住房建筑提供，被境界/建筑效果修正；产出减半与离开风险反馈到 `derived.discipleMult/leaveChance` |
| **配方制作与自动挂机** | `src/data/crafts.js`<br>`src/game/systems/crafting.js`<br>`src/game/systems/craftingRules.js`<br>`src/game/systems/craftAdvice.js`<br>`src/components/CraftPanel.vue`<br>`src/components/CraftSpeedSelect.vue` | **crafts.js**：31 个配方、耗时、节料计价<br>**crafting.js**：手动/批量制作、自动制作计时、凝灵、工业批量<br>**craftingRules.js**：可制作份数、产出、工位分配、瓶颈判定<br>craftAdvice.js：挂机保留量/目标的建议与应用 | 制作消耗资源并受仓容限制；自动制作在 tick 中推进；CraftPanel 同时承担左栏快捷制作与完整炼制页 |
| **产业工位与灵能化设施** | `src/data/industry.js`<br>`src/data/productionStages.js`<br>`src/game/systems/craftingRules.js`<br>`src/game/systems/crafting.js`<br>`src/components/CraftPanel.vue` | **industry.js**：6 工位、配方→工位映射、三种加工模式、功率成本、加权容量分配<br>productionStages.js：高阶设施改造<br>crafting.js：`runIndustrialCraftBatch` 有界批量 | 金丹后 `derived.industrial=true`；工位容量受建筑/研究/冷却限制；灵能产出与逸散进入 `qiEnergy` 资源链 |
| **境界与突破** | `src/data/realms.js`<br>`src/game/systems/progression.js`<br>`src/game/systems/faith.js`<br>`src/components/RealmPanel.vue`<br>`src/App.vue` | **realms.js**：11 境界、破境费用、护道材料、渡劫规则<br>**progression.js**：`breakthroughPreview/breakthrough` 预览与结算（成功率/身死/退境/保境）<br>faith.js：愿力护道减免 | 宗门境界决定全局产出倍率、弟子上限、突破门槛；突破失败可能触发身死重开；顶栏实时展示下一境材料与风险 |
| **转世 / 飞升 / 轮回重置** | `src/data/realms.js`<br>`src/game/systems/progression.js`<br>`src/game/state.js`<br>`src/game/systems/samsara.js`<br>`src/components/RealmPanel.vue`<br>`src/components/MemorialPanel.vue` | **state.js `resetForRebirth`**：清空本世资源/弟子/建筑/研究，保留成就/统计/仙缘/道果<br>**progression.js**：`settleKarma` 仙缘公式、飞升/转世门槛<br>samsara.js：道果奖励与集体飞升 | 转世（化神期）与飞升（渡劫期）共用重置；仙缘/道果写入永久货币；重置后重建宗门（可选保留重建清单） |
| **香火 / 愿力 / 道心** | `src/data/faith.js`<br>`src/game/systems/faith.js`<br>`src/components/FaithPanel.vue` | **faith.js**：仪轨、道心修持、香火研究表、D7 代际标识<br>**systems/faith.js**：凝愿、证心、仪轨/修持购买、愿力护道 | 香火→愿力→道心三级转换；道心永久保留并参与产出/仓储/渡劫加成；香火研究走 `UPGRADE_MAP` 的 faith 页 |
| **仙缘商店（永久修持）** | `src/data/karmaShop.js`<br>`src/game/systems/karmaShop.js`<br>`src/game/systems/core.js`<br>`src/components/KarmaPanel.vue` | **karmaShop.js**：14 项永久特权、价格增长、跨世归一化<br>**systems/karmaShop.js**：报价与购买、起手遗物、`rebirthCount` 门槛 | 花掉的仙缘不再计入产出乘区；特权效果进入经济/弟子/突破系统；跨轮回保留 |
| **道果 / 小界 / 集体飞升** | `src/data/samsara.js`<br>`src/data/worldFacilities.js`<br>`src/game/systems/samsara.js`<br>`src/game/systems/worldRules.js`<br>`src/components/WorldPanel.vue`<br>`src/components/ChallengePanel.vue` | **samsara.js**：道果商店、3 个小世界、终极准备与全员挑战<br>**worldRules.js**：小界驻守产出预算、设施分流、段内结算<br>worldFacilities.js：6 座小界设施 + 6 项技艺 | 小界消耗灵能/天砖产出仙材；驻守弟子占用人口；集体飞升挑战成功/失败触发全世重置 |
| **历法与季节** | `src/data/calendar.js`<br>`src/game/systems/simulation.js`<br>`src/game/systems/offlinePlan.js`<br>`src/components/CalendarPanel.vue` | **calendar.js**：24 节气、四季产出 ratio、`termCrossings`<br>simulation.js：`totalDays` 推进、节气切步、凝灵诀触发<br>offlinePlan.js：跨季节加权平均 | 季节倍率进入经济重算；节气边界切 Tick；离线近似不逐节气穷举 |
| **随机事件与妖兽威胁** | `src/data/events.js`<br>`src/game/systems/events.js`<br>`src/game/eventPreview.js`<br>`src/components/EventModal.vue`<br>`src/components/BuffBar.vue` | **events.js**：34 个奇遇/天象/选择事件静态表<br>**systems/events.js**：按权重抽取、效果结算、选择类待决、妖兽威胁期限<br>eventPreview.js：选项收益/费用预览 | 事件奖励受仓容与仓储份额限制；选择类写入 `state.pendingChoice`；Buff 写入 `state.buffs` 并参与经济；在线 tick 到期触发，离线不新增随机事件 |
| **成就与宗门纪事** | `src/data/achievements.js`<br>`src/game/systems/simulation.js`<br>`src/game/systems/core.js`<br>`src/components/AchievementPanel.vue`<br>`src/components/LogPanel.vue` | **achievements.js**：25 个成就及 `check(state)`<br>simulation.js `checkAchievements`：每 0.5 秒检查一次<br>core.js `pushLog`：纪事写入与上限控制 | 成就只读状态、不改经济；纪事写 `state.log`，最多保留 100 条进存档；LogPanel 提供筛选/清空 |
| **猎杀模块（可选）** | `src/modules/hunting/index.js`<br>`src/modules/hunting/system.js`<br>`src/modules/hunting/data.js`<br>`src/modules/hunting/ui.js`<br>`src/modules/hunting/HuntPanel.vue` | **index.js**：模块描述符（存档切片、create/normalize/rehydrate/advance/advanceOffline/nextDeadline）<br>**system.js**：猎场、队伍、成功率、即时结算、自动重复、离线批量<br>data.js：6 猎场、兽材资源、执符堂建筑、配方/研究/技艺<br>ui.js：注册「猎杀」标签与面板 | 猎杀资源/建筑/研究通过 `insertAfter` 插回核心目录；出征占用弟子；信符与外交共用；主循环通过 `moduleRegistry` 调用 `advance` |
| **外交模块（可选）** | `src/modules/diplomacy/index.js`<br>`src/modules/diplomacy/system.js`<br>`src/modules/diplomacy/data.js`<br>`src/modules/diplomacy/ui.js`<br>`src/modules/diplomacy/DiplomacyPanel.vue` | **system.js**：5 家宗门汇率、交易预览/批量/自动互市、机缘骰<br>data.js：宗门汇率与随机机缘表<br>ui.js：注册「外交」标签与面板 | 用富余资源 + 信符换紧缺资源；机缘掉落按真实产能定价；自动互市由模块 `advance` 推进 |
| **存档 / 读档 / 离线 / 导入导出** | `src/game/save.js`<br>`src/game/saveSchema.js`<br>`src/game/migrations.js`<br>`src/game/moneyFields.js`<br>`src/game/state.js`<br>`src/game/runtime.js`<br>`src/game/systems/offlinePlan.js`<br>`src/components/SettingsPanel.vue`<br>`src/components/OfflineModal.vue` | **save.js**：serialize/createSaveRepository/exportSave/parseImport/restoreSave<br>**saveSchema.js**：白名单、结构校验、版本 v3<br>migrations.js：历史字段迁移；moneyFields.js：金额白名单编解码<br>runtime.js：20s 自动存档、循环启停、离线入口<br>offlinePlan.js：长离线分段算法 | 存档是全部系统的最终持久化出口；离线结算依赖 `lastSaveAt` 与 `derived.offlineHours`；UI 设置页提供导入导出/重开，离线弹窗展示收益 |
| **平衡采集（GA4）** | `src/analytics/collector.js`<br>`src/analytics/ga.js`<br>`src/game/analyticsState.js`<br>`src/components/AnalyticsModal.vue`<br>`src/App.vue` | **collector.js**：世生命周期、四项时钟、卡点采样、批量发送、多标签页领导权<br>ga.js：gtag 加载状态机与有界队列（动态 import）<br>analyticsState.js：可存档的采集元数据与归一化 | 采集授权存 localStorage，未授权时主循环不启动；采集只读游戏状态，不反向修改；开发预览版强制关闭 |
| **UI 基础设施与数值格式化** | `src/App.vue`<br>`src/components/TabNav.vue`<br>`src/components/HoverTip.vue`<br>`src/components/StableSelect.vue`<br>`src/components/CostRows.vue`<br>`src/game/format.js`<br>`src/game/pricing.js`<br>`src/game/effectsText.js`<br>`src/game/unlockText.js` | **App.vue**：顶栏、三栏布局、核心面板表、模块面板动态挂载、事件弹窗随机调度<br>TabNav：标签与解锁角标<br>format.js：金额/时间/百分比格式化<br>pricing.js：统一价格文案（现有/需要/还差多久）<br>effectsText/unlockText：效果与解锁说明生成 | 所有组件只读 `state/derived/ui/view` 并调用 `actions`；不直接调用系统层；保证 UI 与引擎解耦 |
| **可选模块注册机制** | `src/data/modules.js`<br>`src/game/moduleRegistry.js`<br>`src/modules/uiRegistry.js` | **data/modules.js**：零依赖模块清单（hunting/diplomacy）<br>**moduleRegistry.js**：聚合描述符，挂载初始状态/归一化/重挂/推进/离线推进/期限<br>uiRegistry.js：汇总界面贡献 | 核心系统不直接 import 具体模块内部实现；模块系统只能依赖核心系统/数据，避免循环；模块始终启用 |

---

## 4. 系统架构与数据流向图

```mermaid
flowchart TD
  subgraph ENTRY["启动与主循环"]
    MAIN["src/main.js"] --> STORE["src/game/store.js<br/>initializeGame / startLoop"]
    STORE --> RT["src/game/runtime.js<br/>createRuntime / setInterval 100ms"]
    RT --> SIM["src/game/systems/simulation.js<br/>tick / advanceTicks / tickStep"]
    SIM --> OFF["src/game/systems/offlinePlan.js<br/>长离线分段"]
  end

  subgraph STATE["状态与引擎"]
    SIM --> ECON["src/game/systems/economy.js<br/>recompute"]
    ECON --> DER["derived 派生数据<br/>rates / max / expense / globalMult"]
    SIM --> ST["reactive state<br/>资源 / 弟子 / 建筑 / 研究 / 轮回"]
    DER --> ST
    ACT["store.actions 玩家操作"] --> SYS["systems 动作层<br/>buildings / disciples / crafting / progression / events / faith / samsara"]
    SYS --> ECON
    SYS --> ST
  end

  subgraph DATA["静态配置表"]
    D1["src/data/*.js<br/>resources / buildings / upgrades / crafts / realms / events / disciples / faith / karmaShop / samsara / calendar / industry"]
    D1 --> ECON
    D1 --> SYS
  end

  subgraph MODULES["可选模块"]
    REG["src/game/moduleRegistry.js"] --> HUNT["src/modules/hunting"]
    REG --> DIP["src/modules/diplomacy"]
    SIM --> REG
    HUNT --> ST
    DIP --> ST
  end

  subgraph SAVE["存档与离线"]
    REPO["src/game/save.js<br/>createSaveRepository"]
    SCHEMA["src/game/saveSchema.js / migrations.js / moneyFields.js"]
    LS[("localStorage<br/>slack-off-sect.save.d7.v1")]
    REPO --> SCHEMA
    REPO <--> LS
    RT --> REPO
    ST --> REPO
    REPO --> STORE
  end

  subgraph UI["视图层"]
    APP["src/App.vue"]
    COMP["src/components/*"]
    MODUI["src/modules/*/ui.js + Panel.vue"]
    APP --> COMP
    APP --> MODUI
    ST --> APP
    DER --> APP
    ACT <--> APP
  end

  subgraph ANA["平衡采集"]
    COL["src/analytics/collector.js"] --> GA["src/analytics/ga.js"]
    ST --> COL
    DER --> COL
  end
```

---

## 5. 死代码与游离文件

- 对 `src/` 做全量引用追踪后，**未发现整文件级别无人引用的死代码**；`src/analytics/ga.js` 通过 `collector.js` 的动态 `import('./ga')` 加载，并非游离文件。
- 仅有少量**保留性兼容入口**：
  - `requestCraft`（旧版订单入口）当前主要由 `tools/industry-check.mjs` 使用，玩家侧已改走即时 `craft`。
  - `setModuleEnabled` 在 `src/game/store.js` L965-L973 中保留，但当前 UI 无调用；模块已改为「注册即启用」。
- 仓库根目录的 `.smoke-*`、`.resource-records`、`.ds/` 为测试/审计/协作产物，`cat-zh-master/` 为外部参考源码，均不参与 `src` 构建，不属于游戏代码死文件。
