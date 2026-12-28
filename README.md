# AIDailyNewsBoard · AI观察日报

面向个人日常通勤阅读的自托管全球 AI 情报采集、跨期去重合稿、A4 印刷级 PDF 编译与安卓客户端系统。

服务端在自有 Linux 主机上定时拉取国内外公开科技信源与微信公众号全文，按工作日早八点《早报》、晚六点《晚报》（周一早报自动合并跨周末 62 小时动态）编发完整深度报道，同时产出传统 A4 印刷版 `.pdf` 文档与适配手机单手通勤阅读的双层卡片阅读流。

---

## 项目用途

在通用聊天客户端中设置定时搜索任务生成科技日报，长期运行会暴露三处结构性短板：通用搜索引擎对数小时内新发布的快讯存在收录延迟，且无法抓取微信公众号全文；单次对话缺乏持久状态，导致晚报反复搬运当日早报已覆盖的隔夜旧闻；单次上下文同时承担检索、写稿与排版输出，条目一多便在后半段压缩成两三句话的简讯甚至写坏 SVG 图表标签。

本项目将**信源直采、跨期状态库、分维度主编撰稿、确定性矢量制图与印刷排版**拆分为独立运行的自托管流水线，配合直连自有服务器的安卓客户端，供个人在上下班地铁弱网或离线环境下完整掌握时段内的全部实质性 AI 进展。

---

## 功能概览

- **早晚双刊排期与镜像阅读动线**：
  - 周二至周五 `08:00` 出刊《AI观察·早报》（覆盖前日 `18:00` 至当日 `08:00`），周一 `08:00` 自动合并上周五 `18:00` 至周一 `08:00` 共 62 小时跨周末全量情报；按 `头版重磅 → 国际·技术 → 国内·技术 → 国际·金融与商业 → 国内·金融与政策` 顺延。
  - 周一至周五 `18:00` 出刊《AI观察·晚报》（覆盖当日 `08:00` 至 `18:00`）；按 `头版重磅 → 国内·技术 → 国际·技术 → 国内·金融与政策 → 国际·金融与商业` 顺延。
- **全量展开与跨期防重**：不设报道条数上限，不设简讯压缩栏；已发布事件写入 SQLite 历史指纹库，纯翻译搬运稿自动拦截，补充了本土深度实测、新定价或官方回应的实质进展标为「续报」，窗口内首次补齐的早期重要事件标为「补报」。
- **确定性矢量图表与报刊三线表**：报道包含 3 组及以上可横向对比硬数据或清晰时间线时，大模型仅输出结构化 JSON，由后端 Python 矢量引擎确定性渲染《经济学人》/《金融时报》风格内联 SVG 图表或跨页自动重复表头的报刊三线表。
- **双形态无噪音交付**：
  - **A4 印刷级 PDF**：由独立短生命周期子进程调用 `WeasyPrint` + 思源字体编译标准 A4 竖版 PDF（`#FAFBFD` 冷灰白底、`#1E293B` 深蓝灰字、`#C0392B` 朱砂红唯一强调色，无目录页、按钮、超链接与 URL 清单噪音）。
  - **安卓阅读客户端（四大一级导航 + 原生系统交互）**：
    - **读报（抖音式全屏上下磁吸刷报 + 右侧大拇指竖排栏）**：打开即第 1 篇完整深度报道（零列表进出跳转），篇内顺滑纵向阅读多段正文与全宽矢量图表/三线表，滑到底部继续上滑触发阻尼拉动与触觉微振、松手丝滑滑入下一篇（篇首下拉回看上一篇，首篇下拉刷新）；右侧预留专属留白槽放置竖排操作列（剪报 / 源引 / 脉络 / 复制 / 目录与无级跳章滑杆 / `↓` 一键秒跳长文），顶栏仅占单行承载早晚报切换、五大板块频道直达与 PDF 入口。
    - **信源分布**：针对当期生成采编漏斗指标、多源交叉核验合稿率与信源贡献度排行榜，点击任意信源可反向筛选并直达该源在本期贡献的具体报道。
    - **往期报库**：独立历史期刊书架与「我的剪报夹」，内置跨全部历史期数的报道级全文搜索引擎（展示首段摘要并一键空降对应期数的对应报道卡片）。
    - **设置与原生手感**：支持首屏默认视图选择、日间冷灰纸 / 夜间深墨底双主题（联动安卓系统状态栏底色与图标反色，内联 SVG 图表与三线表自动暗色适配）、三档正文字号、边缘侧滑返回逐层消费栈、读报视图跨 Tab 保活、轻触觉微振反馈、一键离线预缓存最近 7 期及三槽位大模型热切换（不含任何 TTS 语音播报与关键词过滤模块）。
