"""《经济学人》/《金融时报》风格确定性矢量 SVG 图表与报刊三线表渲染引擎。

将大模型提取的结构化硬数据（ChartSpec）由 Python 纯代码精确计算几何坐标，生成：
1. 横向对比矢量条形图（bar）：仅使用标准 SVG <text>/<tspan> 控制字重，右侧预留充足边距防裁切。
2. 纵向事件演进矢量时间线（timeline）：自动按字宽折行，朱砂红节点强调。
3. 传统学术/财经报刊三线表（table）：无竖线通栏排版，带 thead 供跨页自动重复表头。
"""

from __future__ import annotations

import html

from ai_observer.models import ChartSpec

COLOR_BG = "#FAFBFD"
COLOR_TEXT = "#1E293B"
COLOR_MUTED = "#64748B"
COLOR_GRID = "#E2E8F0"
COLOR_BAR_DEFAULT = "#334155"
COLOR_ACCENT = "#C0392B"
FONT_STACK = "'Noto Sans CJK SC', 'Source Han Sans SC', 'PingFang SC', sans-serif"


def _wrap_cjk_lines(text: str, max_chars: int = 28) -> list[str]:
    """按给定字数上限将长中文说明折分为多行纯文本，供 SVG tspan 逐行排布。"""
    clean = " ".join(text.split()).strip()
    if not clean:
        return []
    lines: list[str] = []
    while len(clean) > max_chars:
        lines.append(clean[:max_chars])
        clean = clean[max_chars:]
    if clean:
        lines.append(clean)
    return lines[:3]


def _format_num(val: float, unit: str = "") -> str:
    """将浮点数格式化为紧凑易读的报刊数值标签并拼接单位。"""
    if abs(val - round(val)) < 1e-6:
        num_str = f"{int(round(val)):,}"
    else:
        num_str = f"{val:,.2f}".rstrip("0").rstrip(".")
    return f"{num_str} {unit}".strip()


def render_bar_svg(spec: ChartSpec) -> str:
    """渲染《经济学人》风格横向对比矢量 SVG 条形图（要求至少 3 组真实可对比硬数据）。"""
    pairs = list(zip(spec.categories, spec.values))
    if len(pairs) < 3:
        return ""

    width = 560
    left_label_w = 156
    right_pad = 108  # 右侧预留充足空间放置数值与单位，彻底杜绝裁切
    bar_max_w = width - left_label_w - right_pad
    header_h = 54 if spec.subtitle else 40
    row_h = 30
    footer_h = 26 if spec.source_note else 10
    height = header_h + len(pairs) * row_h + footer_h

    max_val = max(abs(v) for _, v in pairs) or 1.0
    hi_idx = spec.highlight_index
    if hi_idx < 0 or hi_idx >= len(pairs):
        hi_idx = max(range(len(pairs)), key=lambda i: pairs[i][1])

    parts: list[str] = [
        f'<figure class="editorial-chart">',
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" width="100%">',
        f'<rect x="0" y="0" width="{width}" height="{height}" fill="{COLOR_BG}" />',
        f'<rect x="0" y="2" width="34" height="3" fill="{COLOR_ACCENT}" />',
        f'<text x="0" y="22" fill="{COLOR_TEXT}" font-family="{FONT_STACK}" font-size="12.5">'
        f'<tspan font-weight="700">{html.escape(spec.title)}</tspan></text>',
    ]

    if spec.subtitle or spec.unit:
        sub_text = " · ".join(x for x in (spec.subtitle, f"单位：{spec.unit}" if spec.unit else "") if x)
        parts.append(
            f'<text x="0" y="39" fill="{COLOR_MUTED}" font-family="{FONT_STACK}" font-size="10">'
            f'<tspan font-weight="400">{html.escape(sub_text)}</tspan></text>'
        )

    # 绘制垂直参考网格线（0%、50%、100%）
    grid_top = header_h - 4
    grid_bottom = header_h + len(pairs) * row_h - 6
    for ratio in (0.0, 0.5, 1.0):
        gx = left_label_w + bar_max_w * ratio
        stroke_w = "1" if ratio == 0.0 else "0.7"
        dash = "" if ratio == 0.0 else ' stroke-dasharray="2,2"'
        parts.append(
            f'<line x1="{gx:.1f}" y1="{grid_top}" x2="{gx:.1f}" y2="{grid_bottom}" '
            f'stroke="{COLOR_GRID}" stroke-width="{stroke_w}"{dash} />'
        )

    for idx, (cat, val) in enumerate(pairs):
        y_top = header_h + idx * row_h
        bar_w = max(2.0, (abs(val) / max_val) * bar_max_w)
        fill = COLOR_ACCENT if idx == hi_idx else COLOR_BAR_DEFAULT
        weight = "700" if idx == hi_idx else "400"
        cat_short = cat if len(cat) <= 13 else f"{cat[:12]}…"
        val_label = _format_num(val, spec.unit)

        parts.append(
            f'<text x="{left_label_w - 10}" y="{y_top + 16}" text-anchor="end" '
            f'fill="{COLOR_TEXT}" font-family="{FONT_STACK}" font-size="10.5">'
            f'<tspan font-weight="{weight}">{html.escape(cat_short)}</tspan></text>'
        )
        parts.append(
            f'<rect x="{left_label_w}" y="{y_top + 4}" width="{bar_w:.1f}" height="15" '
            f'fill="{fill}" rx="1" />'
        )
        parts.append(
            f'<text x="{left_label_w + bar_w + 7:.1f}" y="{y_top + 16}" '
            f'fill="{fill if idx == hi_idx else COLOR_TEXT}" font-family="{FONT_STACK}" font-size="10">'
            f'<tspan font-weight="{weight}">{html.escape(val_label)}</tspan></text>'
        )

    if spec.source_note:
        parts.append(
            f'<text x="0" y="{height - 6}" fill="{COLOR_MUTED}" font-family="{FONT_STACK}" font-size="9">'
            f'<tspan font-weight="400">数据口径：{html.escape(spec.source_note)}</tspan></text>'
        )

    parts.append("</svg></figure>")
    return "\n".join(parts)


