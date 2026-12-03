# Cashbook 一天开发计划 V1.2
以 AGENTS.md、design/ui-reference.png 和原 PRD 为输入。AGENTS.md 的新约束优先。预计8小时，AI辅助开发；不含备案、证书、账号权限等待，不保证在未知网络条件下当天上线。原14–26天估算及复杂流程废止。
## 架构
A6000远程开发 Git仓库（SSH）；Windows微信开发者工具拉取同一代码完成预览与体验版上传；阿里云ECS运行 FastAPI + SQLite Docker容器，经 HTTPS 反代提供 API。无需 GPU。复用现有 ECS、域名和反代优先；前端由微信平台分发。生产数据库 /opt/cashbook/data/cashbook.db，配置和密钥独立。微信域名要求：https://developers.weixin.qq.com/miniprogram/dev/framework/ability/network.html
## 时间表
| 时段 | 实现内容 | 验收 |
|---|---|---|
| 0:00–0:30 | 环境、AppID、仓库、域名可行性，目录和主题 | 最小前后端可运行 |
| 0:30–2:30 | 四屏 UI、真实素材、通用组件、我的入口 | 模拟器与图对照，确认小鸡黄布局 |
| 2:30–4:30 | SQLite schema、FastAPI、收支CRUD、模板、分类、标签、退款、认证 | 真实 API 持久化、重复保存、部分/全额退款 |
| 4:30–6:00 | 周/月/年及自定义统计、双口径、预算、规则总结、JSON/CSV | 统计可钻取，手算一致，导出、导入可用 |
| 6:00–7:00 | 集中功能测试、前后端联调、真机 UI 检查 | 关键测试通过，修复阻塞缺陷 |
| 7:00–8:00 | ECS Compose、HTTPS合法域名、体验版上传、真机冒烟 | 本人可访问，持久化，未授权拒绝 |
如时间不足，先保证收入支出、退款、统计、身份验证、导出、已定UI；预算/自定义管理可先提供简化但可用版本；未完成的需求列明，不擅自删除。若备案/域名阻塞，先交付开发原型。
## 最简实现
- miniprogram/{pages,components,assets,services,app.*}；backend/{main.py,db.py,services.py,tests,Dockerfile}；deploy/compose.yml；README、AGENTS、设计稿、素材授权清单。
- 业务表沿用原PRD的10张（transactions、refunds、categories、payment_methods、tags、transaction_tags、templates、template_tags、budgets、settings），sqlite3 schema.sql 加 schema version；参数化SQL、事务、FK；不加入复杂ORM框架。
- 前端使用统一 API 服务，初期演示 fixture 仅开发模式。正式数据以服务器为准；不做复杂离线同步。
- API：微信登录、账单列表/CRUD/恢复、退款CRUD、分类/标签/支付/模板/预算管理、报表、导入导出、healthz。服务端所有业务路由验证本人身份。
## 集中验收清单
1. 四屏截图与 design/ui-reference.png 对照，通过主色、布局、图标、手绘小鸡、数字键盘、图表、导航、文字可读性检查。
2. 0.01元正确存1分，非法金额拒绝。重复保存仅一笔。
3. 消费500，退300，再退200，净额0；超退和并发超退拒绝。原始记录保留。
4. 11月消费500，12月退款300：归属11月200；流水11月500，12月退款300；不计入收入。
5. 账单编辑、删除恢复、模板日期默认当天、二级分类可空、标签筛选正常。
6. 周/月/年及自定义时间合计正确，空数据/零分母正常；预算1000支出1200跨月退300后剩100。
7. JSON导出恢复至临时库后账单、退款、分类、标签和统计一致；CSV可打开；错误导入不覆盖。
8. 本人登录，其他OpenID/无令牌被拒绝；网络失败提示真实；重启容器数据库不丢。
9. 最终体验版在真机无调试豁免访问ECS HTTPS API。无法验证说明原因。
## 交付要求
一份源码、运行说明、Compose 部署配置、数据库初始化、测试结果、四屏真实截图。无需自动流水线、飞牛备份、复杂运维或多阶段PR。真实测试至少执行一次集中验收；不声称未经测试的功能正常。
