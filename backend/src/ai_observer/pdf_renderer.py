"""A4 印刷级 PDF 编译引擎（独立子进程 WeasyPrint 渲染）。

严格落地传统印刷级报纸硬性版式规范：
1. 标准 A4 竖版（上下边距 17mm，左右边距 14mm），冷灰白底色（#FAFBFD），
   正文深蓝灰（#1E293B），唯一强调色朱砂红（#C0392B），字号 10.5pt，舒朗行距。
2. 零网页噪音：无目录页、无按钮、无卡片阴影、无蓝色超链接、无上标引用及 URL 清单。
3. 页脚左下角印「《AI观察·早报/晚报》YYYY-MM-DD」，右下角印「第 X 页」。
4. 通过独立短生命周期 Python 子进程调用 WeasyPrint，编译完成后立即退出释放 100% 渲染内存，
   保护 1.6GB 小内存云服务器长期平稳运行。
"""

from __future__ import annotations

import os
import subprocess
import sys
import tempfile
from pathlib import Path

from jinja2 import Template

from ai_observer.models import DIMENSION_LABELS, DimensionKey, NewspaperEdition, get_dimension_order

WEEKDAY_CN = ("星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日")

PDF_HTML_TEMPLATE = Template(
    """<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<title>《{{ edition.title }}》{{ edition.issue_date }}</title>
<style>
  @page {
    size: A4 portrait;
    margin: 17mm 14mm 17mm 14mm;
    background-color: #FAFBFD;
    @bottom-left {
      content: "《{{ edition.title }}》{{ edition.issue_date }}";
      font-family: "Noto Sans CJK SC", "Source Han Sans SC", "PingFang SC", sans-serif;
      font-size: 8.5pt;
      color: #64748B;
      border-top: 0.5pt solid #CBD5E1;
      padding-top: 2.5mm;
      vertical-align: top;
    }
    @bottom-right {
      content: "第 " counter(page) " 页";
      font-family: "Noto Sans CJK SC", "Source Han Sans SC", "PingFang SC", sans-serif;
      font-size: 8.5pt;
      font-weight: 600;
      color: #C0392B;
      border-top: 0.5pt solid #CBD5E1;
      padding-top: 2.5mm;
      vertical-align: top;
    }
  }

  * {
    box-sizing: border-box;
  }

  html, body {
    margin: 0;
    padding: 0;
    background-color: #FAFBFD;
    color: #1E293B;
    font-family: "Noto Sans CJK SC", "Source Han Sans SC", "PingFang SC", "Hiragino Sans GB", sans-serif;
    font-size: 10.6pt;
    line-height: 1.72;
    text-align: justify;
  }

  .masthead {
    border-top: 2.6pt solid #C0392B;
    border-bottom: 0.75pt solid #CBD5E1;
    padding-top: 3.5mm;
    padding-bottom: 3.5mm;
    margin-bottom: 5.5mm;
  }

  .masthead-eyebrow {
    font-size: 7.8pt;
    font-weight: 700;
    letter-spacing: 1.4pt;
    color: #C0392B;
    margin-bottom: 1mm;
  }

  .masthead-row {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
  }

  .masthead-title {
    font-family: "Noto Serif CJK SC", "Source Han Serif SC", "Songti SC", "STSong", serif;
    font-size: 23pt;
    font-weight: 700;
    color: #1E293B;
    line-height: 1.15;
    margin: 0;
  }

  .masthead-meta {
    text-align: right;
    font-size: 8.6pt;
    color: #475569;
    line-height: 1.5;
  }

  .dimension-divider {
    margin-top: 6.5mm;
    margin-bottom: 3.8mm;
    padding-top: 2.6mm;
    border-top: 0.6pt solid #CBD5E1;
    break-after: avoid;
    page-break-after: avoid;
  }

  .dimension-eyebrow {
    font-size: 9pt;
    font-weight: 700;
    color: #C0392B;
    letter-spacing: 0.5pt;
  }

  .dimension-eyebrow-en {
    font-size: 7.6pt;
    font-weight: 400;
    color: #64748B;
    margin-left: 2.5mm;
    letter-spacing: 0.8pt;
  }

  .story {
    margin-bottom: 5.5mm;
    padding-bottom: 4.5mm;
    border-bottom: 0.45pt solid #E2E8F0;
  }

  .story:last-child {
    border-bottom: none;
  }

  .story-header {
    break-after: avoid;
    page-break-after: avoid;
  }

  .story-headline-lead {
    font-family: "Noto Serif CJK SC", "Source Han Serif SC", "Songti SC", "STSong", serif;
    font-size: 16.5pt;
    font-weight: 700;
    line-height: 1.35;
    color: #1E293B;
    margin: 0 0 1.6mm 0;
    break-after: avoid;
    page-break-after: avoid;
  }

  .story-headline {
    font-family: "Noto Serif CJK SC", "Source Han Serif SC", "Songti SC", "STSong", serif;
    font-size: 13pt;
    font-weight: 700;
    line-height: 1.38;
    color: #1E293B;
    margin: 0 0 1.4mm 0;
    break-after: avoid;
    page-break-after: avoid;
  }

  .story-dateline {
    font-size: 8.5pt;
    font-weight: 600;
    color: #C0392B;
    margin-bottom: 2.2mm;
    break-after: avoid;
    page-break-after: avoid;
  }

  .story p {
    margin: 0 0 2.4mm 0;
    orphans: 3;
    widows: 3;
  }

  .story p:last-of-type {
    margin-bottom: 0;
  }

  .editorial-chart {
    margin: 3.2mm 0 2.2mm 0;
    padding: 0;
    break-inside: avoid;
    page-break-inside: avoid;
  }

  .three-line-wrap {
    margin: 3.5mm 0 2.5mm 0;
  }

  .three-line-caption {
    font-size: 9.6pt;
    font-weight: 700;
    color: #1E293B;
    margin-bottom: 1.6mm;
    border-left: 2.2pt solid #C0392B;
    padding-left: 2.2mm;
    break-after: avoid;
    page-break-after: avoid;
  }

  .three-line-table {
    width: 100%;
    border-collapse: collapse;
    border-top: 1.4pt solid #1E293B;
    border-bottom: 1.4pt solid #1E293B;
    font-size: 9.2pt;
    line-height: 1.48;
  }

  .three-line-table thead {
    display: table-header-group;
  }

  .three-line-table thead th {
    border-bottom: 0.75pt solid #1E293B;
    padding: 1.8mm 2mm;
    text-align: left;
    font-weight: 700;
    color: #1E293B;
  }

  .three-line-table tbody td {
    padding: 1.6mm 2mm;
    border-bottom: 0.35pt solid #E2E8F0;
    color: #1E293B;
    vertical-align: top;
  }

  .three-line-table tbody tr:last-child td {
    border-bottom: none;
  }

  .three-line-note {
    font-size: 8.2pt;
    color: #64748B;
    margin-top: 1.2mm;
    break-before: avoid;
    page-break-before: avoid;
  }
</style>
</head>
<body>
  <header class="masthead">
    <div class="masthead-eyebrow">{{ eyebrow_en }}</div>
    <div class="masthead-row">
      <h1 class="masthead-title">{{ edition.title }}</h1>
      <div class="masthead-meta">
        <div>{{ display_date }}　{{ weekday_cn }}</div>
        <div>{{ edition.window_label }}</div>
      </div>
    </div>
  </header>

  {% for sec in sections %}
    {% if sec.key != 'headline' %}
      <div class="dimension-divider">
        <span class="dimension-eyebrow">{{ sec.label_cn }}</span>
        <span class="dimension-eyebrow-en">{{ sec.label_en }}</span>
      </div>
    {% endif %}

    {% for story in sec.stories %}
      <article class="story">
        <div class="story-header">
          <h2 class="{{ 'story-headline-lead' if sec.key == 'headline' else 'story-headline' }}">
            {{ story.headline }}
          </h2>
          <div class="story-dateline">{{ story.dateline }}</div>
        </div>
        {% if story.paragraphs %}
          <p>{{ story.paragraphs[0] }}</p>
        {% endif %}
        {% if story.visual_html %}
          {{ story.visual_html | safe }}
        {% endif %}
        {% for para in story.paragraphs[1:] %}
          <p>{{ para }}</p>
        {% endfor %}
      </article>
    {% endfor %}
  {% endfor %}
</body>
</html>
"""
)


