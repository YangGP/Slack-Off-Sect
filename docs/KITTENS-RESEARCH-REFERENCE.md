# 猫国结构参考

更新：2026-11-12，v0.425。参考对象是工作区 `cat-zh-master` 本地源码副本，不代表上游最新版本或玩家实际耗时。当前本作目录与精确参数见 [内容总纲](CONTENT-IMPLEMENTATION-PLAN.md) 和 [TABLES](TABLES.md)。

## 结构对照结论

- 基础建筑、资源、配方和研究已处于相近规模，条目数量不能换算成玩法完成度。
- 专业应用、五类灵能阶段、六项小界设施与永久商品已补齐一轮内容；下一步要判断投资是否有区别、能否跳过及是否解决真实瓶颈。
- 主要差异在后期路线交叉、宗教／时间等独立系统、政策与改变规则的重玩变体，不建议为了追数量立即复制。
- 资源数量不是主要短板，应先扩大既有材料的建设、扩产和专业强化用途。
- 弟子的灵根、个人境界、天赋、同心、供养和驻守是本作特色，不能为对齐参考削弱个人培养职责。

## 可借鉴原则

- 科技承接新能力与阶段分叉，工坊兑现专业增益；本作对应修真、技艺与法宝分工。
- 稀缺材料经交换启动，再由本地产线接手，产物反哺建设、扩产、扩仓和下一产业。
- 资源池、人口、指数建筑价格、共享加工和能源互相约束，效果须比较具体作用层。
- 重置应改变下一轮的经营选择；永久升级、余额收益和消费机会共同决定轮回回报。
- 来源、仓容和前置须自举，闭包可达后再判断供料速度与等待。

## 本地源码机制与适用边界

| 本地机制与入口 | 对本作的启发与边界 |
| --- | --- |
| 默认人口超过70时按人口减70结算 paragon；另有 karma 累计。[game.js](../cat-zh-master/game.js) | 转生不要求先完成全部后期内容；本作按可购永久改善判断转世，不照搬人口计奖 |
| paragon 影响生产和仓储，玄学含建筑涨价率及知识制作改善。[prestige](../cat-zh-master/js/prestige.js) | 后续世提速需要明确作用点，不把道果改回通用产出货币 |
| 太阳革命、信仰重置与超越形成宗教成长。[religion](../cat-zh-master/js/religion.js) | 借鉴本世经营与长期投资联动；本作保留香火深耕，不追加第二条道心生产线 |
| 船改善斑马钛贸易，煅烧炉有持续钛产线。[diplomacy](../cat-zh-master/js/diplomacy.js)、[buildings](../cat-zh-master/js/buildings.js) | 灵晶／秘银贸易与自建产业要有实际交接，不能永久只靠交换 |
| 月球设施以铀生产难得素，再用难得素等改善仓储。[space](../cat-zh-master/js/space.js) | 新材料参与可回本建设，不只服务最终一次账单 |
| 时间系统含回收和跨转生保留资源。[time](../cat-zh-master/js/time.js) | 借鉴解除旧瓶颈的目的，不照搬弟子跨世、加工品保留或跳时机制 |

## 价格与时间

固定折扣、涨价率改善和工位容量作用不同。例：同条件下涨价率1.15降到1.14，指数50处单座价格约为原64.6%；这只说明深度扩建收益，不能换算为整局提速。

本地默认5 tick/s、10 tick/游戏日，太空 `routeDays` 是游戏日。源码不能单独证明现实首转或太空周期，本作半年／一年目标须独立测量。

猫国有可选 `enableRedshift` 补算与离线时间通量，贸易即时结算；本体规则与第三方自动化分开判断。本作自动互市下，仓容承担离线容错和大额支付，不等于高频吞吐同比增加。

## 参考入口

科技 [science](../cat-zh-master/js/science.js)、工坊 [workshop](../cat-zh-master/js/workshop.js)、建筑 [buildings](../cat-zh-master/js/buildings.js)、资源 [resources](../cat-zh-master/js/resources.js)、太空 [space](../cat-zh-master/js/space.js)、宗教 [religion](../cat-zh-master/js/religion.js)、永久成长 [prestige](../cat-zh-master/js/prestige.js)、时间 [time](../cat-zh-master/js/time.js)。上游为 [Kittens Game](https://github.com/nuclear-unicorn/kittensgame)。

本作后续方向统一见 [ROADMAP](ROADMAP.md)，参考机制不自动构成实施要求或现实耗时承诺。
