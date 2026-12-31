<div align="center">
  <img src="docs/assets/app-icon.png" alt="AI观察日报图标" width="76" height="76" />
  <h1>AIDailyNewsBoard · AI观察日报</h1>
  <p>面向个人日常通勤阅读的自托管全球 AI 情报采集、跨期去重合稿、分级主编编撰与安卓信封流阅读客户端系统。</p>
</div>

服务端在自有 Linux 主机上定时直采国内外公开科技信源、开源仓库动态与微信公众号全文，按工作日早八点《早报》、晚六点《晚报》（周一早报自动合并跨周末 62 小时动态）编发完整深度报道；安卓客户端默认呈现**按含金量全局降序的纯未读报刊信封流**，任意位置上下轻滑即可快速略过不感兴趣的话题，轻点信封即飞出展开全屏无遮挡精读页，同时服务端支持可选生成传统 A4 印刷级 `.pdf` 存档。

---

## 界面预览

| 纯未读信封速览流 | 拆封全宽精读与三线表 | 夜间深墨与矢量图表 | 当期采编漏斗与信源分布 |
| :---: | :---: | :---: | :---: |
| <img src="docs/assets/01-envelope-feed.png" alt="纯未读信封速览流" width="200" /> | <img src="docs/assets/02-unfolded-table.png" alt="拆封全宽精读与三线表" width="200" /> | <img src="docs/assets/03-dark-vector-chart.png" alt="夜间深墨与矢量图表" width="200" /> | <img src="docs/assets/04-source-analytics.png" alt="当期采编漏斗与信源分布" width="200" /> |
| 任意处上下轻滑切封，已读自动退场 | 轻点信封飞出展开，全宽无遮挡排版 | 暗色主题自动重映射内联 SVG 与回顶钮 | 透明统计候选原文、成稿数与各源占比 |

---

## 项目用途

在通用聊天客户端中设置定时搜索任务生成科技日报，长期运行会暴露三处结构性短板：通用搜索引擎对数小时内新发布的快讯存在收录延迟，且无法抓取微信公众号全文；单次对话缺乏持久状态，导致晚报反复搬运当日早报已覆盖的隔夜旧闻；单次上下文同时承担检索、写稿与制图输出，条目一多便在后半段压缩成两三句话的简讯甚至写坏 SVG 图表标签。

本项目将**信源直采、跨期指纹状态库、分级小批次主编撰稿与确定性矢量制图**拆分为独立运行的自托管流水线，配合直连自有服务器的安卓客户端，供个人在上下班地铁弱网或离线环境下高效筛读时段内的全部实质性 AI 进展。

---

## 功能概览

- **早晚双刊排期与高频噪音治理**：
  - 周二至周五 `08:00` 出刊《AI观察·早报》（覆盖前日 `18:00` 至当日 `08:00`），周一 `08:00` 自动合并上周五 `18:00` 至周一 `08:00` 共 62 小时跨周末全量情报；周一至周五 `18:00` 出刊《AI观察·晚报》（覆盖当日 `08:00` 至 `18:00`）。
  - **跨期防重与高频 Release 合簇**：已发布事件写入 SQLite 历史库，纯翻译搬运稿自动拦截，补充了本土实测、新定价或官方回应的进展标为「续报」，窗口内首次补齐的早期重要事件标为「补报」；同一开源仓库（如 `llama.cpp`）单窗口内的多条滚动 Release 自动合并为 1 篇工程汇总并下沉至尾区，杜绝刷屏。
