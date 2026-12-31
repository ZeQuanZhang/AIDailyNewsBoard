/**
 * 手机端新闻含金量全局排序、信源打散与信封导语提纯工具模块。
 *
 * 1. 新刊直接采用后端落盘的 significance_score + 多源覆盖度 + 头版权重全局降序。
 * 2. 对未包含 significance_score 的历史旧刊，采用确定性重要度评分并将高频开源小版本提交（如 llama.cpp 滚动构建）自动沉底。
 * 3. 在高含金量区间执行轻度信源打散，避免连续刷出同一信源堆叠；同时自动提纯 2-3 行信封简介供未拆封速览。
 */

import type { ChannelFilter, CompiledStory, NewspaperEdition, OrderedStoryItem } from '../types';

const ROLLING_RELEASE_RE = /\/releases\/tag\/b\d{4,}/i;
const ROLLING_HEADLINE_RE = /^(?:llama\.cpp|vllm|sglang|ollama)\s*(?:发布|推送|更新|重构)?\s*b\d{4,}/i;

const FLAGSHIP_ENTITY_PATTERNS: RegExp[] = [
  /\b(?:OpenAI|Anthropic|DeepMind|Gemini|Claude|GPT|Grok|DeepSeek|Qwen|NVIDIA|SpaceX|Meta|xAI)\b/i,
  /(?:字节|Seedance|阿里|千问|腾讯|华为|小米|英伟达|特斯拉|摩尔线程|智谱|月之暗面|地平线|中科院|谷歌|苹果|微软|三星|最高法)/,
];

const HIGH_IMPACT_PATTERNS: RegExp[] = [
  /(?:开源|十万卡|旗舰|首超|登顶|代码遭窃|入侵|断权|出口管制|数据中心|集群|机器人|芯片|终审|否认|亿美元|亿元|国债|融资|收购|暴跌|重挫)/,
];