- **三槽位模型解耦、弹性半价推理与文风门禁**：
  - 初筛提纯槽、主编撰稿槽与向量槽相互独立，支持在客户端热切换 Google Gemini（当代 `google-genai` Interactions API，自动优先启用 `service_tier="flex"` 官方 5 折弹性推理并在算力繁忙时平滑回退标准通道）、OpenAI 协议接口（含 GPT 系列及 DeepSeek、通义千问等兼容接口）与 Anthropic Claude。
  - 每期报尾出版铭牌（Colophon）精确记录官方 API 返回的 `Input / Output / Thinking` Token 耗量、Flex 半价命中次数与折算账单；成稿入排版前经 `style_guard.py` 质检，自动拦截并打回重写先否定后纠正句式、段尾免责补丁与宏大叙事黑话。

---

## 应用场景与接入条件

| 场景组件 | 覆盖内容 | 运行与接入条件 |
| :--- | :--- | :--- |
| **内置公开信源直采** | 38 个初始全球科技与学术源：IT之家、AIBase、量子位、机器之心、36氪、极客公园、晚点，以及 OpenAI、Anthropic、Google DeepMind、xAI、Mistral、Hugging Face、vLLM、SGLang、llama.cpp、SemiAnalysis、arXiv、TechCrunch、The Verge、Hacker News、Simon Willison 等 | 国内信源始终直连；访问境外信源与境外大模型 API 需部署主机具备相应国际网络连通性，或在 `.env` 的 `OUTBOUND_PROXY_URL` 中配置标准 HTTP 代理地址。 |
| **微信公众号深度源（可选）** | 新智元、硅星人Pro、数字生命卡兹克、夕小瑶科技说、甲子光年、腾讯研究院等公众号全文 | 随 Docker Compose 启动 `wewe-rss` 容器（仅绑定宿主机回环 `127.0.0.1:4000`），首次通过 SSH 本地端口转发扫码登录微信读书账号并添加订阅后，后端每小时自动发现并同步全文。 |
| **安卓客户端** | 支持无域名 `IP:端口` + `Bearer Token` 直连自建服务器读报、查往期、管信源、切模型、下 PDF | Android 7.0（API 23）及以上手机，通过编译生成的 `.apk` 直接安装。 |

---

## 代码目录结构