- **抖音式纯未读信封流 + 点击飞出拆封精读（安卓客户端）**：
  - **全局含金量排序与极简顶栏**：单行顶栏默认进入「精选」（打破板块切割，综合重要度评分、多源覆盖度、硬数据图表及信源穿插打散全局降序），右侧保留四大板块按需筛选与 `未读 / 已读` 队列一键切换。
  - **任意位置秒划跳读 & 点击飞出精读**：刷报页默认严格仅展示**未读信封**（含几何折口、朱砂红 ✦ 封蜡、衬线大标题、50–85 字精炼导语与预计阅读时长），屏幕任意位置上下轻滑即可 120fps 跟手切封，无需滑到文末即可一划跳过；碰到感兴趣的话题轻点信封，以 GPU 弹性动画飞出展开全宽无遮挡精读页（支持小米/安卓边缘侧滑返回，收起瞬间自动将已读信封移出未读队列，不再干扰后续找新信息）。
  - **双场景一键回顶与完整辅助视图**：信封流划过首封后右侧拇指栏自动浮现「⤒ 顶部」，长文下滑阅读超过首屏后右下角自动浮现回顶悬浮钮；底部四栏覆盖**读报、当期信源分布漏斗、往期全文检索与剪报夹、应用与总编设置**（支持日夜纸媒双主题联动原生状态栏、三档字号与最近 7 期离线预缓存，不含任何 TTS 语音播报与关键词过滤模块）。
- **确定性矢量图表与可选 A4 印刷级 PDF**：
  - 报道包含 3 组及以上可横向对比硬数据或清晰时间线时，大模型仅输出结构化数据 JSON，由后端 Python 矢量引擎确定性渲染《经济学人》/《金融时报》风格内联 SVG 图表或报刊三线表（暗色主题下自动反色适配，支持点击全屏宽幅检视）。
  - 服务端可通过 `ENABLE_PDF_RENDER` 开关按需在独立短生命周期子进程中调用 `WeasyPrint` + 思源字体产出零网页噪音的标准 A4 印刷级 PDF（纯手机阅读场景可关闭以节省主机 CPU 与磁盘）。
- **三大通用协议兼容、分级主编省流与文风门禁**：
  - 初筛提纯槽、主编撰稿槽与可选向量槽相互独立，原生支持 **Google Gemini**（`google-genai` Interactions API）、**OpenAI 通用兼容协议**（通吃官方 GPT 及 DeepSeek、阿里百炼千问、Kimi、智谱、火山引擎、硅基流动、本地 OneAPI / vLLM / Ollama 网关）与 **Anthropic Claude 协议**，可在手机端直接填 `Base URL`、`Model` 与 `API Key` 热切换，国内 API 域名与本地网段自动绕开海外代理直连。
  - **分级主编调度 + Flex 5 折弹性推理**：Google 通道下头版维持旗舰高思考深度、重磅高分稿自动降思考档位保文笔、常规单源资讯自动路由至高命中 Flex 半价的轻量模型，整体 Token 账单降低约 75%；每期出版铭牌精确记录 `Input / Output / Thinking` Token 与折算费用，成稿前经 `style_guard.py` 静态拦截先否定后纠正句式、段尾免责补丁与宏大叙事黑话。

---

## 应用场景与接入条件

| 场景组件 | 覆盖内容 | 运行与接入条件 |
| :--- | :--- | :--- |
| **内置公开信源直采** | 38 个初始全球科技与学术源：IT之家、AIBase、量子位、机器之心、36氪、极客公园、晚点，以及 OpenAI、Anthropic、Google DeepMind、xAI、Mistral、Hugging Face、vLLM、SGLang、llama.cpp、SemiAnalysis、arXiv、TechCrunch、The Verge、Hacker News、Simon Willison 等 | 国内信源与国内大模型 API 始终直连；访问境外信源与境外大模型 API 需部署主机具备国际网络连通性，或在 `.env` 的 `OUTBOUND_PROXY_URL` 中填入标准 HTTP/SOCKS 代理地址。 |
| **微信公众号深度源（可选）** | 新智元、硅星人Pro、数字生命卡兹克、夕小瑶科技说、甲子光年、腾讯研究院等公众号全文 | 随 Docker Compose 启动 `wewe-rss` 容器（仅绑定宿主机回环 `127.0.0.1:4000`），首次通过 SSH 本地端口转发扫码登录微信读书账号并添加订阅后，后端每小时自动发现并同步全文。 |
| **安卓客户端** | 支持无域名 `IP:端口` + `Bearer Token` 直连自建服务器刷信封读报、看信源分布、检索往期、管信源、热切模型 | Android 7.0（API 23）及以上手机，通过编译生成的 `.apk` 直接安装。 |