def build_edition_print_html(edition: NewspaperEdition) -> str:
    """将结构化单期报纸对象按早/晚报阅读动线组装为无噪音印刷级 HTML 字符串。"""
    order = get_dimension_order(edition.edition_type)
    grouped: dict[DimensionKey, list] = {k: [] for k in order}
    for st in edition.stories:
        if st.dimension in grouped:
            grouped[st.dimension].append(st)
        else:
            grouped["intl_tech"].append(st)

    sections: list[dict] = []
    for key in order:
        items = grouped[key]
        if not items:
            continue
        cn_lbl, en_lbl = DIMENSION_LABELS[key]
        sections.append(
            {
                "key": key,
                "label_cn": cn_lbl,
                "label_en": en_lbl,
                "stories": items,
            }
        )

    dt = edition.window_end
    display_date = f"{dt.year}年{dt.month}月{dt.day}日"
    weekday_cn = WEEKDAY_CN[dt.weekday()]
    eyebrow_en = (
        "AI OBSERVER · MORNING EDITION"
        if edition.edition_type == "morning"
        else "AI OBSERVER · EVENING EDITION"
    )
    return PDF_HTML_TEMPLATE.render(
        edition=edition,
        sections=sections,
        display_date=display_date,
        weekday_cn=weekday_cn,
        eyebrow_en=eyebrow_en,
    )


