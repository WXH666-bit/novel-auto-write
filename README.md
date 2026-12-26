# 章回：长篇小说连续性写作室

[中文](#章回长篇小说连续性写作室) | [English](#english)

“章回”把长篇小说的正文、人物状态、世界规则、时间线、关系、物品、剧情线、伏笔与审核记录保存成可追溯的故事正典。草稿只有在用户审核接受后，才会与正典在同一事务中生效；拒绝草稿不会污染后续记忆。

当前版本支持账号与完全私有的数据空间。每位用户只能看到自己的项目、章节、正典、任务、审核包、导入文件和模型配置。部署者可以选择“邮箱 + 密码并验证邮箱”或“用户名 + 密码、无需邮箱”两种登录模式。系统不内置 Demo 模型，新账号必须自行添加 Provider 并明确设为默认，才能开始生成。

## 使用创作工作台

在书架点击「继续创作」可以回到最近阅读的章节。目录上方点击封面可换装帧或上传图片。章节位置、光标、排版和侧栏宽度按账号与作品保存在本机浏览器。

| 工作区 | 主要操作 |
| --- | --- |
| 写作 | 点章名旁的笔改名，选中正文试写或检查逻辑。修改候选后点「采用这版」，可在下一次编辑前撤销。按 F9 进入或退出专注模式。 |
| 构思 | 拖动场景，或点卡片上的移动按钮再点目标格。确认后只移动计划。灵感板可附图，剧情推演可以转成场景，文风由作者确认后保存。 |
| 世界 | 维护人物卷宗、地点、物件和规则，查看已确认的正典与待复核资料。 |
| 脉络 | 拖动章节滑块，对照故事真相、人物所知、读者所知与刻意安排。相同起点、终点和标题的关系按章节显示当时状态。 |
| 校样 | 对照当前稿和历史修订，恢复为新草稿，处理全书 Diff 或导出项目 ZIP。 |

右栏可切换对话、旁批、资料和任务。手机上从底部「内容」与「Agent」切换。旁批提供逐字匹配的引文时可跳到原文。标成「有意为之」并保存后，可重新核对。选区试写需要确认，章节对话可在「排版与权限」选择仅建议、预览后自动写入或立即应用整批，默认沿用预览后自动写入。全书协作始终需要确认，批内有冲突会撤销整批写入。

构思卡片、封面、视角、已采用的文风及作品权限随项目保存和备份。灵感、未采用的推演、大纲草案和未来计划不自动送入正文生成。场景计划匹配章节后以未发生计划提供给模型。文风分析只在点击分析时提交选中的样章或本次改稿示例，结果加入草稿后还需保存才能生效。

## 连续性与隔离保证

- 正文修订只追加、不覆盖；每条事实保留章节、修订、原文范围和摘录。
- 严重矛盾默认阻止接受；强制接受必须填写理由并写入审计日志。
- 每个生成阶段持久化快照和内容哈希，重启后从最近完成阶段恢复。
- 修改已确认旧章会隔离受影响的后续摘要与正典，记忆重建前暂停继续生成。
- SQLite/FTS5 与 MySQL/ngram 都只索引已接受正文、已确认正典，并同时按用户和项目过滤。
- API Key 由用户自行提供，按 `user_id + provider_id` 存入操作系统凭据库；数据库、日志、任务快照和项目 ZIP 都不保存密钥。

## Windows 本地运行

前置条件：Python 3.11、Node.js（含 npm）、PowerShell。首次安装先执行：

```powershell
Set-Location C:\Users\<你的用户名>\Desktop\novel_auto_write
./setup.ps1
```

部署者必须为整套服务选择一种登录模式。默认的邮箱验证模式可使用 Mailpit 接收本地测试邮件：

```powershell
$env:NOVEL_AUTH_MODE = "email"
docker compose -f deploy/compose.local.yml up -d
./start.ps1
```

如果希望直接使用用户名和密码、不收集邮箱也不验证邮箱，则不需要 Docker 或 SMTP：

```powershell
$env:NOVEL_AUTH_MODE = "username"
./start.ps1
```

打开：

- 写作室：<http://127.0.0.1:8000>
- Mailpit 收件箱：<http://127.0.0.1:8025>
- API 文档：<http://127.0.0.1:8000/docs>

邮箱模式注册后，到 Mailpit 打开验证邮件；用户名模式注册后可直接登录。登录后在“模型设置”中添加 Provider。`setup.ps1` 会在项目根目录创建 `.venv`、安装后端依赖、安装 npm 依赖并构建前端；`start.ps1` 默认只监听 `127.0.0.1:8000`。

`NOVEL_AUTH_MODE` 只允许 `email` 或 `username`，默认是 `email`。它是服务器级配置，不是用户级选项；同一实例不会在登录页同时开放两种注册方式。应在首次上线前确定并保持稳定：改变该值只会改变登录入口，不会自动把已有邮箱账号转换为用户名账号，反之亦然。

用户名会做 NFKC、去除首尾空格和大小写归一化；长度为 3–64 个字符，可使用中文等文字、数字，以及位于中间的 `.`、`_`、`-`。例如 `Writer_01` 与 `writer_01` 视为同一账号。

用户名模式不收集邮箱，因此也没有“忘记密码”邮件找回入口；用户应自行妥善保管密码。已登录用户仍可在“账号与安全”中修改密码并撤销其他设备会话。

如果 PowerShell 禁止脚本执行：

```powershell
powershell -ExecutionPolicy Bypass -File ./setup.ps1
powershell -ExecutionPolicy Bypass -File ./start.ps1
```

邮箱模式不使用 Docker 时，可以在启动前设置标准 SMTP：

```powershell
$env:NOVEL_SMTP_HOST = "smtp.example.com"
$env:NOVEL_SMTP_PORT = "587"
$env:NOVEL_SMTP_USERNAME = "novel@example.com"
$env:NOVEL_SMTP_PASSWORD = "应用专用密码"
$env:NOVEL_SMTP_USE_TLS = "1"
$env:NOVEL_SMTP_FROM = "novel@example.com"
./start.ps1
```

## 认领升级前的旧项目

原单用户数据库升级时，旧项目会先归属一个不可登录的 `legacy_owner`，不会自动交给公网第一个注册者。由本机运维根据当前登录模式交给目标账号：

```powershell
# 邮箱模式：目标账号必须已完成邮箱验证
$env:PYTHONPATH = "backend"
./.venv/Scripts/python.exe -m app.cli claim-legacy --email "owner@example.com"

# 用户名模式：目标账号注册后即可认领
./.venv/Scripts/python.exe -m app.cli claim-legacy --username "owner_name"
```

命令不重写项目、章节、修订或正典内容，内容哈希保持不变；若旧项目含原始导入文件，会同时将它们安全迁入 `uploads/<user_id>/<project_id>/` 的新租户目录。旧版以裸 `provider_id` 保存的系统凭据也会原子地改名为 `user_id:provider_id`；请务必使用原服务系统账号执行命令，以便访问同一凭据库。迁移前会自动创建 SQLite 一致性快照。

## 添加模型 Provider

使用商汤日日新时，进入「模型设置」新增连接，点击「填入 SenseNova 配置」，再填入自己的密钥。预设模型为 `sensenova-6.9-flash`。Chat Completions 的地址可以填 `https://token.sensenova.cn/v1` 或完整的 `https://token.sensenova.cn/v1/chat/completions`。公网部署仍需将 `token.sensenova.cn` 加入允许列表。

支持三种固定协议：

- `chat_completions`：OpenAI 兼容的 `POST /v1/chat/completions`；
- `responses`：OpenAI `POST /v1/responses`，结构化任务使用 `text.format`；
- `anthropic_messages`：Anthropic 原生 `POST /v1/messages`，结构化任务使用 `output_config.format`。

Anthropic 表单会自动填入 `https://api.anthropic.com/v1` 和默认 API 版本。Provider 可以配置六个角色模型：剧情规划、正文写作、事实提取、连续性审查、风格审查和定向修订。添加多个 Provider 后必须主动设置账户默认项；每次生成也可以临时选择另一个 Provider。任务一旦创建会冻结 Provider ID、协议、角色映射和配置版本，但永远不冻结密钥。

公网模式默认只允许 `api.openai.com` 与 `api.anthropic.com`。自定义网关需要运维加入 `NOVEL_ALLOWED_PROVIDER_HOSTS`；生产环境拒绝回环、私网、重定向和 DNS 重绑定。

## 数据与备份

稿纸编辑时会在当前浏览器保存本机草稿，按账号、小说和章节隔离。重新打开写作页时可以核对服务器正文、恢复或合并草稿；版本冲突不会自动覆盖服务器内容。成功保存对应内容后，本机副本会清除；退出登录会保留尚未保存的副本，供同一账号再次登录恢复。本机副本不包含在项目 ZIP 中，清除浏览器站点数据会将其删除。

章节目录使用 `GET /api/projects/{id}/chapters?include_content=false`，只读取章节信息和字数；正文通过 `GET /api/chapters/{id}` 按需获取。旧调用不传 `include_content` 时仍返回当前正文。修订历史支持 `offset` 和 `limit` 分页（默认 100、上限 200，按修订号升序）。普通草稿保存不刷新全文索引；确认正文、正典变化和旧章记忆失效时只更新受影响条目，启动时保留完整索引修复。

```text
data/
├─ novel.sqlite3
├─ backups/                     # 迁移/审核前快照
└─ uploads/
   └─ <user_id>/<project_id>/   # 租户隔离的原始导入文件
```

项目 ZIP 包含正文、历史修订、正典、时间线、剧情线、审核包和原始导入文件，但不含 Provider 或密钥。SQLite 在迁移和审核接受前创建一致性数据库快照；MySQL 审核接受前创建用户项目 ZIP，基础设施迁移前使用 `deploy/backup-before-migrate.sh` 的 `mysqldump --single-transaction`，备份文件默认仅服务账号可读。

## Linux 生产部署

生产目标为单台应用主机、MySQL 8.4 LTS、固定 HTTPS 域名和固定 Linux 服务账号；只有邮箱模式需要标准 SMTP。示例位于：

- `deploy/compose.mysql.yml`：MySQL 8.4、`utf8mb4_0900_ai_ci`、`ngram_token_size=2`；
- `deploy/novel-auto-write.service`：systemd 服务；
- `deploy/Caddyfile`：HTTPS 反向代理；
- `.env.example`：应用环境变量参考。

生产必须设置 `NOVEL_ENV=production`、`NOVEL_AUTH_MODE=email` 或 `NOVEL_AUTH_MODE=username`、HTTPS 的公开地址、可信 Host、精确 CORS 来源和安全 Cookie。邮箱模式还必须配置 SMTP；用户名模式不会调用邮件服务。Linux 凭据库使用 Secret Service，服务必须以固定账号运行并拥有可用的 DBus/Secret Service 会话。多应用节点不在首版范围内；扩容前需把凭据迁移到外部 Secrets Manager。

MySQL 默认启用 4 个后台任务 Worker：不同小说可并行调用模型和落库，同一本小说始终按任务创建顺序串行，避免正文、图谱和摘要互相覆盖。可用 `NOVEL_JOB_WORKERS` 在 1–32 之间调整；模型接口限流时应调低。默认数据库连接池为 `NOVEL_DB_POOL_SIZE=10`、`NOVEL_DB_MAX_OVERFLOW=20`，调高 Worker 时应至少为 Web 请求和 SSE 额外预留 4 个连接。SQLite 固定建议使用 1 个 Worker。

执行数据库迁移：

```bash
export PYTHONPATH=backend
.venv/bin/python -m app.cli migrate
```

## 测试

```powershell
./.venv/Scripts/python.exe -m pytest -q
./.venv/Scripts/python.exe -m ruff check backend
npm --prefix frontend run build
```

CI 分别执行 SQLite 测试和 MySQL 8.4 集成测试。覆盖认证、CSRF、令牌过期/复用、跨租户 404、Provider 默认/临时选择、Anthropic 非流式与 SSE 错误、审核原子性、任务恢复、中文全文检索、备份密钥扫描，并从真实旧版 SQLite 表结构验证内容指纹、owner 外键和原始导入文件迁移。

## 技术栈与边界

- 后端：Python 3.11、FastAPI、SQLAlchemy 2、Alembic、SQLite/FTS5、MySQL 8.4/ngram。
- 前端：React、TypeScript、Vite、TanStack Query。
- 密码：Argon2id；会话：服务端随机令牌、HttpOnly/SameSite Cookie、Origin 与双提交 CSRF 校验。
- 首版只支持 TXT/Markdown，不含小说共享、多人协作、组织空间、多世界线分支、图数据库或分布式任务队列。

系统不能保证模型永不犯错；可靠性来自持久正典、来源追踪、审查闸门、原子提交、租户隔离和可恢复版本，而不是无限延长提示词。

---

## English

### Zhanghui: A Continuity Writing Studio for Long-Form Fiction

Zhanghui stores novel prose, character states, world rules, timelines, relationships, items, plot threads, foreshadowing, and review records as traceable story canon. A draft and its canon updates take effect in the same transaction only after the user reviews and accepts them. Rejected drafts do not contaminate subsequent memory.

The current version supports accounts with fully private data spaces. Each user can access only their own projects, chapters, canon, tasks, review packages, imported files, and model configurations. Deployers can choose either verified email and password authentication or username and password authentication without email. There is no built-in demo model: new users must add a provider and explicitly set it as the default before generating content.

### Using the writing desk

On the bookshelf, resume your last chapter or switch to the list view. The browser remembers the chapter, cursor, typography and panel layout separately for each account and book.

- **Writing** lets you rename chapters, try alternative wording on a selection and review notes against source passages. Applying a rewrite requires your confirmation. F9 toggles focus mode.
- **Planning** includes a scene board, image notes, hypothetical branches, a style guide and an outline. Moving a scene changes the plan only. Ideas, speculative branches, outline drafts and future plans stay out of generation context. The model sees saved style guidance and scene plans for the relevant chapter.
- **World** contains characters, settings and canon. **Threads** tracks relationships and what readers and characters know at a given chapter.
- **Proof** compares revisions, restores a previous version as a new draft, reviews book-wide edits and exports a project ZIP.

Use the right panel for conversations, editorial notes, references and tasks. Chapter conversations default to automatic application after preview. The formatting menu also offers suggestions only and immediate batch application. Book-wide changes require explicit approval. A conflict rolls back the batch. Backups include the notebook and its media.

### Continuity and Isolation Guarantees

- Prose revisions are append-only and never overwritten. Every fact retains its source chapter, revision, text range, and excerpt.
- Severe contradictions block acceptance by default. Forced acceptance requires a reason and creates an audit log entry.
- Every generation stage persists a snapshot and content hash. After a restart, processing resumes from the most recently completed stage.
- Editing an earlier confirmed chapter quarantines affected later summaries and canon. Further generation pauses until memory is rebuilt.
- Both SQLite/FTS5 and MySQL/ngram index only accepted prose and confirmed canon, with filtering by both user and project.
- Users supply their own API keys. Keys are stored in the operating system credential store under `user_id + provider_id`, never in the database, logs, task snapshots, or project ZIP archives.

### Running Locally on Windows

Prerequisites: Python 3.11, Node.js (including npm), and PowerShell. For the initial setup, run:

```powershell
Set-Location C:\Users\<your-username>\Desktop\novel_auto_write
./setup.ps1
```

Choose one authentication mode for the entire service. The default email verification mode can use Mailpit to receive local test emails:

```powershell
$env:NOVEL_AUTH_MODE = "email"
docker compose -f deploy/compose.local.yml up -d
./start.ps1
```

To use usernames and passwords without collecting or verifying email addresses, no Docker or SMTP service is required:

```powershell
$env:NOVEL_AUTH_MODE = "username"
./start.ps1
```

Open:

- Writing studio: <http://127.0.0.1:8000>
- Mailpit inbox: <http://127.0.0.1:8025>
- API documentation: <http://127.0.0.1:8000/docs>

In email mode, open the verification email in Mailpit after registering. In username mode, you can log in immediately after registering. Once logged in, add a provider in Model Settings (模型设置). `setup.ps1` creates `.venv` in the project root, installs backend and npm dependencies, and builds the frontend. By default, `start.ps1` listens only on `127.0.0.1:8000`.

`NOVEL_AUTH_MODE` accepts only `email` or `username` and defaults to `email`. It is a server-level setting, not a per-user option; a single instance does not offer both registration methods on its login page. Choose a mode before the first deployment and keep it stable. Changing this setting changes the login method but does not automatically convert existing email accounts into username accounts, or vice versa.

Usernames undergo NFKC normalization, trimming, and case normalization. They must contain 3–64 characters and may include letters from scripts such as Chinese, digits, and interior `.`, `_`, or `-` characters. For example, `Writer_01` and `writer_01` identify the same account.

Username mode does not collect email addresses and therefore has no email-based password recovery. Users should keep their passwords safe. Logged-in users can still change their password and revoke sessions on other devices in Account & Security (账号与安全).

If PowerShell blocks script execution:

```powershell
powershell -ExecutionPolicy Bypass -File ./setup.ps1
powershell -ExecutionPolicy Bypass -File ./start.ps1
```

To use email mode without Docker, configure a standard SMTP service before starting:

```powershell
$env:NOVEL_SMTP_HOST = "smtp.example.com"
$env:NOVEL_SMTP_PORT = "587"
$env:NOVEL_SMTP_USERNAME = "novel@example.com"
$env:NOVEL_SMTP_PASSWORD = "your-app-password"
$env:NOVEL_SMTP_USE_TLS = "1"
$env:NOVEL_SMTP_FROM = "novel@example.com"
./start.ps1
```

### Claiming Projects from an Earlier Version

When upgrading a single-user database, existing projects are initially assigned to a `legacy_owner` account that cannot log in. They are not automatically assigned to the first person who registers on a public instance. A local administrator can assign them to the intended account according to the current authentication mode:

```powershell
# Email mode: the target account must have verified its email address.
$env:PYTHONPATH = "backend"
./.venv/Scripts/python.exe -m app.cli claim-legacy --email "owner@example.com"

# Username mode: the target account only needs to be registered.
./.venv/Scripts/python.exe -m app.cli claim-legacy --username "owner_name"
```

The command does not rewrite project, chapter, revision, or canon content, so content hashes remain unchanged. If legacy projects include original imported files, these are safely moved into the new tenant directory at `uploads/<user_id>/<project_id>/`. Legacy system credentials stored under a bare `provider_id` are also atomically renamed to `user_id:provider_id`. Run the command as the original service's operating system account so it can access the same credential store. A consistent SQLite snapshot is created automatically before migration.

### Adding a Model Provider

For SenseNova, use the preset when creating a connection and supply your own key. It selects sensenova-6.9-flash. Both https://token.sensenova.cn/v1 and the full Chat Completions endpoint are accepted. Public deployments must allow token.sensenova.cn in NOVEL_ALLOWED_PROVIDER_HOSTS.

Three fixed protocols are supported:

- `chat_completions`: OpenAI-compatible `POST /v1/chat/completions`.
- `responses`: OpenAI `POST /v1/responses`, using `text.format` for structured tasks.
- `anthropic_messages`: Anthropic-native `POST /v1/messages`, using `output_config.format` for structured tasks.

The Anthropic form automatically fills in `https://api.anthropic.com/v1` and the default API version. Each provider can configure models for six roles: plot planning, prose writing, fact extraction, continuity review, style review, and targeted revision. After adding providers, explicitly select an account default. You can also choose a different provider for an individual generation task. Once created, a task freezes the provider ID, protocol, role mapping, and configuration version, but never the API key.

Public deployment mode allows only `api.openai.com` and `api.anthropic.com` by default. Administrators must add custom gateways to `NOVEL_ALLOWED_PROVIDER_HOSTS`. Production mode rejects loopback and private network addresses, redirects, and DNS rebinding.

### Data and Backups

While editing, the current browser stores a local draft isolated by account, novel, and chapter. When you reopen the writing page, you can compare it with the server text and restore or merge it. Revision conflicts never automatically overwrite server content. The local copy is removed once its corresponding content is successfully saved. Logging out preserves unsaved local copies so the same account can recover them after logging in again. Local copies are not included in project ZIP archives and are deleted when you clear the browser's site data.

The chapter directory uses `GET /api/projects/{id}/chapters?include_content=false` to retrieve only chapter metadata and word counts. Prose is fetched on demand through `GET /api/chapters/{id}`. Existing calls that omit `include_content` still return the current prose. Revision history supports `offset` and `limit` pagination, with a default limit of 100 and a maximum of 200, ordered by revision number ascending. Ordinary draft saves do not refresh the full-text index. Prose confirmation, canon changes, and memory invalidation for earlier chapters update only affected entries; startup retains a full index repair.

```text
data/
├─ novel.sqlite3
├─ backups/                     # Snapshots before migration or review acceptance
└─ uploads/
   └─ <user_id>/<project_id>/   # Original imports isolated by tenant
```

Project ZIP archives contain prose, revision history, canon, timelines, plot threads, review packages, and original imported files, but no providers or API keys. SQLite creates consistent database snapshots before migrations and review acceptance. MySQL creates a user project ZIP before review acceptance; before infrastructure migrations, use `deploy/backup-before-migrate.sh`, which runs `mysqldump --single-transaction`. Backup files are readable only by the service account by default.

### Linux Production Deployment

The production target is a single application host, MySQL 8.4 LTS, a fixed HTTPS domain, and a dedicated Linux service account. Only email mode requires standard SMTP. Example configuration files:

- `deploy/compose.mysql.yml`: MySQL 8.4, `utf8mb4_0900_ai_ci`, and `ngram_token_size=2`.
- `deploy/novel-auto-write.service`: systemd service.
- `deploy/Caddyfile`: HTTPS reverse proxy.
- `.env.example`: application environment variable reference.

Production requires `NOVEL_ENV=production`, either `NOVEL_AUTH_MODE=email` or `NOVEL_AUTH_MODE=username`, a public HTTPS URL, trusted hosts, exact CORS origins, and secure cookies. Email mode also requires SMTP configuration; username mode does not call the email service. The Linux credential store uses Secret Service. The application must run under a dedicated account with an available DBus/Secret Service session. Multiple application nodes are outside the scope of the initial release; move credentials to an external secrets manager before scaling out.

MySQL enables four background task workers by default. Different novels can call models and persist results concurrently, while tasks for the same novel always run serially in creation order to prevent prose, graph, and summary updates from overwriting one another. Set `NOVEL_JOB_WORKERS` to a value from 1 to 32 to adjust concurrency; lower it when model APIs impose rate limits. The default database pool settings are `NOVEL_DB_POOL_SIZE=10` and `NOVEL_DB_MAX_OVERFLOW=20`. When increasing worker concurrency, reserve at least four additional connections for web requests and SSE. Keep SQLite at one worker.

Run database migrations:

```bash
export PYTHONPATH=backend
.venv/bin/python -m app.cli migrate
```

### Testing

```powershell
./.venv/Scripts/python.exe -m pytest -q
./.venv/Scripts/python.exe -m ruff check backend
npm --prefix frontend run build
```

CI runs SQLite tests and MySQL 8.4 integration tests separately. Coverage includes authentication, CSRF, token expiration and reuse, cross-tenant 404 responses, default and per-task provider selection, Anthropic non-streaming and SSE errors, atomic review acceptance, task recovery, Chinese full-text search, and backup scans for leaked keys. Tests also use real legacy SQLite schemas to verify content fingerprints, owner foreign keys, and migration of original imported files.

### Technology Stack and Scope

- Backend: Python 3.11, FastAPI, SQLAlchemy 2, Alembic, SQLite/FTS5, and MySQL 8.4/ngram.
- Frontend: React, TypeScript, Vite, and TanStack Query.
- Passwords: Argon2id. Sessions: server-side random tokens, HttpOnly/SameSite cookies, Origin checks, and double-submit CSRF validation.
- The initial release supports only TXT/Markdown. Novel sharing, collaborative editing, organization workspaces, branching story worlds, graph databases, and distributed task queues are not included.

The system cannot guarantee that models never make mistakes. Reliability comes from persistent canon, source tracking, review gates, atomic commits, tenant isolation, and recoverable revisions—not indefinitely longer prompts.