---

## 代码目录结构

```text
.
├── AGENTS.md                         # 静态工程规范约束
├── LICENSE                           # MIT 开源许可证
├── .env.example                      # 服务端环境变量与三大模型协议配置模板
├── docs/
│   ├── assets/                       # 应用图标与移动端真实运行界面截图
│   └── notes/000-constitution.md     # 架构红线、内存权衡、被否决方案与适用边界记录
├── scripts/
│   └── guard_check.py                # 静态工程门禁（单文件 <=450 行、中文模块/函数注释、零消音注释、防密钥泄漏）
├── deploy/
│   ├── docker-compose.yml            # 生产容器编排（1~2GB 轻量云主机内存限额保护与回环端口隔离）
│   └── deploy.sh                     # 分阶段实时进度输出、SQLite 保存点备份与健康检查部署脚本
├── backend/                          # Python 3.11+ 后端服务（标准 src-layout）
│   ├── Dockerfile                    # 依赖层缓存优化的 Python + WeasyPrint + 思源 CJK 字体运行镜像
│   ├── pyproject.toml                # 依赖与命令行入口声明
│   ├── src/ai_observer/
│   │   ├── config.py                 # 环境变量、PDF 渲染开关与运行时热切换模型配置结构
│   │   ├── models.py                 # 领域数据模型（含信封导语 brief、重要度分值与出版铭牌）
│   │   ├── sources_seed.py           # 38 个全球与中国核心 AI 公开科技信源初始种子库
│   │   ├── storage.py                # SQLite (WAL) 持久化层与本地零 LLM 消耗的跨期事件脉络检索
│   │   ├── collector.py              # 并发采集器、网页真实发布日期提取与列表/标签页过滤
│   │   ├── dedup.py                  # 双语实体特征与向量融合聚类、同仓库 Release 合簇及跨期防重
│   │   ├── llm_router.py             # Google (Flex 半价+分级主编) / OpenAI 兼容协议 / Claude 协议路由器
│   │   ├── style_guard.py            # 反套话与反宏大叙事黑话静态质检及轻量打回重写
│   │   ├── editor.py                 # 按重磅层级分块并发的主编成稿流水线
│   │   ├── charts.py                 # 确定性矢量 SVG 条形图/时间线与报刊三线表生成器
│   │   ├── pdf_renderer.py           # 独立子进程 WeasyPrint A4 印刷级 PDF 编译引擎
│   │   ├── scheduler.py              # 北京时间定时巡检与早晚双刊调度器
│   │   ├── api.py                    # FastAPI REST 路由（含 GZip 压缩与常量时间 Token 鉴权）
│   │   └── main.py                   # 服务启动与单次采集/发刊 CLI 入口
│   └── tests/test_e2e_sandbox.py     # 隔离沙箱全链路端到端验收测试
└── mobile/                           # React 19 + TypeScript + Tailwind CSS + Capacitor 7 安卓工程
    ├── capacitor.config.ts           # Android 包名、原生状态栏及明文自托管通信配置
    ├── build_apk.sh                  # 一键编译前端资源、同步 Capacitor 并打包 APK 脚本
    ├── android/                      # 原生 Android Gradle 工程（含几何 AI 星芒报头自适应图标与启动屏）
    └── src/
        ├── App.tsx                   # 读报舞台保活、未读进度计算、原生状态栏联动与边缘侧滑返回栈
        ├── utils/storyRanking.ts     # 含金量全局排序、信源打散与信封导语智能提取
        ├── services/                 # REST API 客户端、IndexedDB 离线库与 Capacitor 原生桥接
        └── components/               # 极简频道顶栏、三屏 GPU 信封流、信封封面、飞出精读信纸、右侧操作列与设置台
```

---

## 快速开始

### 1. 配置环境变量与模型密钥

克隆仓库后复制环境变量模板，生成随机访问保护密钥并填入任意一家支持协议的模型 API Key：

