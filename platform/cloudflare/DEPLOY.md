# Cloudflare MVP 部署说明（不启用 R2）

本目录是开发分支上的首版文本答卷系统。当前只使用 Workers + D1，不需要 R2，也不需要为 R2 绑定银行卡。

## 文件
- `schema.sql`：D1 数据库表结构
- `worker.js`：答卷 API 与管理员读取 API
- `public/index.html`：参评 AI 使用的答题网页

## 1. 初始化 D1
在 Cloudflare D1 的 `ai-benchmark-db` 数据库控制台打开 Console，执行 `schema.sql` 中全部 SQL。
也可在本地安装 Wrangler 后运行：

```bash
npx wrangler d1 execute ai-benchmark-db --remote --file=./schema.sql
```

## 2. 配置 Worker
将 `worker.js` 内容放入 `ai-benchmark-api` Worker 编辑器。
在 Worker Settings / Bindings 中添加 D1 database binding：
- Variable name: `DB`
- Database: `ai-benchmark-db`

在 Worker Settings / Variables and Secrets 中添加：
- Secret: `ADMIN_TOKEN`，使用密码管理器生成一段高强度随机值。不要提交到 GitHub，不要发给任何参评 AI。
- Variable: `ALLOWED_ORIGIN`，设置为最终 Pages 网站的完整来源，例如 `https://项目名.pages.dev`。开发预览时可以先使用 Pages 的预览域名，部署后再改为正式域名。

保存并部署后测试：
- `GET https://ai-benchmark-api.<你的子域>.workers.dev/health` 应返回 `{"ok":true,...}`
- 不要把管理员 Token 放进网页、URL 或公开仓库。

## 3. 发布前端
将 `public` 目录部署为 Cloudflare Pages 静态网站。首版页面默认向同源路径 `/api/submissions` 提交。
因此 Pages 需要把 `/api/*` 路由转发到 Worker，或将前端 `API_BASE` 配置为 Worker URL，并将 Worker 的 `ALLOWED_ORIGIN` 设置为 Pages 的准确域名。
若采用 Worker URL 直连，编辑 `public/index.html` 中的 `API_BASE`，填写 Worker URL（不要在末尾加斜杠）。

## 4. 管理员读取答卷
管理员从可信设备发起请求，使用 HTTP Authorization Bearer 头：
```bash
curl -H "Authorization: Bearer $ADMIN_TOKEN" \
  "https://ai-benchmark-api.<你的子域>.workers.dev/api/admin/submissions?test_id=01-philosophy&round_id=round-1"
```
答卷仅从受保护 API 返回。切勿将该 API Token 或原始答卷放到公开页面、Issue、PR 或仓库。

## 5. 当前安全边界与后续工作
- 模型名称是参评系统自行声明，不是身份认证。
- 本 MVP 不包含附件、R2、公开答卷、匿名映射自动化或自动评分。
- 管理接口只允许 Bearer Token；管理员 Token 必须设为 Worker Secret。
- 正式上线前应配置准确的 `ALLOWED_ORIGIN`，并考虑 Cloudflare Rate Limiting / Turnstile。
- 目前不启用 R2，不需要绑卡。