def render_edition_pdf_in_process(edition: NewspaperEdition, output_path: Path) -> int:
    """在当前进程内使用 WeasyPrint 编译 A4 PDF 文件并返回实际总页数。"""
    import weasyprint

    output_path.parent.mkdir(parents=True, exist_ok=True)
    html_str = build_edition_print_html(edition)
    doc = weasyprint.HTML(string=html_str).render()
    page_count = len(doc.pages)
    doc.write_pdf(target=str(output_path))
    return max(1, page_count)


def render_edition_pdf_subprocess(edition: NewspaperEdition, output_path: Path) -> int:
    """拉起独立短生命周期 Python 子进程编译 PDF，退出后彻底归还 Cairo/Pango 内存。"""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", suffix=".json", encoding="utf-8", delete=False) as tmp:
        tmp.write(edition.model_dump_json())
        tmp_json_path = Path(tmp.name)

    env = dict(os.environ)
    codex_font_cfg = Path.home() / ".config/codex-fonts/fonts.conf"
    if codex_font_cfg.exists() and "FONTCONFIG_FILE" not in env:
        env["FONTCONFIG_FILE"] = str(codex_font_cfg)
    homebrew_lib = Path("/opt/homebrew/lib")
    if homebrew_lib.exists() and "DYLD_FALLBACK_LIBRARY_PATH" not in env:
        env["DYLD_FALLBACK_LIBRARY_PATH"] = str(homebrew_lib)

    try:
        proc = subprocess.run(
            [
                sys.executable,
                "-m",
                "ai_observer.pdf_renderer",
                str(tmp_json_path),
                str(output_path),
            ],
            env=env,
            capture_output=True,
            text=True,
            timeout=180,
            check=True,
        )
        for line in reversed(proc.stdout.strip().splitlines()):
            if line.startswith("PAGES="):
                return int(line.split("=", 1)[1])
        return 1
    finally:
        tmp_json_path.unlink(missing_ok=True)


def _cli_worker() -> int:
    """子进程命令行入口：读取临时期刊 JSON 并编译落盘 PDF，打印总页数后立即退出。"""
    if len(sys.argv) != 3:
        print("用法: python -m ai_observer.pdf_renderer <input.json> <output.pdf>", file=sys.stderr)
        return 2
    in_json = Path(sys.argv[1])
    out_pdf = Path(sys.argv[2])
    edition = NewspaperEdition.model_validate_json(in_json.read_text(encoding="utf-8"))
    pages = render_edition_pdf_in_process(edition, out_pdf)
    print(f"PAGES={pages}")
    return 0


if __name__ == "__main__":
    raise SystemExit(_cli_worker())
