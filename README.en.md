# Zhanghui · 章回

[简体中文](README.md) · **English** | [Quick start](#running-locally-on-windows) · [Models](#adding-a-model-provider) · [Deploy](#linux-production-deployment)

**Zhanghui is a self-hosted writing studio for long-form fiction.** Draft a chapter, map out scenes, and keep track of who knows what. If a clue in chapter six feels too obvious, jump back to the passage in chapter four and check what the reader actually saw.

![The writing desk for The Lighthouse in the Fog, with a chapter list on the left, the manuscript in the center, and the Agent panel on the right](docs/screenshots/writing.png)

## Using the writing desk

The interface is in Chinese. On the bookshelf, enter an idea under **从一句灵感开始** and select **试写开头** to try an opening. Use **换个写法** for another take. You can switch between the two versions and edit the text. Only **采用这个开头** creates the book and saves the first chapter as a draft. To explore without a model, select **免配置体验** for two prewritten samples.

Select **自己写** for a blank page, **当作正文写** to use your own text as the opening, or **导入旧稿** to bring in a TXT or Markdown file. Selecting a file creates a book named after the file. Review the chapter breaks and confirm to import the text. Click the cover above the chapter list to rename the book, change the cover design, or upload an image.

Select **继续写** to preview the next passage, or select text and use **改一改** to revise just that passage. Use **采用这版** to apply a suggestion. Open **创作工具** for the other workspaces. Next time, select **继续创作** on the bookshelf to resume your last chapter. The browser remembers your chapter, cursor position, typography, and panel widths for each book and account.

| Workspace | What you can do |
| --- | --- |
| Writing · 写作 | Rename a chapter with the pencil icon, select a passage to try a rewrite, or check its logic. Edit a suggestion and choose **采用这版** to apply it. You can undo it until your next edit. Press `F9` for focus mode. |
| Planning · 构思 | Arrange scenes by chapter and storyline. Collect visual references, outline the book, and turn a what-if scenario into a scene plan. |
| World · 世界 | Keep character profiles, places, objects, and rules together. Review established facts and entries that need another look. |
| Threads · 脉络 | Move the chapter slider to compare events with what characters and readers know. Follow relationships as they change over time. |
| Proofs · 校样 | Compare revisions, restore an earlier version as a new draft, review book-wide changes, or export a project ZIP. |

### Following a clue through the novel

In the sample novel *The Lighthouse in the Fog*, Lin Du receives a letter with no stamp. He recognizes his father's handwriting. The last stroke of 渡, the second character in his name, curls like a fish's tail. A paragraph later, the reader learns that his father died seven years ago.

| Planning the payoff | Tracking who knows what |
| --- | --- |
| [![The scene board for chapters five through ten. The handwriting clue appears in chapter six and pays off in chapter ten.](docs/screenshots/planning.png)](docs/screenshots/planning.png) | [![The chapter six timeline separates what happened, what Lin Du knows, what readers know, and what the author is holding back.](docs/screenshots/threads.png)](docs/screenshots/threads.png) |
| Plant the handwriting clue in chapter six. Pay it off in chapter ten with the bubbles his father drew beside the fish's tail. Dragging a card reschedules the scene after confirmation and leaves the manuscript intact. | Set the slider to chapter six. Lin Du recognizes the handwriting, the reader has just learned of his father's death, and the mailing date is still a secret. Follow the source link under an entry to revisit the passage. |

### Writing with the Agent

The right panel holds **Chat (对话)**, **Notes (旁批)**, **References (资料)**, and **Tasks (任务)**. Select **连接模型** to connect a model in place, or [manage providers in Settings](#adding-a-model-provider).

- **Chat.** The Agent infers the scope from your request by default. To set it yourself, select **本章** (this chapter) or **全书** (whole book). You can also select a character or plot thread on the story graph.
- **Earlier passages (前文)** appear above the chapter title when the latest text mentions a recorded subject with a source quotation. Jump to the source and back, or select **核对这句** to ask the model to check the sentence.
- **Notes.** Follow an exact quotation back to the manuscript. If an apparent inconsistency is deliberate, mark it **有意为之**, save it, and run the check again.
- **Edits.** Rewrites of selected text require your approval. Chapter chat previews changes and then applies them to the draft by default. In **排版与权限**, choose **仅建议** for suggestions only or **自动应用整批** to apply a batch immediately. Book-wide edits always require approval. A conflict rolls back the entire batch.

<details>
<summary>Night mode and book-wide chat on a phone</summary>

Switch between **内容** and **Agent** at the bottom of the screen. Open **排版与权限** and select **夜读** for night mode.

<p align="center">
  <img src="docs/screenshots/mobile.png" width="35%" alt="Chapter six in the mobile editor with night mode enabled">
  &nbsp;&nbsp;
  <img src="docs/screenshots/mobile-chat.png" width="35%" alt="A draft prompt asking the Agent to find unresolved clues throughout the book">
</p>

</details>

### When one sheet contains several chapters

Open the saved draft at the end of the book in **自动** (Auto) mode. Try “改一下前五章，每一章 2000 字左右” to revise the first five chapters at about 2,000 Chinese characters each. The preview lists the opening lines and length of each chapter. Select a title to edit it or add a direction. Adjust the range and length, or use **细化章纲** to ask the model for chapter outlines. When headings are missing, the model can suggest breaks between existing paragraphs.

After approval, the whole sheet is split into drafts and only the selected chapters are rewritten. The original sheet stays in the first chapter’s revision history. Use **只拆分原文** to organize the manuscript without rewriting it. Explicit headings can be split without calling a model. When continuing the story, check the starting point before drafting.

Each plan covers 1–10 chapters. Consecutive draft sheets can also be revised in place. For confirmed chapters, review changes in the book-wide collaboration view.

### Drafting several chapters together

Select **连写** in the Agent panel or type “接着第 12 章连写五章，每章 2000 字” to draft five chapters after Chapter 12 with a target of 2,000 Chinese characters per chapter.

1. Check the range and length. Each task can append 1–10 chapters or start on a blank final sheet. **只建稿纸** creates empty chapters without a model call.
2. Select **生成章纲** and click any chapter to edit its title and outline. Approve the plan to start drafting. Writing, extracting changes and checking continuity require several model calls per chapter.
3. Track progress under **任务**. Pause to add instructions. If you edit a draft, save it and choose **重新核对** to check your version. Ending the task keeps the drafts.
4. Inspect the chapters, quoted passages and issues before selecting **完成这批**. The task uses provisional notes across drafts. Approving the batch updates the story archive when automatic memory is enabled.

Open **世界 → 全书记忆 → 故事档案** to inspect what was known by the end of a chapter. Compare beliefs, character knowledge, possession, events and plot threads. Select a source to find the passage. You can request a model pass over older chapters missing archive entries. An exact quotation verifies the source text. The author still needs to judge intent, deception and flashbacks.

### What carries over into future chapters

Accepting a generated chapter commits its prose and changes to story canon in one transaction. Rejected drafts stay out of future memory. Canon covers character states, world rules, timelines, relationships, items, plot threads, and foreshadowing. Each fact links back to its source.

Project backups include planning cards, the cover, viewpoints, saved style guidance, and editing permissions. Ideas, speculative branches, outline drafts, and future plans stay out of automatic prose generation. The model receives relevant scene plans marked as events that have yet to happen. Style analysis sends the selected samples or edits only when you request it. Save the resulting style guide to apply it.

## Continuity and Isolation Guarantees

Each account has its own projects, chapters, canon, tasks, review packages, imported files, and model settings.

- Prose revisions are append-only and never overwritten. Every fact retains its source chapter, revision, text range, and excerpt.
- Severe contradictions block acceptance by default. Forced acceptance requires a reason and creates an audit log entry.
- Every generation stage persists a snapshot and content hash. After a restart, processing resumes from the most recently completed stage.
- Editing an earlier confirmed chapter quarantines affected later summaries and canon. Further generation pauses until memory is rebuilt.
- Both SQLite/FTS5 and MySQL/ngram index only accepted prose and confirmed canon, with filtering by both user and project.
- Users supply their own API keys. Keys are stored in the operating system credential store under `user_id + provider_id`, never in the database, logs, task snapshots, or project ZIP archives.

## Running Locally on Windows

Install Python 3.11, Node.js with npm, and PowerShell. Run these commands from the repository root. Run the setup script once to create `.venv`, install the Python and npm dependencies, and build the frontend.

```powershell
./setup.ps1
```

Choose one sign-in mode for the service. The default **email mode** requires verification. For local testing, use Docker to start Mailpit and receive verification messages.

```powershell
$env:NOVEL_AUTH_MODE = "email"
docker compose -f deploy/compose.local.yml up -d
./start.ps1
```

For a local trial, **username mode** lets you register with a username and password. It requires neither Docker nor SMTP.

```powershell
$env:NOVEL_AUTH_MODE = "username"
./start.ps1
```

Open the [writing studio](http://127.0.0.1:8000) and register. In email mode, follow the verification link in the [Mailpit inbox](http://127.0.0.1:8025). In username mode, you can sign in immediately. You can start writing immediately and [connect a model](#adding-a-model-provider) when needed. The server binds to `127.0.0.1:8000` by default and serves [API documentation](http://127.0.0.1:8000/docs).

`NOVEL_AUTH_MODE` accepts `email` (the default) or `username`. One setting applies to the entire instance. Choose it before deployment. Changing the setting switches the login form and leaves existing accounts unchanged, which can prevent their owners from signing in.

Usernames undergo NFKC normalization, trimming, and case normalization. They must contain 3–64 characters and may include letters from scripts such as Chinese, digits, and interior `.`, `_`, or `-` characters. For example, `Writer_01` and `writer_01` identify the same account.

Username mode does not collect email addresses and therefore has no email-based password recovery. Users should keep their passwords safe. Logged-in users can still change their password and revoke sessions on other devices in Account & Security (账号与安全).

If PowerShell blocks the scripts, you can run each with a process-specific execution policy.

```powershell
powershell -ExecutionPolicy Bypass -File ./setup.ps1
powershell -ExecutionPolicy Bypass -File ./start.ps1
```

To use email mode without Docker, configure SMTP before starting the server.

```powershell
$env:NOVEL_SMTP_HOST = "smtp.example.com"
$env:NOVEL_SMTP_PORT = "587"
$env:NOVEL_SMTP_USERNAME = "novel@example.com"
$env:NOVEL_SMTP_PASSWORD = "your-app-password"
$env:NOVEL_SMTP_USE_TLS = "1"
$env:NOVEL_SMTP_FROM = "novel@example.com"
./start.ps1
```

## Claiming Projects from an Earlier Version

During an upgrade, the application assigns existing projects to `legacy_owner`, an account that cannot sign in. A local administrator must transfer the projects to the intended owner. Run the command for your sign-in mode under the original service account so it can access the same OS credential store.

```powershell
# For email mode, verify the target account’s email address first.
$env:PYTHONPATH = "backend"
./.venv/Scripts/python.exe -m app.cli claim-legacy --email "owner@example.com"

# For username mode, register the target account first.
./.venv/Scripts/python.exe -m app.cli claim-legacy --username "owner_name"
```

The command preserves the original projects, chapters, revisions, canon, and content hashes. It moves imported files into `uploads/<user_id>/<project_id>/` and atomically renames legacy credentials from `provider_id` to `user_id:provider_id`. SQLite creates a consistent snapshot before migration.

## Adding a Model Provider

The sample openings are stored locally. To generate prose from your own idea, select **连接模型**, choose a provider, and enter your API key. A successful test saves the connection and sets it as your account default. Open **模型设置** (Model Settings) for more protocols and role-specific models.

For SenseNova, choose **填入 SenseNova 配置** to prefill `sensenova-6.9-flash`. You can enter `https://token.sensenova.cn/v1` or the full `https://token.sensenova.cn/v1/chat/completions` endpoint. For public deployments, add `token.sensenova.cn` to `NOVEL_ALLOWED_PROVIDER_HOSTS`.

The provider settings support three protocols. For models with JSON Schema support, the last column shows where the application sends the schema.

| Protocol | Endpoint | Structured output |
| --- | --- | --- |
| `chat_completions` | `POST /v1/chat/completions` | `response_format` |
| `responses` | `POST /v1/responses` | `text.format` |
| `anthropic_messages` | `POST /v1/messages` | `output_config.format` |

Use the `chat_completions` protocol for an OpenAI-compatible Chat Completions endpoint. The Anthropic form prefills `https://api.anthropic.com/v1` and the default API version. A provider can use separate models for plot planning, prose writing, fact extraction, continuity review, style review, and targeted revision. You can override the default provider for an individual task. Each task records the provider ID, protocol, role mapping, and configuration version at creation time. API keys stay in the credential store.

Public deployment mode allows only `api.openai.com` and `api.anthropic.com` by default. Administrators must add custom gateways to `NOVEL_ALLOWED_PROVIDER_HOSTS`. Production mode rejects loopback and private network addresses, redirects, and DNS rebinding.

## Data and Backups

While editing, the current browser stores a local draft isolated by account, novel, and chapter. When you reopen the writing page, you can compare it with the server text and restore or merge it. Revision conflicts never automatically overwrite server content. The local copy is removed once its corresponding content is successfully saved. Logging out preserves unsaved local copies so the same account can recover them after logging in again. Local copies are not included in project ZIP archives and are deleted when you clear the browser's site data.

The chapter directory uses `GET /api/projects/{id}/chapters?include_content=false` to retrieve only chapter metadata and word counts. Prose is fetched on demand through `GET /api/chapters/{id}`. Existing calls that omit `include_content` still return the current prose. Revision history supports `offset` and `limit` pagination, with a default limit of 100 and a maximum of 200, ordered by revision number ascending. Saving a draft leaves the full-text index alone. Confirming a chapter, updating canon, or invalidating memory after an earlier edit refreshes only affected entries. Startup still runs a full index repair.

```text
data/
├─ novel.sqlite3
├─ backups/                     # Snapshots before migration or review acceptance
└─ uploads/
   └─ <user_id>/<project_id>/   # Original imports isolated by tenant
```

Project ZIP archives contain prose, revision history, canon, timelines, plot threads, review packages, and original imported files, but no providers or API keys. SQLite creates consistent database snapshots before migrations and review acceptance. MySQL deployments create a project ZIP before review acceptance. Before infrastructure migrations, use `deploy/backup-before-migrate.sh`, which runs `mysqldump --single-transaction`. Backup files are readable only by the service account by default.

## Linux Production Deployment

The production target is a single application host, MySQL 8.4 LTS, a fixed HTTPS domain, and a dedicated Linux service account. Only email mode requires standard SMTP. The repository includes the following examples.

| File | Purpose |
| --- | --- |
| [deploy/compose.mysql.yml](deploy/compose.mysql.yml) | MySQL 8.4 with `utf8mb4_0900_ai_ci` and `ngram_token_size=2` |
| [deploy/novel-auto-write.service](deploy/novel-auto-write.service) | systemd service |
| [deploy/Caddyfile](deploy/Caddyfile) | HTTPS reverse proxy |
| [.env.example](.env.example) | Application environment variables |

Production requires `NOVEL_ENV=production`, either `NOVEL_AUTH_MODE=email` or `NOVEL_AUTH_MODE=username`, a public HTTPS URL, trusted hosts, exact CORS origins, and secure cookies. Configure SMTP for email mode. Username mode runs without a mail service. The Linux credential store uses Secret Service. The application must run under a dedicated account with an available DBus/Secret Service session. The current release supports one application host. Scaling out would require moving credentials to an external secrets manager.

MySQL enables four background task workers by default. Different novels can call models and persist results concurrently, while tasks for the same novel always run serially in creation order to prevent prose, graph, and summary updates from overwriting one another. Set `NOVEL_JOB_WORKERS` to a value from 1 to 32 to adjust concurrency. Lower the value when model APIs impose rate limits. The default database pool settings are `NOVEL_DB_POOL_SIZE=10` and `NOVEL_DB_MAX_OVERFLOW=20`. When increasing worker concurrency, reserve at least four additional connections for web requests and SSE. Keep SQLite at one worker.

Run database migrations from the repository root.

```bash
export PYTHONPATH=backend
.venv/bin/python -m app.cli migrate
```

## Testing

```powershell
./.venv/Scripts/python.exe -m pytest -q
./.venv/Scripts/python.exe -m ruff check backend
npm --prefix frontend run build
npm --prefix frontend test
npm --prefix frontend run test:types
```

If Playwright Chromium is installed, run `npm --prefix frontend run test:e2e` to exercise the browser workflows.

CI runs SQLite tests and MySQL 8.4 integration tests separately. Coverage includes authentication, CSRF, token expiration and reuse, cross-tenant 404 responses, default and per-task provider selection, Anthropic non-streaming and SSE errors, atomic review acceptance, task recovery, Chinese full-text search, and backup scans for leaked keys. Tests also use real legacy SQLite schemas to verify content fingerprints, owner foreign keys, and migration of original imported files.

## Technology Stack and Scope

| Layer | Components |
| --- | --- |
| Backend | Python 3.11, FastAPI, SQLAlchemy 2, Alembic |
| Storage and search | SQLite with FTS5 or MySQL 8.4 with ngram |
| Frontend | React, TypeScript, Vite, TanStack Query |
| Authentication | Argon2id, server-side session tokens, HttpOnly and SameSite cookies, Origin checks, and double-submit CSRF validation |

You can import TXT and Markdown manuscripts. It does not include book sharing, real-time collaboration, organization workspaces, branching story worlds, a graph database, or a distributed task queue.

Models can make mistakes. Check the source passages and review findings before accepting a change. You can compare earlier versions in **校样** (Proofs).