```text
.
├── AGENTS.md                         # 静态工程规范约束
├── LICENSE                           # MIT 开源许可证
├── .env.example                      # 服务端环境变量与多厂商模型配置模板
├── docs/notes/000-constitution.md    # 架构红线、内存权衡、被否决方案与适用边界记录
├── scripts/
│   └── guard_check.py                # 静态工程门禁（文件行数、模块/函数中文注释、零消音注释、防密钥泄漏）
├── deploy/
│   ├── docker-compose.yml            # 生产容器编排（1~2GB 轻量云主机内存限额保护与回环端口隔离）
│   └── deploy.sh                     # 分阶段实时进度输出、SQLite 保存点备份与健康检查部署脚本
├── backend/                          # Python 3.12+ 后端服务（标准 src-layout）
│   ├── Dockerfile                    # Python + WeasyPrint + 思源 CJK 字体运行镜像
│   ├── pyproject.toml                # 依赖与命令行入口声明
│   ├── src/ai_observer/
│   │   ├── config.py                 # 环境变量与运行时热切换模型配置结构
│   │   ├── models.py                 # 领域数据模型与早/晚报镜像阅读动线定义
│   │   ├── sources_seed.py           # 38 个全球与中国核心 AI 公开科技信源初始种子库
│   │   ├── storage.py                # SQLite (WAL) 持久化层（信源、原文、历史事件指纹、期刊、模型配置）
│   │   ├── collector.py              # 并发采集器、正文提纯与 WeWe-RSS 自动发现
│   │   ├── dedup.py                  # 双语实体特征与向量融合聚类、跨期防重及「续报/补报」判定
│   │   ├── llm_router.py             # Google Interactions (含 Flex 半价回退) / OpenAI / Anthropic 路由器
│   │   ├── style_guard.py            # 反套话与反宏大叙事黑话静态质检及定点打回重写
│   │   ├── editor.py                 # 分维度小批次并发主编成稿流水线
│   │   ├── charts.py                 # 确定性矢量 SVG 条形图/时间线与跨页表头三线表生成器
│   │   ├── pdf_renderer.py           # 独立子进程 WeasyPrint A4 印刷级 PDF 编译引擎
│   │   ├── scheduler.py              # 北京时间定时巡检与早晚双刊调度器
│   │   ├── api.py                    # FastAPI REST 路由与常量时间 Token 鉴权
│   │   └── main.py                   # 服务启动与单次采集/发刊 CLI 入口
│   └── tests/test_e2e_sandbox.py     # 隔离沙箱全链路端到端验收测试
└── mobile/                           # React 19 + TypeScript + Tailwind CSS + Capacitor 7 安卓工程
    ├── capacitor.config.ts           # Android 包名、原生状态栏及 HTTP 通信配置
    ├── build_apk.sh                  # 一键编译前端资源、同步 Capacitor 并打包 APK 脚本
    ├── android/                      # 原生 Android Gradle 工程（含专属朱砂红报头自适应图标）
    └── src/
        ├── App.tsx                   # 读报原地保活、原生状态栏联动、侧滑返回栈与早晚刊互切
        ├── services/                 # REST API 客户端、IndexedDB 离线库与 Capacitor 原生桥接
        └── components/               # 动态早晚报头、导读卡片流、翻牌精读舱、悬浮快速目录与设置面板
```

---

## 快速开始

### 1. 配置环境变量与模型密钥

克隆仓库后复制环境变量模板，生成随机访问保护密钥并填入至少一家大模型 API Key：

```bash
git clone https://github.com/ZeQuanZhang/AIDailyNewsBoard.git
cd AIDailyNewsBoard
cp .env.example .env
# 生成 32 位随机访问密钥供服务端与安卓客户端配对
python3 -c "import secrets; print('APP_API_TOKEN=' + secrets.token_urlsafe(24))"
```

编辑 `.env`：
- 将生成的 `APP_API_TOKEN` 填入对应字段；
- 按需填入 `GEMINI_API_KEY`、`OPENAI_API_KEY`（可配合 `OPENAI_BASE_URL` 接入任意兼容 OpenAI 协议的模型服务）或 `ANTHROPIC_API_KEY`；
- 若服务器位于境外可直接留空 `OUTBOUND_PROXY_URL`；若内网环境访问境外信源或境外模型 API 需经代理转发，将标准 HTTP 代理地址填入 `OUTBOUND_PROXY_URL`。

### 2. 启动服务端并验证健康状态

在装有 Docker 与 Docker Compose 的 Linux 主机上执行部署脚本：

```bash
./deploy/deploy.sh
```

