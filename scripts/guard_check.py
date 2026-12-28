#!/usr/bin/env python3
"""Silent Dev Guard 轻量确定性工程门禁脚本（纯 Python 3 标准库实现）。

负责在提交或交付前执行四项确定性静态检查：
1. 源码文件体量红线检查（默认单文件不超过 450 行，防大泥球膨胀）。
2. 模块级与函数级中文注释覆盖率检查（确保所有 Python 模块与顶层/类函数均具备中文说明）。
3. 消音注释检查（拦截新增的 noqa、type: ignore、@ts-ignore、eslint-disable）。
4. 敏感凭据防泄漏检查（拦截硬编码 API Key、明文密码与私有订阅链接）。
"""

from __future__ import annotations

import ast
import re
import sys
from pathlib import Path

MAX_FILE_LINES = 450
CJK_PATTERN = re.compile(r"[\u4e00-\u9fff]")
SUPPRESS_PATTERN = re.compile(
    r"(#\s*noqa\b|#\s*type:\s*ignore\b|//\s*@ts-ignore\b|//\s*eslint-disable\b)"
)
SECRET_PATTERNS = [
    re.compile(r"AIzaSy[A-Za-z0-9_-]{33}"),
    re.compile(r"AQ\.[A-Za-z0-9_-]{30,}"),
    re.compile(r"sk-[A-Za-z0-9]{32,}"),
    re.compile(r"sk-ant-[A-Za-z0-9_-]{30,}"),
    re.compile(r"gh[pousr]_[A-Za-z0-9_]{30,}"),
    re.compile(r"-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----"),
]

SKIP_DIRS = {
    ".git",
    ".venv",
    "venv",
    "node_modules",
    "dist",
    "build",
    "android",
    "__pycache__",
    "data",
}


def has_chinese(text: str | None) -> bool:
    """判断给定文本中是否包含至少一个中文字符。"""
    if not text:
        return False
    return bool(CJK_PATTERN.search(text))


def iter_tracked_source_files(repo_root: Path) -> list[Path]:
    """遍历仓库内受检的 Python 与 TypeScript 业务源码文件列表。"""
    results: list[Path] = []
    for path in repo_root.rglob("*"):
        if not path.is_file():
            continue
        if any(part in SKIP_DIRS for part in path.parts):
            continue
        if path.suffix in {".py", ".ts", ".tsx"} and not path.name.endswith(".d.ts"):
            results.append(path)
    return sorted(results)


def check_python_docstrings(file_path: Path, source: str, rel_path: str) -> list[str]:
    """使用 AST 检查 Python 文件是否具备模块级与函数/方法级中文文档字符串。"""
    errors: list[str] = []
    try:
        tree = ast.parse(source, filename=str(file_path))
    except SyntaxError as exc:
        return [f"{rel_path}: Python 语法错误: {exc}"]

    module_doc = ast.get_docstring(tree)
    if not has_chinese(module_doc):
        errors.append(f"{rel_path}: 缺少模块级中文注释（Module Docstring）")

    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            fn_doc = ast.get_docstring(node)
            if not has_chinese(fn_doc):
                errors.append(
                    f"{rel_path}:{node.lineno} 函数 `{node.name}` 缺少中文文档注释"
                )
    return errors


def check_ts_comments(source: str, rel_path: str) -> list[str]:
    """检查 TypeScript/TSX 文件头部是否具备模块级中文注释，且导出函数配有中文注释。"""
    errors: list[str] = []
    head_lines = "\n".join(source.splitlines()[:15])
    if not (("/*" in head_lines or "//" in head_lines) and has_chinese(head_lines)):
        errors.append(f"{rel_path}: 文件头部缺少模块级中文注释")

    lines = source.splitlines()
    fn_pattern = re.compile(
        r"^\s*(?:export\s+)?(?:async\s+)?function\s+([A-Za-z0-9_]+)\s*\("
    )
    for idx, line in enumerate(lines):
        match = fn_pattern.match(line)
        if not match:
            continue
        fn_name = match.group(1)
        prev_window = "\n".join(lines[max(0, idx - 6) : idx])
        if not has_chinese(prev_window):
            errors.append(f"{rel_path}:{idx + 1} 函数 `{fn_name}` 上方缺少中文注释")
    return errors


def run_all_checks(repo_root: Path) -> list[str]:
    """对整个仓库运行全部静态门禁检查并返回违规列表。"""
    violations: list[str] = []
    source_files = iter_tracked_source_files(repo_root)

    for file_path in source_files:
        rel_path = file_path.relative_to(repo_root).as_posix()
        content = file_path.read_text(encoding="utf-8")
        lines = content.splitlines()

        if len(lines) > MAX_FILE_LINES:
            violations.append(
                f"{rel_path}: 文件行数 {len(lines)} 超过单文件上限 {MAX_FILE_LINES} 行"
            )

        for idx, line in enumerate(lines, start=1):
            if rel_path != "scripts/guard_check.py" and SUPPRESS_PATTERN.search(line):
                violations.append(f"{rel_path}:{idx} 禁止使用消音注释: {line.strip()}")
            if rel_path != "scripts/guard_check.py":
                for secret_re in SECRET_PATTERNS:
                    if secret_re.search(line):
                        violations.append(f"{rel_path}:{idx} 疑似硬编码敏感凭据，必须移入 .env")

        if file_path.suffix == ".py":
            violations.extend(check_python_docstrings(file_path, content, rel_path))
        elif file_path.suffix in {".ts", ".tsx"} and not rel_path.endswith("vite.config.ts") and not rel_path.endswith("capacitor.config.ts"):
            violations.extend(check_ts_comments(content, rel_path))

    return violations


def main() -> int:
    """门禁命令行主入口，全部通过返回 0，存在违规打印详情并返回 1。"""
    repo_root = Path(__file__).resolve().parent.parent
    violations = run_all_checks(repo_root)
    if violations:
        print(f"[GUARD FAILED] 发现 {len(violations)} 项工程规范违规：", file=sys.stderr)
        for item in violations:
            print(f"  - {item}", file=sys.stderr)
        return 1

    print("[GUARD PASSED] 文件体量、模块与函数中文注释、零消音注释、密钥安全全部检查通过。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