def render_timeline_svg(spec: ChartSpec) -> str:
    """渲染矢量事件时间线或技术流程节点图（至少 3 个时间/步骤节点）。"""
    nodes = [n for n in spec.timeline_nodes if n.get("time") and n.get("event")]
    if len(nodes) < 3:
        return ""

    width = 560
    axis_x = 116
    header_h = 42
    wrapped_nodes = [(str(n["time"]).strip(), _wrap_cjk_lines(str(n["event"]), max_chars=30)) for n in nodes[:7]]
    node_heights = [max(28, len(lines) * 15 + 10) for _, lines in wrapped_nodes]
    footer_h = 22 if spec.source_note else 8
    height = header_h + sum(node_heights) + footer_h

    parts: list[str] = [
        '<figure class="editorial-chart">',
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" width="100%">',
        f'<rect x="0" y="0" width="{width}" height="{height}" fill="{COLOR_BG}" />',
        f'<rect x="0" y="2" width="34" height="3" fill="{COLOR_ACCENT}" />',
        f'<text x="0" y="22" fill="{COLOR_TEXT}" font-family="{FONT_STACK}" font-size="12.5">'
        f'<tspan font-weight="700">{html.escape(spec.title or "关键节点时间线")}</tspan></text>',
    ]

    spine_top = header_h + 8
    spine_bottom = header_h + sum(node_heights) - node_heights[-1] + 8
    parts.append(
        f'<line x1="{axis_x}" y1="{spine_top}" x2="{axis_x}" y2="{spine_bottom}" '
        f'stroke="{COLOR_GRID}" stroke-width="1.5" />'
    )

    cursor_y = header_h
    for idx, (t_str, lines) in enumerate(wrapped_nodes):
        cy = cursor_y + 9
        dot_fill = COLOR_ACCENT if idx == len(wrapped_nodes) - 1 else COLOR_BAR_DEFAULT
        parts.append(
            f'<text x="{axis_x - 12}" y="{cy + 4}" text-anchor="end" '
            f'fill="{COLOR_ACCENT}" font-family="{FONT_STACK}" font-size="10">'
            f'<tspan font-weight="700">{html.escape(t_str[:14])}</tspan></text>'
        )
        parts.append(f'<circle cx="{axis_x}" cy="{cy}" r="3.6" fill="{dot_fill}" />')
        for l_idx, line in enumerate(lines):
            parts.append(
                f'<text x="{axis_x + 14}" y="{cy + 4 + l_idx * 15}" '
                f'fill="{COLOR_TEXT}" font-family="{FONT_STACK}" font-size="10.5">'
                f'<tspan font-weight="400">{html.escape(line)}</tspan></text>'
            )
        cursor_y += node_heights[idx]

    if spec.source_note:
        parts.append(
            f'<text x="0" y="{height - 5}" fill="{COLOR_MUTED}" font-family="{FONT_STACK}" font-size="9">'
            f'<tspan font-weight="400">{html.escape(spec.source_note)}</tspan></text>'
        )
    parts.append("</svg></figure>")
    return "\n".join(parts)


def render_three_line_table(spec: ChartSpec) -> str:
    """渲染通栏且跨页自动重复表头的标准报刊三线表 HTML 片段。"""
    if not spec.headers or len(spec.rows) < 2:
        return ""

    col_count = len(spec.headers)
    title_html = (
        f'<div class="three-line-caption">{html.escape(spec.title)}</div>'
        if spec.title
        else ""
    )
    th_cells = "".join(f"<th>{html.escape(h)}</th>" for h in spec.headers)
    body_rows: list[str] = []
    for row in spec.rows:
        padded = (list(row) + [""] * col_count)[:col_count]
        tds = "".join(f"<td>{html.escape(cell)}</td>" for cell in padded)
        body_rows.append(f"<tr>{tds}</tr>")

    note_html = (
        f'<div class="three-line-note">口径说明：{html.escape(spec.source_note)}</div>'
        if spec.source_note
        else ""
    )
    return (
        f'<div class="three-line-wrap">{title_html}'
        f'<table class="three-line-table"><thead><tr>{th_cells}</tr></thead>'
        f'<tbody>{"".join(body_rows)}</tbody></table>{note_html}</div>'
    )


def render_visual_html(spec: ChartSpec | None) -> str:
    """根据图表规格类型分发渲染确定性 SVG 矢量图或报刊三线表，数据不足时返回空串。"""
    if spec is None or spec.kind == "none":
        return ""
    if spec.kind == "bar":
        return render_bar_svg(spec)
    if spec.kind == "timeline":
        return render_timeline_svg(spec)
    if spec.kind == "table":
        return render_three_line_table(spec)
    return ""