const LOW_SIGNAL_PATTERNS: RegExp[] = [
  /(?:下线\s*Pixel|关闭\s*Gemini|固态散热|解锁\s*SLI|疑似\s*PS6|抨击\s*C#|预测市场|拍照指导)/i,
];

const EDITORIAL_DEPTH_SOURCES = new Set([
  '晚点LatePost',
  'Semafor Tech',
  '量子位',
  '机器之心',
  '极客公园',
  'The Verge AI',
  'TechCrunch AI',
  'Latent Space',
  'Reuters Tech',
  'Bloomberg Tech',
  'Financial Times',
]);

/**
 * 判断报道是否属于开源仓库高频滚动小版本构建（如 llama.cpp b13xxx 单提交构建）。
 */
export function isRollingReleaseStory(story: CompiledStory): boolean {
  const hasRollingUrl =
    story.sources.length > 0 &&
    story.sources.every(
      (s) =>
        ROLLING_RELEASE_RE.test(s.url) ||
        s.source_name.toLowerCase().includes('releases')
    );
  if (hasRollingUrl && ROLLING_HEADLINE_RE.test(story.headline)) {
    return true;
  }
  return (
    story.sources.length > 0 &&
    story.sources.every((s) => ROLLING_RELEASE_RE.test(s.url))
  );
}

/**
 * 计算单篇报道在手机端「精选」流中的综合含金量优先级分值。
 */
export function computeStoryPriority(
  story: CompiledStory,
  originalPos: number,
  useHeuristicScore: boolean
): number {
  const isRolling = isRollingReleaseStory(story);
  if (story.dimension === 'headline') {
    return 1000 - originalPos * 0.5 + story.sources.length * 10;
  }
  if (isRolling) {
    return 10 - originalPos * 0.05;
  }

  let score =
    !useHeuristicScore && typeof story.significance_score === 'number'
      ? story.significance_score * 16
      : 80;

  if (story.sources.length > 1) {
    score += Math.min(4, story.sources.length - 1) * 15;
  }
  if (story.visual_html) {
    score += 12;
  }
  if (story.followup_tag === '续报') {
    score += 8;
  }

  const headline = story.headline;
  if (useHeuristicScore) {
    if (FLAGSHIP_ENTITY_PATTERNS.some((re) => re.test(headline))) {
      score += 22;
    }
    if (HIGH_IMPACT_PATTERNS.some((re) => re.test(headline))) {
      score += 16;
    }
    if (story.sources.some((s) => EDITORIAL_DEPTH_SOURCES.has(s.source_name))) {
      score += 10;
    }
    if (LOW_SIGNAL_PATTERNS.some((re) => re.test(headline))) {
      score -= 26;
    }
  } else {
    // 新刊同分情况下优先将头部厂商与重大动作排前
    if (FLAGSHIP_ENTITY_PATTERNS.some((re) => re.test(headline))) {
      score += 4;
    }
    if (HIGH_IMPACT_PATTERNS.some((re) => re.test(headline))) {
      score += 3;
    }
  }

  return score - originalPos * 0.08;
}

/**
 * 在保持含金量降序主线的前提下，对连续超过 2 篇同一主信源的报道做轻度穿插打散。
 */
function interleaveBySource<T extends { story: CompiledStory; priority: number }>(
  sorted: T[]
): T[] {
  const pool = [...sorted];
  const result: T[] = [];

  while (pool.length > 0) {
    const prev1 = result[result.length - 1]?.story.sources[0]?.source_name || '';
    const prev2 = result[result.length - 2]?.story.sources[0]?.source_name || '';
    const head = pool[0];
    const headSrc = head.story.sources[0]?.source_name || '';

    // 头版与尾区滚动构建保持原序，仅在中段正文区避免连续 3 篇来自同一信源
    const shouldDiversify =
      head.story.dimension !== 'headline' &&
      head.priority > 30 &&
      headSrc !== '' &&
      headSrc === prev1 &&
      headSrc === prev2;

    if (shouldDiversify) {
      let pickIdx = 0;
      for (let i = 1; i < Math.min(pool.length, 6); i += 1) {
        const cand = pool[i];
        const candSrc = cand.story.sources[0]?.source_name || '';
        if (candSrc !== headSrc && head.priority - cand.priority <= 18) {
          pickIdx = i;
          break;
        }
      }
      result.push(pool.splice(pickIdx, 1)[0]);
    } else {
      result.push(pool.shift()!);
    }
  }

  return result;
}

/**
 * 按指定频道（全部精选或单板块）生成按含金量排序并重新连续编号的报道数组。
 */
export function buildRankedChannelItems(
  edition: NewspaperEdition,
  channel: ChannelFilter
): OrderedStoryItem[] {
  const hasRealBackendScores = edition.stories.some(
    (s) => typeof s.significance_score === 'number' && s.significance_score !== 5
  );
  const candidates = edition.stories
    .map((story, idx) => ({
      story,
      priority: computeStoryPriority(story, idx, !hasRealBackendScores),
    }))
    .filter(({ story }) => channel === 'all' || story.dimension === channel);

  candidates.sort((a, b) => b.priority - a.priority);
  const diversified = interleaveBySource(candidates);

  return diversified.map(({ story }, idx) => ({
    story,
    index: idx,
    serial: String(idx + 1).padStart(2, '0'),
  }));
}

/**
 * 为信封封面提取 55-115 字精炼导语：新刊直接采用主编 brief，旧刊无损截取首段前两句核心事实。
 */
export function extractStoryBrief(story: CompiledStory): string {
  const explicit = story.brief?.trim();
  if (explicit) return explicit;

  const firstPara = (story.paragraphs[0] || '').replace(/\s+/g, ' ').trim();
  if (!firstPara) return '轻点拆封查看完整深度报道与核心数据。';
  if (firstPara.length <= 105) return firstPara;

  // 优先按中文句号切分前 1-2 句，保证信封导语语义完整不拦腰截断
  const sentences = firstPara.split(/(?<=[。；])/).filter((s) => s.trim().length > 0);
  if (sentences.length > 0) {
    let acc = '';
    for (const sent of sentences) {
      if (acc.length === 0) {
        acc = sent.trim();
      } else if (acc.length + sent.length <= 118) {
        acc += sent.trim();
      } else {
        break;
      }
    }
    if (acc.length >= 36 && acc.length <= 125) {
      return acc.replace(/[；：，、]+$/, '。');
    }
  }
  return `${firstPara.slice(0, 102).replace(/[，、；：]+$/, '')}…`;
}

/**
 * 统计单篇报道的正文字数、预估精读耗时与是否达到重磅标记门槛。
 */
export function formatStoryReadMeta(story: CompiledStory): {
  charCount: number;
  readLabel: string;
  isTopTier: boolean;
} {
  const charCount = story.paragraphs.reduce((acc, p) => acc + p.length, 0);
  const mins = Math.max(1, Math.round(charCount / 460));
  const isTopTier =
    story.dimension === 'headline' ||
    (typeof story.significance_score === 'number' && story.significance_score >= 8) ||
    story.sources.length >= 2;
  return {
    charCount,
    readLabel: `约 ${charCount} 字 · ${mins} 分钟`,
    isTopTier,
  };
}
