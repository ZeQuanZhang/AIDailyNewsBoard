<div align="center">
  <img src="docs/assets/app-icon.png" alt="AI观察日报图标" width="72" height="72" />
  <h1>AIDailyNewsBoard · AI观察日报</h1>
  <p>跑在自有Linux小主机上的全球AI情报早晚报采集、去重合稿与安卓读报客户端</p>
  <p>
    <a href="https://github.com/ZeQuanZhang/AIDailyNewsBoard/releases/latest">下载安卓APK</a> ·
    <a href="#快速上手">服务端部署</a> ·
    <a href="docs/notes/000-constitution.md">架构决策记录</a> ·
    <a href="SECURITY.md">安全基线</a> ·
    <a href="#免责声明">免责声明</a> ·
    <a href="LICENSE">MIT协议</a> ·
    <a href="https://linux.do">LINUX DO社区</a>
  </p>
</div>

---

平时用通用聊天软件设个定时任务搜AI新闻，跑几天就会遇到几个绕不开的毛病：搜索引擎对几小时内刚发的快讯收录滞后，没法直接拉取自建RSS订阅源，到了晚报又会把当天早报已经写过的隔夜国际新闻翻出来炒冷饭，而且单次对话既要搜又要写还要画图，条数一多后半段就会偷懒缩成两三句话的简讯。这个项目把公开信源直采、SQLite跨期状态库、分级小批次写稿和Python矢量制图拆成一套自托管后台，再配一个直连自家服务器的安卓客户端，方便上下班路上单手刷报。

## 手机端读报与编务界面

后台按北京时间排期，周二到周五早8点发早报（覆盖前一天18点到当天8点），周一早8点会把周五18点到周一8点的62小时跨周末动态合在一起发，工作日18点发晚报（覆盖当天8点到18点）。已发事件都会记进历史库，纯翻译搬运旧闻直接拦掉，补充了国内定价、实测或官方回应的标成续报，窗口内首次补录的早期动态标成补报。

### 未读信封流与含金量重排

<p align="center">
  <img src="docs/assets/01-envelope-feed.png" alt="图1默认精选频道的纯未读信封流" width="290" />
  <br />
  <sub>图1默认精选频道的纯未读信封流</sub>
</p>

打开App默认停在顶栏的精选频道，列表不再按国内外或技术商业硬切，改按重要度评分、多源重合度和硬数据图表权重全局从高到低排，像`llama.cpp`这种一晚上推十几个构建号的开源仓库会自动合写成1篇工程汇总沉到队列末尾。每屏固定只放一张报刊信封卡，印着大标题、几十个字的导语摘要和预计阅读时长，碰到不感兴趣的话题在屏幕任意位置往上划一下就翻过去，不用先滑到长文底端；往下翻过第1封后右侧操作栏顶部会出现回到顶部的红色圆钮，顶栏右上角默认锁在未读模式，底部红线同步显示整期报纸的真实已读进度。

### 拆封精读、三线表与深墨模式

<p align="center">
  <img src="docs/assets/02-unfolded-table.png" alt="图2点开信封后的全宽正文与报刊三线表" width="290" />
  <br />
  <sub>图2点开信封后的全宽正文与报刊三线表</sub>
</p>

碰到想细看的新闻点一下信封正面，全文会向上展开盖住底部导航栏，留出全宽版面排正文和表格。单篇报道只要包含3组以上可横向对比的硬数据或明确时间线，大模型只负责输出结构化JSON，由后端Python脚本直接渲染成内联SVG条形图、事件时间线或报刊三线表，点一下图表区域能横屏放大检视，文章往下滑出首屏后右下角也会浮出回到开头的圆钮；读完点左上角收起信封或者从手机屏幕边缘侧滑返回，刚读完的这封信会自动移出未读队列，回到外层列表眼前直接就是下一封未读，想重看读过的文章点一下顶栏右上角就能切到已读队列。

<p align="center">
  <img src="docs/assets/03-dark-vector-chart.png" alt="图3夜间深墨主题下的自适应矢量时间线图" width="290" />
  <br />
  <sub>图3夜间深墨主题下的自适应矢量时间线图</sub>
</p>

在设置页切到夜间深墨底或跟随系统深色外观后，安卓原生状态栏会跟着同步反色，正文里的内联SVG图表和三线表也会自动替换底色、网格线与字色，不会在深色背景下顶着一块刺眼的白底图。底部切到往期页签可以翻看历史早晚报和个人剪报夹，顶部的全文搜索框支持按公司名或模型版本号跨期检索，搜出来点进去会直接定位到对应期数的那篇正文并自动拆封，单篇正文右侧还能随时调出本地SQLite检索的事件历史脉络和多家原始出处链接（应用内不设任何TTS语音播报和关键词屏蔽功能）。

