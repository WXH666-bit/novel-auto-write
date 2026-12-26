<a id="章回长篇小说连续性写作室"></a>
<a id="english"></a>

# 章回 · Zhanghui

**简体中文** · [English](README.en.md) ｜ [本地运行](#windows-本地运行) · [模型设置](#添加模型-provider) · [生产部署](#linux-生产部署)

**章回是一款可自托管的长篇小说写作工作台。** 在同一本书里写正文、排场景、管理人物和伏笔。写到第六章，随时可以回看第四章的原文，核对当时谁知道那个秘密，读者又看到了哪些线索。

*A self-hosted studio for long-form fiction. Plan scenes, draft chapters, and track what each character knows.*

![《雾中灯塔》第六章的写作界面，左侧为章节目录，中间是正文，右侧是随章节切换的 Agent 对话栏](docs/screenshots/writing.png)

## 使用创作工作台

第一次打开书架，在「从一句灵感开始」写一个画面，点「试写开头」。觉得不合适，可以「换个写法」，再切换两版、自己改几句。点「采用这个开头」才会建书并保存第一章草稿。想先试操作，点「免配置体验」即可使用两段预设范文，不会调用模型。

也可以点「自己写」铺一张空白稿纸，把输入的文字「当作正文写」，或用「导入旧稿」选择 TXT 或 Markdown 文件。选择文件后会按文件名建书，核对分章并确认后才导入正文。点击目录上方的封面可改书名、换装帧或上传图片。

有了第一章，点「继续写」试读下一段，选中文字再点「改一改」只改选段。试写要点「采用这版」才会写入。构思、世界、脉络和校样可以从「创作工具」展开。下次打开书架，点「继续创作」回到上次阅读的章节。浏览器按账号和作品分别记住章节位置、光标、排版与侧栏宽度。

| 工作区 | 可以做什么 |
| --- | --- |
| 写作 | 点章名旁的笔改名，选中正文试写或检查逻辑。修改候选后点「采用这版」，下次编辑前可撤销。按 `F9` 切换专注模式。 |
| 构思 | 按章节和故事线编排场景，把灵感图、剧情推演和大纲放在一起。推演结果可转成场景计划。 |
| 世界 | 维护人物卷宗、地点、物品和规则，查阅已确认的正典与待复核的资料。 |
| 脉络 | 拖动章节滑块，对照故事真相、人物所知、读者所知和作者刻意保留的信息。按章查看人物关系的变化。 |
| 校样 | 对比当前稿与历史修订，将旧版恢复为新草稿，逐批审阅全书改动或导出项目 ZIP。 |

### 从一封信追踪伏笔

在示例小说《雾中灯塔》里，林渡收到一封没有邮票的信。他认得父亲写的「渡」字，最后一笔像鱼尾。读者读到下一段才知道，父亲已经去世七年。

| 构思 · 回收伏笔 | 脉络 · 谁知道什么 |
| --- | --- |
| [![剧情编排板展示第 5 至 10 章的六条故事线，鱼尾笔画在第 6 章埋设，水泡暗记在第 10 章回收](docs/screenshots/planning.png)](docs/screenshots/planning.png) | [![故事脉络在第 6 章分别标出灯塔重启、父亲的字、父亲已故和信的来历](docs/screenshots/threads.png)](docs/screenshots/threads.png) |
| 第六章埋下「鱼尾笔画」，第十章用「水泡暗记」回收。拖动卡片调整揭晓时机，确认后只移动场景计划，正文保持原样。 | 把滑块停在第六章。林渡认出了笔迹，读者刚得知父亲的死讯，而寄信日期还要保密。点记录下方的引文可回到原文。 |

### 和 Agent 一起写

右栏可切换「对话」「旁批」「资料」和「任务」。需要模型时可以在原处「连接模型」，也可在设置中[管理多个连接](#添加模型-provider)。

- **对话**　默认根据指令判断范围。也可点「本章」「全书」固定范围，或在图谱中点选人物和情节线。
- **前文**　稿尾提到有引文记录的人物或物品时，章名上方会提示相关前文。可以查看来源、返回当前章，或点「核对这句」请模型判断是否有矛盾。
- **旁批**　有逐字匹配的引文时，可以跳回原文。遇到刻意安排的误导，可标为「有意为之」并保存，再重新核对。
- **改稿权限**　选区试写由作者确认后采用。章节对话默认预览后自动写入草稿，可在「排版与权限」切换为「仅建议」或「自动应用整批」。全书改动始终需要确认，出现冲突会回滚整批写入。

<details>
<summary>手机上的夜读与全书协作</summary>

在底部切换「内容」和「Agent」，可以边读边整理下一条指令。在「排版与权限」中选择「夜读」即可使用深色稿纸。

<p align="center">
  <img src="docs/screenshots/mobile.png" width="35%" alt="手机夜读模式下的第六章稿纸">
  &nbsp;&nbsp;
  <img src="docs/screenshots/mobile-chat.png" width="35%" alt="手机全书协作对话，已填入追踪未回收伏笔的提问">
</p>

</details>

### 一张稿纸里写了好几章

在「自动」模式下，打开书末已保存的草稿，输入「改一下前五章，每一章 2000 字左右」。Agent 会按原文章名列出每章开头和篇幅。点章名可以核对原文、改标题或补充写作重点。也可以调整范围和字数，或点「细化章纲」让模型补充每章安排。没有清晰章名时，模型可以按原文段落建议分章。

确认后，整张稿纸会拆成独立草稿，只改写选中的章节。原始整稿保留在拆分后首章的修订历史里。「只拆分原文」适合整理目录，有明确章名时无需模型。若要接着写，Agent 会先核对从哪一章开始。

每次可处理 1–10 章。已有连续的独立草稿也能逐章改写。已确认章节请在全书协作中审阅修改。

### 从第十二章接着写五章

在对话里输入「接着第 12 章连写五章，每章 2000 字。让林渡循着雾笛追查沉船，最后一章才听见父亲的声音。」也可以点右上角「连写」。

1. 核对起点、章数和字数。每次可从书末连写 1–10 章，末章为空时可选用这张稿纸。「只建稿纸」会直接建空白章节，不调用模型。
2. 点「生成章纲」，点开任一章修改标题和情节。确认章纲后，Agent 逐章起草、提取变化并核对前文。每章会调用模型多次。
3. 在「任务」查看进度。暂停后可补充要求再继续。手动改稿后先保存，再点「重新核对」。结束任务会保留已写草稿。
4. 打开各章阅读正文，检查摘要、原句和冲突提示，最后点「完成这批」。连写过程中产生的变化只供本次续写参考。整批确认后，已开启自动整理的账户会更新故事档案。

在「世界 → 全书记忆 → 故事档案」选择截至哪一章，查看人物状态、知情与误信、物品转交、事件和伏笔。点来源章节可回到原文。旧稿可按需调用模型补齐档案。原句匹配只能验证引用确实存在，人物动机、谎言和倒叙仍需作者判断。

### 哪些内容会影响后续写作

生成的章节草稿通过审核后，正文与对应的正典更新在同一事务中生效。拒绝的草稿不会写入后续记忆。正典记录人物状态、世界规则、时间线、关系、物品、剧情线和伏笔，可追溯至来源章节。

构思卡片、封面、视角、已采用的文风和作品权限随项目保存与备份。灵感、未采用的推演、大纲草案和未来计划不会自动送入正文生成。匹配当前章节的场景计划会标明尚未发生。点击分析时才会提交选中的样章或改稿示例，文风草稿保存后才会生效。

## 连续性与隔离保证

每个账号有独立的项目、章节、正典、任务、审核包、导入文件和模型配置。

- 正文修订只追加、不覆盖；每条事实保留章节、修订、原文范围和摘录。
- 严重矛盾默认阻止接受；强制接受必须填写理由并写入审计日志。
- 每个生成阶段持久化快照和内容哈希，重启后从最近完成阶段恢复。
- 修改已确认旧章会隔离受影响的后续摘要与正典，记忆重建前暂停继续生成。
- SQLite/FTS5 与 MySQL/ngram 都只索引已接受正文、已确认正典，并同时按用户和项目过滤。
- API Key 由用户自行提供，按 `user_id + provider_id` 存入操作系统凭据库；数据库、日志、任务快照和项目 ZIP 都不保存密钥。

## Windows 本地运行

准备好 Python 3.11、Node.js（含 npm）和 PowerShell。以下命令均在仓库根目录运行。首次安装时，先执行安装脚本。

```powershell
./setup.ps1
```

选择一种登录模式启动服务。默认的**邮箱模式**需要验证邮箱，本地可用 Docker 启动 Mailpit 收信。

```powershell
$env:NOVEL_AUTH_MODE = "email"
docker compose -f deploy/compose.local.yml up -d
./start.ps1
```

如果只想在本机试写，可以用**用户名模式**启动，无需 Docker 或 SMTP。

```powershell
$env:NOVEL_AUTH_MODE = "username"
./start.ps1
```

启动后打开[写作室](http://127.0.0.1:8000)。邮箱模式下请查看 [Mailpit 收件箱](http://127.0.0.1:8025)。本地也提供 [API 文档](http://127.0.0.1:8000/docs)。

邮箱模式下点击邮件中的链接完成验证，用户名模式注册后可直接登录。登录后可以直接写作，需要模型时再[设置连接](#添加模型-provider)。

`setup.ps1` 会在项目根目录创建 `.venv`、安装后端依赖、安装 npm 依赖并构建前端；`start.ps1` 默认只监听 `127.0.0.1:8000`。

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

「免配置体验」使用本地预设范文。要根据自己的灵感生成内容，点「连接模型」，选择服务商并填入自己的 API Key。测试成功后会保存并设为账号默认项。需要自定义协议或为不同任务选择模型时，打开「模型设置」。

使用商汤日日新时，进入「模型设置」新增连接，点击「填入 SenseNova 配置」，再填入自己的密钥。预设模型为 `sensenova-6.9-flash`。Chat Completions 的地址可以填 `https://token.sensenova.cn/v1` 或完整的 `https://token.sensenova.cn/v1/chat/completions`。公网部署仍需将 `token.sensenova.cn` 加入允许列表。

模型设置支持三种协议。若模型支持 JSON Schema，应用会通过最后一列中的字段发送结构要求。

| 协议 | 端点 | 结构化输出字段 |
| --- | --- | --- |
| `chat_completions` | `POST /v1/chat/completions` | `response_format` |
| `responses` | `POST /v1/responses` | `text.format` |
| `anthropic_messages` | `POST /v1/messages` | `output_config.format` |

兼容 OpenAI Chat Completions 的服务请选择 `chat_completions`。Anthropic 表单会自动填入 `https://api.anthropic.com/v1` 和默认 API 版本。Provider 可以配置六个角色模型：剧情规划、正文写作、事实提取、连续性审查、风格审查和定向修订。添加多个 Provider 后必须主动设置账户默认项；每次生成也可以临时选择另一个 Provider。任务一旦创建会冻结 Provider ID、协议、角色映射和配置版本，但永远不冻结密钥。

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

生产部署面向单台应用主机，使用 MySQL 8.4 LTS、固定 HTTPS 域名和专用 Linux 服务账号。仅邮箱模式需要 SMTP。

| 文件 | 用途 |
| --- | --- |
| [deploy/compose.mysql.yml](deploy/compose.mysql.yml) | MySQL 8.4，使用 `utf8mb4_0900_ai_ci` 和 `ngram_token_size=2` |
| [deploy/novel-auto-write.service](deploy/novel-auto-write.service) | systemd 服务 |
| [deploy/Caddyfile](deploy/Caddyfile) | HTTPS 反向代理 |
| [.env.example](.env.example) | 应用环境变量参考 |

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
npm --prefix frontend test
npm --prefix frontend run test:types
```

已安装 Playwright Chromium 时，可用 `npm --prefix frontend run test:e2e` 运行浏览器测试。

CI 分别执行 SQLite 测试和 MySQL 8.4 集成测试。覆盖认证、CSRF、令牌过期/复用、跨租户 404、Provider 默认/临时选择、Anthropic 非流式与 SSE 错误、审核原子性、任务恢复、中文全文检索、备份密钥扫描，并从真实旧版 SQLite 表结构验证内容指纹、owner 外键和原始导入文件迁移。

## 技术栈与边界

- 后端：Python 3.11、FastAPI、SQLAlchemy 2、Alembic、SQLite/FTS5、MySQL 8.4/ngram。
- 前端：React、TypeScript、Vite、TanStack Query。
- 密码：Argon2id；会话：服务端随机令牌、HttpOnly/SameSite Cookie、Origin 与双提交 CSRF 校验。
- 首版只支持 TXT/Markdown，不含小说共享、多人协作、组织空间、多世界线分支、图数据库或分布式任务队列。

模型仍可能出错。接受改动前，请核对来源和审核结果。需要回看旧稿时，可在「校样」中对照历史修订。
