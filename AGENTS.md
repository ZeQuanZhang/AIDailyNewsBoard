# AI观察日报 (AI Observer) 静态工程宪法

1. **决策优先级**：`docs/notes/000-constitution.md` 已定红线 > 当前用户明确契约 > 最小化直接实现。
2. **反过度设计**：严禁单实现类的抽象接口层（`I*`/`Base*Factory`）、空壳中间层与假数据兜底；单源码文件不超过 450 行。
3. **注释硬约束**：所有 Python 与 TypeScript 源码文件必须包含**模块级中文注释**与**函数/方法级中文注释**。
4. **禁造轮子清单**：配置校验用 `pydantic-settings`，HTTP 重试用 `httpx` + `tenacity`，RSS/正文解析用 `feedparser` + `trafilatura`，定时调度用 `apscheduler`，PDF 渲染用 `weasyprint`，禁止手写土法替代。
5. **禁消音与微妥协**：禁止新增 `# noqa`、`# type: ignore`、`@ts-ignore`、`eslint-disable` 消音注释；有意识的工程微妥协必须标注 `shortcut: <上限与改造触发条件>`。
6. **模型与文风红线**：Google SDK 仅允许 `google-genai >= 3.8.0` 及当代模型（如 `gemini-4-neon`、`gemini-4-carbon`、`gemini-helium`），严禁已废弃的 `gemini-2.*`/`1.*`；正文输出与代码文档严禁先否定后纠正的 AI 套话句式与段尾免责补丁。
7. **克制测试**：通过 `scripts/guard_check.py` 做静态门禁，通过 `backend/tests/test_e2e_sandbox.py` 临时沙箱做真实全链路验收，禁止堆砌臃肿 Mock 单测。
8. **密钥安全**：严禁将真实 API Key、服务器密码或代理订阅 Token 写入 Git 追踪文件。