### 当期信源分布与多协议模型热切换

<p align="center">
  <img src="docs/assets/04-source-analytics.png" alt="图4当期采编漏斗与信源入选贡献排行" width="290" />
  <br />
  <sub>图4当期采编漏斗与信源入选贡献排行</sub>
</p>

切到底部信源页签能核对当期报纸从多少篇候选原文去重合稿成多少篇正式报道，下面列出各版面篇数占比以及IT之家、量子位、晚点、Semafor、HuggingFace等38个内置信源的入选排行，点任意一家信源就能把本期引用过该信源的报道单独筛出来跳转阅读。

<p align="center">
  <img src="docs/assets/05-settings-models.png" alt="图5当期Token账单与三协议模型热切换台" width="290" />
  <br />
  <sub>图5当期Token账单与三协议模型热切换台</sub>
</p>

切到设置页的模型与加印台，上方直接展示最近一期的官方`Input`、`Output`与`Thinking`耗量及折算金额，下方的初筛槽和主编槽各自独立配置，原生支持Google Gemini、OpenAI通用兼容协议与Anthropic Claude协议。想切到DeepSeek、阿里百炼千问、Kimi或自家内网的OneAPI与vLLM网关时，把通道选成OpenAI或Claude并填上对应的`Base URL`、模型名和密钥点保存就行，不用重启后端容器，国内常见API域名与内网网段默认直接连接不走代理；使用Google通道时后台默认启用分级调度，头版保留`gemini-4-neon`高思考深度，高分重磅稿降为低思考，其余常规单源稿自动分给`gemini-helium`去跑官方5折的Flex弹性通道，整刊开销能压低四分之三左右，成稿入库前还会过一遍`style_guard.py`把常见的AI转折套话和段尾免责废话拦掉重写。

---

## 快速上手

### 1. 部署服务端

找一台装好Docker与Docker Compose的Linux主机（1到2GB内存就够跑），克隆仓库后复制配置文件并生成访问密钥：

```bash
git clone https://github.com/ZeQuanZhang/AIDailyNewsBoard.git
cd AIDailyNewsBoard
cp .env.example .env
python3 -c "import secrets; print('APP_API_TOKEN=' + secrets.token_urlsafe(24))"
```

打开`.env`把生成的`APP_API_TOKEN`填进去（服务端启动时会拦截未修改的模板占位值防止公网弱口令裸奔），再按你手头有的账号填好`GEMINI_API_KEY`、`OPENAI_API_KEY`（配合`OPENAI_BASE_URL`可接DeepSeek等兼容接口）或`ANTHROPIC_API_KEY`。部署主机若处于企业内网网关或受限网络环境下，可在`OUTBOUND_PROXY_URL`里配置标准HTTP或SOCKS出站代理地址（直连环境留空即可）；平时只用手机App看报不需要服务端额外排版A4版PDF的话，顺手把`ENABLE_PDF_RENDER=false`改掉能省点CPU和磁盘，改完直接跑部署脚本：

```bash
./deploy/deploy.sh
```

脚本会自动备份SQLite快照、构建镜像、每10秒输出一次进度并校验`/api/health`探针，平时想看运行状态执行`./deploy/deploy.sh --status`就行。刚搭好不想等整点排期的话，直接手动跑一轮采集和试刊（也能装好App后在设置页里点立即加印）：

```bash
docker exec -it ai-observer-api ai-observer collect
docker exec -it ai-observer-api ai-observer publish --type evening
```

<details>
<summary>接入外部自建Atom/RSS桥接源（可选，默认关闭）</summary>

默认部署仅启动主服务容器`ai-observer-api`拉取公开RSS与技术站点。如确有个人阅读需要接入自建Atom/RSS桥接服务（例如Compose文件中置于`rss-bridge`可选Profile下的`wewe-rss`，仅绑定宿主机回环`127.0.0.1:4000`不对外网暴露），可在`.env`填入`WEWE_RSS_BASE_URL=http://wewe-rss:4000`后重新运行`./deploy/deploy.sh`，首次配置通过`ssh -L 4000:127.0.0.1:4000 root@<你的服务器IP>`在本地浏览器访问`http://127.0.0.1:4000`完成初始化，使用时请严格遵守对应第三方平台的服务协议与频率限制。

</details>

