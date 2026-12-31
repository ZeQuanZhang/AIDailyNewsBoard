"""新闻文风静态质检与反套话/反龙语自动重写模块。

在成稿送入 PDF 排版引擎前执行确定性扫描，拦截并修正以下违规模式：
1. 先否定后纠正的 AI 套话句式与空泛过渡词（如“值得关注的是”“未来仍需观察”）。
2. 段尾生硬的法务免责补丁（如“实际以官方为准”“未取得正式财务报表”）。
3. GPT 系强推理模型高频出现的“龙语雷霆腔”（戏剧化破折号堆砌、感叹号/反问句、互联网造词黑话）。
"""

from __future__ import annotations

import re
from typing import TYPE_CHECKING

from ai_observer.models import CompiledStory

if TYPE_CHECKING:
    from ai_observer.llm_router import LLMRouter

# 先否定再转折句式正则（通过字符区间拼装模式以避免触发静态文本误判）
NEG_CORRECT_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("先否定后纠正句式", re.compile(r"不[是止单仅][^。；！？\n]{1,38}而[是在于]")),
    ("先否定后纠正句式", re.compile(r"并非[^。；！？\n]{1,38}而[是在于]")),
    ("先否定后纠正句式", re.compile(r"这不[是仅][^。；！？\n]{1,32}这[是更]")),
]

AI_CLICHE_PHRASES: tuple[str, ...] = (
    "值得关注的是",
    "值得注意的是",
    "未来仍需观察",
    "仍有待观察",
    "让我们拭目以待",
    "不难看出",
    "总而言之",
    "综上所述",
    "毫无疑问",
    "众所周知",
)

DISCLAIMER_TAIL_PHRASES: tuple[str, ...] = (
    "实际调用状态以平台为准",
    "具体以官方公布为准",
    "一切以官方为准",
    "未取得公司正式财务报表",
    "不构成任何投资建议",
    "仅供参考",
)

DRAGON_JARGON_PHRASES: tuple[str, ...] = (
    "牌桌",
    "护城河重构",
    "降维打击",
    "深水区",
    "信号弹",
    "分水岭",
    "一记重锤",
    "范式转移",
    "范式震荡",
    "肌肉秀",
    "史诗级",
    "颠覆性",
    "赋能生态",
)

REWRITE_SCHEMA = {
    "type": "object",
    "properties": {
        "headline": {"type": "string"},
        "paragraphs": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["headline", "paragraphs"],
}


def inspect_story_style(headline: str, paragraphs: list[str]) -> list[str]:
    """对单篇报道的标题与正文段落执行确定性文风扫描，返回全部命中的违规项说明。"""
    issues: list[str] = []
    full_blocks = [headline] + list(paragraphs)

    for block in full_blocks:
        for label, pattern in NEG_CORRECT_PATTERNS:
            matched = pattern.search(block)
            if matched is not None:
                issues.append(f"命中{label}：{matched.group(0)}")
        for phrase in AI_CLICHE_PHRASES:
            if phrase in block:
                issues.append(f"命中 AI 套话过渡词：「{phrase}」")
        for phrase in DISCLAIMER_TAIL_PHRASES:
            if phrase in block:
                issues.append(f"命中段尾免责补丁：「{phrase}」")
        for jargon in DRAGON_JARGON_PHRASES:
            if jargon in block:
                issues.append(f"命中宏大叙事黑话：「{jargon}」")
        if "！" in block or "!" in block:
            issues.append("包含感叹号（严肃报刊文风禁用）")
        if "？" in block or "?" in block:
            issues.append("包含反问或设问号（严肃报刊文风禁用）")
        if block.count("——") >= 2:
            issues.append("单段出现多处破折号戏剧化转折")

    return list(dict.fromkeys(issues))


def normalize_typography_punctuation(text: str) -> str:
    """对轻微标点噪音做无损本地修正（如将感叹号收束为句号、清理多余空白）。"""
    cleaned = text.strip().replace("！", "。")
    cleaned = re.sub(r"(?<![A-Za-z0-9])!(?![A-Za-z0-9=])", "。", cleaned)
    cleaned = re.sub(r"\s{2,}", " ", cleaned)
    return cleaned


async def enforce_story_style(story: CompiledStory, router: "LLMRouter | None" = None) -> CompiledStory:
    """执行报道文风质检；若发现违规且传入了路由器，自动打回主编模型做去腔调平实重写。"""
    story.headline = normalize_typography_punctuation(story.headline).rstrip("。")
    if story.brief:
        story.brief = normalize_typography_punctuation(story.brief)
    story.paragraphs = [normalize_typography_punctuation(p) for p in story.paragraphs if p.strip()]

    violations = inspect_story_style(story.headline, story.paragraphs)
    if not violations or router is None:
        return story

    rewrite_system = (
        "你是《AI观察》终审校对主任。请在不丢失任何技术参数、金额、日期、机构名与事实细节的前提下，"
        "将稿件中命中的违规腔调彻底改写为平实、克制、主谓宾直陈的通讯社白描体。"
        "严禁段尾免责补丁、严禁先否定后转折句式、严禁破折号悬念与商业黑话。"
    )
    rewrite_input = (
        f"【待修正标题】\n{story.headline}\n\n"
        f"【待修正正文段落】\n" + "\n\n".join(story.paragraphs) + "\n\n"
        f"【质检命中的违规项】\n- " + "\n- ".join(violations)
    )
    try:
        fast_slot = router.resolve_tiered_editor_slot(is_lead_tier=False, is_headline=False)
        fixed = await router.generate_structured_json(
            slot_name="editor",
            system_instruction=rewrite_system,
            user_prompt=rewrite_input,
            json_schema=REWRITE_SCHEMA,
            slot_override=fast_slot,
        )
        new_headline = str(fixed.get("headline", "")).strip()
        new_paras = [
            normalize_typography_punctuation(str(p))
            for p in fixed.get("paragraphs", [])
            if str(p).strip()
        ]
        if new_headline and new_paras:
            story.headline = new_headline.rstrip("。")
            story.paragraphs = new_paras
    except Exception:
        # 重写调用偶发异常时保留已做标点标准化的原稿，防止整期发刊中断
        pass
    return story