```bash
git clone https://github.com/ZeQuanZhang/AIDailyNewsBoard.git
cd AIDailyNewsBoard
cp .env.example .env
# 生成 32 位随机访问密钥供服务端与安卓客户端配对
python3 -c "import secrets; print('APP_API_TOKEN=' + secrets.token_urlsafe(24))"
```

编辑 `.env`：
- 将生成的 `APP_API_TOKEN` 填入对应字段；
- 按需配置 Google Gemini（`GEMINI_API_KEY`）、OpenAI 兼容协议（`OPENAI_API_KEY` + `OPENAI_BASE_URL`，如 DeepSeek `https://api.deepseek.com/v1`）或 Anthropic Claude（`ANTHROPIC_API_KEY`）；
- 若服务器位于境外或仅使用国内模型拉取国内信源可留空 `OUTBOUND_PROXY_URL`；若主机访问境外信源或境外模型 API 需要代理转发，将标准 HTTP/SOCKS 代理地址填入 `OUTBOUND_PROXY_URL`；
- 纯手机端阅读可将 `ENABLE_PDF_RENDER=false` 以跳过服务端 PDF 渲染。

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

### 5. 构建并安装安卓客户端

本地开发环境需安装 Node.js 20+、`pnpm`、JDK 21 与 Android SDK Command-line Tools，随后运行：

```bash
./mobile/build_apk.sh
adb install -r mobile/android/app/build/outputs/apk/debug/app-debug.apk
```

打开手机上的 **「AI观察日报」**，进入底部 **「设置」** 标签页，填入 `http://<YOUR_SERVER_IP>:8787` 与 `APP_API_TOKEN` 并点击 **「保存并测试」**，返回 **「读报」** 即可体验上下滑信封速览、轻点飞出全文精读与整期自动离线缓存。

---

## 本地开发与门禁验证

1. **后端环境与端到端沙箱测试**（macOS 本地运行需通过 Homebrew 安装 `pango` 以提供 `WeasyPrint` 依赖）：

   ```bash
   cd backend
   uv venv .venv && uv pip install -e .
   .venv/bin/python tests/test_e2e_sandbox.py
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

```mermaid
flowchart TD
    S["38+ 公开科技 RSS / 官网列表 / GitHub Release / WeWe-RSS"] --> C["并发采集与网页真实发布日期提取"]
    C --> E["轻量初筛槽提纯事实卡片与重要度评分"]
    E --> D["双语实体指纹 + 可选云端向量跨期防重 / 同仓库 Release 合簇"]
    D --> W1["头版与高分多源簇 → 旗舰主编深写"]
    D --> W2["常规单源簇 → 轻量模型高并发成稿"]
    W1 & W2 --> G["反套话文风质检 + 确定性矢量 SVG / 三线表渲染"]
    G --> A["SQLite 报库 → 安卓纯未读信封流 & 可选子进程 A4 PDF"]
```

- **小内存主机友好的跨期去重与脉络追踪**：放弃在服务端常驻 1.5GB 级本地 PyTorch 向量模型与无头浏览器（Chromium），采用「双语带版本号实体特征指纹 + 可选云端 Embedding API」完成跨期聚类，事件历史脉络直接基于本地 SQLite 标题与实体词边界检索生成（零额外大模型调用），整套容器在 1~2GB 内存主机上日常驻留不足 220MB。
- **分级主编小批次成稿（兼顾深度与成本）**：按版面与重磅等级将独立事件簇拆分为最多 5 簇一批并发调用主编槽位，既根治大模型单次超长输出后半段压缩偷懒的问题，又让常规单源资讯自动走低成本高并发模型，仅对头版与高分多源事件投入旗舰推理预算。

详细的架构红线与被否决方案记录见 [docs/notes/000-constitution.md](docs/notes/000-constitution.md)。

---

## 合规说明与开源协议

本项目仅提供个人自托管（Self-Hosted）的公开资讯聚合与排版阅读软件源码，不提供任何托管新闻内容、公共 API 或网络代理服务。使用者在自行部署时须配置自有模型凭据，合理控制抓取频率，并遵守各目标信源站点的 `robots.txt` 协议与服务条款。

本项目基于 [MIT License](LICENSE) 开源。
