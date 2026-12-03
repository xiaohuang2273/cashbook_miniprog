# Cashbook 个人记账微信小程序

Cashbook 是单人自用记账小程序。前端为原生微信小程序 TypeScript/WXML/WXSS，后端为 FastAPI + Python `sqlite3`，金额统一保存为整数分。支持收入支出、编辑与回收站、多次部分/全额退款、消费归属/资金流水双口径、周月年及自定义统计、规则小结、总预算与分类预算、标签、支付方式、常用模板、JSON 无损导入导出和 CSV 导出。

## 目录

```text
miniprogram/       小程序源码（四个主页面及管理页）
backend/           FastAPI、SQLite schema、业务服务与测试
deploy/            Docker Compose、环境变量和 Nginx 示例
design/            已确认 UI 参考图
docs/              素材授权、测试和验收说明
project.config.json 微信开发者工具项目配置
```

## 本地启动

要求 Python 3.11+、Node.js 20+。在项目根目录执行：

```bash
python3 -m venv .venv
.venv/bin/pip install -r backend/requirements-dev.txt
CASHBOOK_AUTH_DISABLED=1 CASHBOOK_DB_PATH="$PWD/backend/data/cashbook.db" \
  PYTHONPATH=backend .venv/bin/uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

另开终端验证：

```bash
curl http://127.0.0.1:8000/healthz
npm install
npm run typecheck
npm run test:backend
```

微信开发者工具导入项目根目录。未配置 AppID 时 `project.config.json` 使用 `touristappid`，可预览大部分页面但登录、文件分享等能力可能受限；请在开发者工具中填写自己的 AppID。开发环境默认 API 地址在 `miniprogram/config.ts`，本地为 `http://127.0.0.1:8000`，会使用只在非生产环境开放的 `dev-login`。手机真机不能访问服务器的 `127.0.0.1`，需改为 HTTPS 合法域名。

项目没有业务账单种子数据。首次打开是空账本；默认分类和支付方式是产品字典，不是演示账单。

## 核心操作

- 首页中央“记一笔”进入录入页；金额、一级分类必填，二级分类、支付方式、标签和备注可选。
- 明细页按月、收支类型和关键字筛选；点账单可编辑、软删除或记录退款。
- 退款默认使用到账日，可多次录入，服务端在 `BEGIN IMMEDIATE` 事务内阻止累计超退。
- 统计页切换周/月/年/自定义周期及两种口径；预算始终按消费归属口径。
- “我的 → 数据管理”可生成 JSON/CSV、分享最近文件或选择聊天文件恢复 JSON。恢复前先校验，再明确确认整体覆盖；校验或写入失败不会改变原数据。

## Docker Compose 部署

1. 将源码复制到 ECS，并创建数据目录：

   ```bash
   sudo install -d -o 10001 -g 10001 /opt/cashbook/data
   cp deploy/.env.example deploy/.env
   ```

2. 编辑 `deploy/.env`。`CASHBOOK_TOKEN_SECRET` 可用 `openssl rand -hex 32` 生成；必须填写本人的 OpenID、AppID 和 AppSecret。密钥文件不应提交到仓库。
3. 启动并检查：

   ```bash
   docker compose -f deploy/compose.yml up -d --build
   docker compose -f deploy/compose.yml ps
   curl http://127.0.0.1:8000/healthz
   ```

4. 将 `deploy/nginx-cashbook.conf.example` 合并到已有 HTTPS 反代。Compose 仅将 API 绑定到服务器回环地址，SQLite 持久化在 `/opt/cashbook/data/cashbook.db`。
5. 在微信公众平台配置 `https://你的域名` 为 request/download 合法域名，把 `miniprogram/config.ts` 改成相同 HTTPS 地址，并在 `project.config.json` 填写真实 AppID 后上传体验版。

生产启动会拒绝默认令牌密钥和默认 OpenID。不要开放 SQLite 文件、容器内部端口或提交 `.env`。涉及 schema 变更前可手动执行 `sqlite3 /opt/cashbook/data/cashbook.db '.backup /opt/cashbook/data/pre-upgrade.db'`。

## 业务口径

- 消费归属：按原账单日期筛选，并扣除该账单全部当前有效退款；历史消费和预算会随未来退款修正。
- 资金流水：原支出按消费日、退款按到账日、收入按发生日；净支出可以为负，退款不计为收入。
- 删除原账单只让其及关联退款退出统计，不改退款自身删除状态；恢复原账单不会误恢复单独撤销过的退款。
- JSON 是完整恢复格式；CSV 是带 UTF-8 BOM 的分析格式，并处理了单元格公式注入前缀。

素材来源与完整授权见 `docs/ASSET-LICENSES.md`。