### 2. 安装安卓客户端并配对

Android7.0及以上的手机直接去[GitHub Releases](https://github.com/ZeQuanZhang/AIDailyNewsBoard/releases/latest)下载最新的`AIDailyNewsBoard-v0.1.0.apk`安装，打开应用点底部设置页签，填上`http://<你的服务器IP>:8787`和刚才`.env`里的`APP_API_TOKEN`，点保存并测试显示连通后切回读报页就能刷信封了，看过的期数会自动整期缓存在手机IndexedDB里供地铁没信号时离线翻阅。

<details>
<summary>从源码自行修改或编译APK（可选）</summary>

本机装好Node.js20+、`pnpm`、JDK21与Android SDK Command-line Tools后，在项目根目录执行打包脚本即可生成安装包：

```bash
./mobile/build_apk.sh
adb install -r mobile/android/app/build/outputs/apk/debug/app-debug.apk
```

本地联调后端与静态门禁（macOS跑PDF排版需先`brew install pango`）：

```bash
cd backend && uv venv .venv && uv pip install -e .
.venv/bin/python tests/test_e2e_sandbox.py
cd .. && python3 scripts/guard_check.py
```

</details>

---

## 目录结构与设计边界

```text
.
├── AGENTS.md                         # 工程规范硬约束（单文件<=450行、中文注释、零消音注释）
├── SECURITY.md                       # 自托管公网安全基线与信源移除反馈通道说明
├── .env.example                      # 环境变量与三协议模型配置模板
├── docs/
│   ├── assets/                       # 应用图标与移动端实机比例界面截图
│   └── notes/000-constitution.md     # 架构取舍、内存限制与被否决方案记录
├── scripts/guard_check.py            # 静态代码与密钥防泄漏门禁脚本
├── deploy/                           # Docker Compose编排（含内存限额）与平滑升级脚本
├── backend/                          # FastAPI + SQLite + Trafilatura + WeasyPrint 后端
│   ├── src/ai_observer/              # 采集、双语指纹防重、三协议分级路由、文风质检、矢量图表
│   └── tests/test_e2e_sandbox.py     # 临时沙箱全链路端到端验收测试
└── mobile/                           # React 19 + TypeScript + Tailwind + Capacitor 7 安卓工程
    ├── build_apk.sh                  # 前端构建与Gradle一键打包脚本
    └── src/                          # 未读信封流、飞出精读页、含金量排序与离线存储模块
```

为了塞进剩余内存不到800MB的入门级Linux云主机（整套容器日常驻留不到220MB），跨期去重放弃了在服务端常驻1.5GB级别的本地PyTorch向量模型，改用带版本号权重的双语字符实体指纹配合可选云端Embedding，单篇报道的事件历史脉络也直接基于本地SQLite的标题与实体词边界匹配生成，不额外消耗大模型调用；详细的内存权衡与单用户SQLite适用边界写在[docs/notes/000-constitution.md](docs/notes/000-constitution.md)里。

---

## 社区致谢

本项目在[LINUX DO](https://linux.do)社区首发开源分享，感谢社区与各位佬友在自托管部署、阅读交互与合规实践上的交流支持。

---

## 免责声明

本项目仅供个人学习、信息检索技术研究与非商业交流使用，严禁用于商业售卖、付费订阅分发、搭建公开资讯镜像站或任何其它营利活动。仓库与安装包仅提供空壳自托管软件源码，作者不运营任何中心化新闻服务，不存储或分发任何第三方媒体稿件，也不包含任何网络代理软件或绕过网站付费墙、登录鉴权与反爬限制的功能。

使用者在自行部署时须严格遵守各目标站点的`robots.txt`协议、用户服务条款与著作权声明，采集器默认使用透明标识`AIDailyNewsBoard/0.1`、自动校验站点`robots.txt`、跳过已入库链接二次回源并定期清理超过14天的临时原始正文缓存，所抓取公开资讯与摘要的著作权均归原媒体及原作者所有。使用者应自行确保部署主机、网络访问方式及所调用的大模型服务符合所在国家或地区的法律法规，因不当部署、关闭合规开关、滥用抓取或违规二次传播引发的一切纠纷与法律责任均由使用者自行承担，与项目作者无关。源码中的初始信源清单仅作公开RSS与资讯列表配置示例，若相关站点或权利人不希望出现在默认示例配置中，请通过仓库的信源移除Issue模板告知，收到后会及时移除；公网部署安全基线见[SECURITY.md](SECURITY.md)，项目源码基于[MIT License](LICENSE)开源。