脚本依次执行环境预检、SQLite 数据库快照备份、镜像构建（每 10 秒输出进度）、容器平滑切换与 `/api/health` 健康终验，部署日志写入 `data/deploy_logs/latest.log`。日常可通过只读命令核查运行状态：

```bash
./deploy/deploy.sh --status
```

### 3. （可选）接入微信公众号全文源

`wewe-rss` 容器默认仅绑定宿主机回环地址 `127.0.0.1:4000`，不直接暴露公网。首次添加公众号订阅时，在本地终端建立一条临时 SSH 端口转发隧道：

```bash
ssh -L 4000:127.0.0.1:4000 root@<YOUR_SERVER_IP>
```

浏览器打开 `http://127.0.0.1:4000`，输入 `.env` 中的 `APP_API_TOKEN` 作为授权码，扫码登录微信读书后添加目标科技公众号即可。关闭 SSH 隧道后，后端每小时巡检会自动导入并拉取新文章。

### 4. 手动触发首期试刊

无需等待下一个整点排期，可通过命令行立即触发一轮采集与试刊（或在手机客户端「设置 -> 模型与加印台」一键点击加印）：

```bash
docker exec -it ai-observer-api ai-observer collect
docker exec -it ai-observer-api ai-observer publish --type evening
```

编发完成后，A4 印刷版 PDF 保存在 `data/pdfs/` 目录下。

### 5. 构建并安装安卓客户端

本地开发环境需安装 Node.js 20+、`pnpm`、JDK 21 与 Android SDK Command-line Tools，随后运行：

```bash
./mobile/build_apk.sh
adb install -r mobile/android/app/build/outputs/apk/debug/app-debug.apk
```

打开手机上的 **「AI观察日报」**，进入底部 **「设置」** 标签页，填入 `http://<YOUR_SERVER_IP>:8787` 与 `APP_API_TOKEN` 并点击 **「保存并测试」**，返回 **「读报」** 即可开始刷卡阅读并自动缓存整期离线包。

---

## 本地开发与门禁验证

1. **后端环境与端到端沙箱测试**（macOS 需通过 Homebrew 安装 `pango` 以提供 `WeasyPrint` 排版依赖）：

   ```bash
   cd backend
   uv venv .venv && uv pip install -e ".[dev]"
   pytest tests/test_e2e_sandbox.py -v
   ```

2. **前端与移动端类型检查构建**：

   ```bash
   cd mobile
   pnpm install
   pnpm run build
   ```

3. **静态工程规范门禁**（校验单文件 ≤ 450 行、中文模块与函数注释覆盖、零消音注释及零密钥硬编码）：

   ```bash
   python3 scripts/guard_check.py
   ```

---

## 关键架构取舍

- **小内存主机友好的跨期去重与排版**：放弃在服务端常驻 1.5GB 级本地 PyTorch 向量模型与无头浏览器（Chromium），采用「双语带版本号实体特征指纹 + 可选云端 Embedding API」完成跨期聚类，并通过独立短生命周期子进程运行 `WeasyPrint` 编译 PDF（编译退出后立即向操作系统 100% 归还 Cairo/Pango 内存），整套容器在 1~2GB 内存主机上日常驻留不足 220MB。
- **分维度小批次成稿防偷懒**：将单期数十至上百个独立事件簇按版面拆分为最多 5 簇一批并发调用主编模型，彻底消除大模型单次超长输出在后半段压缩字数的通病。

详细的架构红线与被否决方案记录见 [docs/notes/000-constitution.md](docs/notes/000-constitution.md)。

---

## 合规说明与开源协议

本项目仅提供个人自托管（Self-Hosted）的 RSS 聚合与文档排版软件源码，不提供任何托管新闻内容、公共 API 或网络代理服务。使用者在自行部署时须配置自有模型凭据，合理控制抓取频率，并遵守各目标信源站点的 `robots.txt` 协议与服务条款。

本项目基于 [MIT License](LICENSE) 开源。
