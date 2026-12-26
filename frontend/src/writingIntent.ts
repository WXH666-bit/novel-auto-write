import type { Chapter } from "./types";

export type WritingIntent = {
  mode: "serial" | "paper";
  count: number;
  instruction: string;
  target_words: number;
  after_number?: number;
};

const numerals = "零一二三四五六七八九";
function numberOf(value: string): number {
  if (/^\d+$/.test(value)) return Number(value);
  const chars = value.replaceAll("两", "二").replaceAll("〇", "零");
  let n = 0,
    digit = 0;
  for (const c of chars) {
    const unit = c === "十" ? 10 : c === "百" ? 100 : c === "千" ? 1000 : 0;
    if (unit) {
      n += (digit || 1) * unit;
      digit = 0;
    } else digit = digit * 10 + numerals.indexOf(c);
  }
  return n + digit;
}

export function chapterMention(text: string) {
  const match = text.match(/第\s*([零〇一二两三四五六七八九十百千\d]+)\s*章/);
  return match ? numberOf(match[1]) : undefined;
}

export function discussion(text: string) {
  return /(?:不要|不用|别|不必|无需|先不|暂不|不想|不能)\s*(?:再|帮我|给我|去|自动|直接)?\s*(?:连写|续写|写|生成|创作|起草|改写|重写|创建|新建|建|开|铺)|如果|假如|假设|比如|能否|会不会|可不可以|可以吗|怎么办|怎么写|如何|能不能|讨论|聊聊|[?？]|吗[。！\s]*$/.test(
    text,
  );
}

function wordGoal(s: string) {
  const words =
    s.match(
      /(?:每一?章|每篇|各章|单章)[^，,。！一二两三四五六七八九十百千零\d]{0,8}([一二两三四五六七八九十百千零\d]+)字/,
    ) || s.match(/(?:约|到|至)?([一二两三四五六七八九十百千零\d]+)字/);
  return words ? numberOf(words[1]) : undefined;
}

// Routing only opens an editable preview. No chapter or model call occurs here.
export function writingIntent(text: string): WritingIntent | null {
  const s = text.normalize("NFKC").replace(/\s/g, "");
  if (
    discussion(s.split(/[，。！,]/).find((part) => /写|生成|起草|建|稿纸|创作|铺/.test(part)) ?? s) ||
    /^(如果|假设|比如|帮我分析|讨论|聊聊)|(?:改写|重写|扩写|缩写|重新写|重新生成)(?:第|前|后|这|那|上|下|[一二两三四五六七八九十百千\d])/.test(
      s,
    )
  )
    return null;
  const paper = s.match(
    /(?:新建|创建|建|添加|开|铺|加)(?:好|出|一下)?([一二两三四五六七八九十百千\d]+)?(?:张|个|章|页)?(?:空白|空)?(?:稿纸|白纸|空章|空白章(?:节)?|章节)/,
  );
  const serial = s.match(
    /(?:写|生成|创作|起草|码|更)(?:出|完|好|作|接下来|后面|后续|接着|下去|新的|接下来的|后|未来|下面|之后|后面的|前|新|上|个|大约|连续|下)?([一二两三四五六七八九十百千\d]+)(?:个)?章/,
  );
  const range = s.match(
    /(?:写|创作|生成|起草)(?:出|完)?第([零〇一二两三四五六七八九十百千\d]+)章?(?:到|至|[-—~])第?([零〇一二两三四五六七八九十百千\d]+)章/,
  );
  const next = s.match(
    /(?:接着|紧接|接在|续接|接续|接)第([零〇一二两三四五六七八九十百千\d]+)章[，,]?(?:续写|写|生成|创作)第([零〇一二两三四五六七八九十百千\d]+)章/,
  );
  const continuation = next && numberOf(next[2]) === numberOf(next[1]) + 1;
  if (!paper && !serial && !range && !continuation) return null;
  if (
    !paper &&
    /(?:章|章节)(?:的)?(?:摘要|大纲|提纲|章纲|简介|概述|总结|分析|建议|计划|标题|规划|梗概)/.test(s)
  )
    return null;
  const anchor = s.match(
    /(?:接着|从|紧接|接在|续接|接续|接|在)第([零〇一二两三四五六七八九十百千\d]+)章(开始|起|以后|后|之后)?/,
  );
  let after_number: number | undefined;
  if (anchor) after_number = numberOf(anchor[1]) - (["开始", "起"].includes(anchor[2]) ? 1 : 0);
  let count: number;
  if (range) {
    after_number = numberOf(range[1]) - 1;
    count = numberOf(range[2]) - after_number;
  } else if (serial) count = numberOf(serial[1]);
  else count = numberOf(paper?.[1] || "一");
  return {
    mode: serial || range || continuation ? "serial" : "paper",
    count,
    instruction: text.trim(),
    target_words: wordGoal(s) ?? 2000,
    after_number,
  };
}

export function hasBookScope(text: string) {
  return /全书|全局|整本|整部|跨章|所有章节|全篇|各章|前\s*[一二三四五六七八九十两几\d]+\s*章|第[^，。！？\n]{1,10}章.{0,8}第.{1,6}章|第[零〇一二两三四五六七八九十百千\d]+章?(?:到|至|[-—~])第?[零〇一二两三四五六七八九十百千\d]+章/.test(
    text,
  );
}

export type ManuscriptInput = {
  chapter_id: string;
  revision_id: string;
  instruction: string;
  first?: number;
  last?: number;
  target_words?: number;
  refine: boolean;
};

// A hint only. The server finds and validates actual boundaries against the saved revision.
export function headingCount(text: string) {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && l.length <= 90 && !/[。！？；]/.test(l));
  const numbered = lines.filter((l) =>
    /^(?:#{1,6}\s*)?(?:第\s*[零〇两一二三四五六七八九十百千万\d]+\s*[章回节]|chapter\s+\d+\b|序章|楔子|引子|尾声|后记|番外)/i.test(
      l,
    ),
  );
  if (numbered.length >= 2) return numbered.length;
  return lines.filter((l) => /^(?:#{1,6}\s+|[零〇两一二三四五六七八九十百千万\d]+[、.．])/.test(l)).length;
}

export function manuscriptRequest(
  instruction: string,
  chapter: Chapter | null,
  chapters: Chapter[],
  headings: number,
  force = false,
): ManuscriptInput | null {
  if (
    !chapter ||
    !chapter.revision_id ||
    chapter.status !== "draft" ||
    (!chapter.word_count && !chapter.content?.trim())
  )
    return null;
  const s = instruction.normalize("NFKC").replace(/\s/g, "");
  const split = /拆章|分章|拆开|拆成|拆分|分成|分开|分为|独立稿纸|单独成章|分到.*稿纸/.test(s);
  const edit =
    /改一下|改改|重写|改写|改成|扩写|扩充|扩展|润色|修订|重构|丰富|补全|优化|充实|补写|写成|完善|细化|写到|拉长|写长|加工|修一修|整理|改.{0,4}章|写.{0,5}章|每一?章.{0,8}字/.test(
      s,
    );
  const implied =
    /太短|太干|不够生动|流水账|画面感|节奏太快|写得.{0,6}些|展开.{0,4}(写|情节)|变成.{0,5}(小说|正文)|按.{0,5}(梗概|大纲|章纲|提纲).{0,6}写/.test(
      s,
    );
  const plan =
    /(?:帮我|请|你来|先|直接|重新|按.{0,8})(?:规划|安排|拟定|设计).{0,10}(?:改稿|扩写|分章|章纲|原稿|这几章)|(?:改稿|改写|扩写|分章)(?:计划|方案)/.test(
      s,
    );
  const fragments =
    /(?:这几|几个|这些|多[个条]|几|[一二两三四五六七八九十\d]+)(?:段|个片段|个梗概|段梗概|个场景)/.test(s);
  const question =
    /^(?:如果|假设|比如|假如)|讨论|分析|建议|怎么(?:改|写|办|拆)|如何|能不能|能否|是否|评价|看看|检查|梳理|[?？]|吗[。！]*$/.test(
      s,
    );
  const forbidSplit = /(?:先不|暂不|不必|不用|不要|别|无需)(?:帮我|直接)?(?:拆|分章|分开|分成)/.test(s);
  const forbidEdit = /(?:先不|暂不|不必|不用|不要|别|无需)(?:帮我|直接)?(?:改|写|扩|动|润色|重写)/.test(
    s.split(/[，,。！]/)[0],
  );
  const continuing =
    /(?:接着写|接下去|接下来|再写|续写|连写|往后写|下一章|从书末|新建|空白稿纸|^(?:请|帮我|一口气|给我)*写[一二两三四五六七八九十百千\d]+章)/.test(
      s,
    );
  if (
    !force &&
    (question ||
      forbidSplit ||
      (!split && forbidEdit) ||
      (!edit && !split && !implied && !plan) ||
      (!split && continuing && !/改写|重写|扩写/.test(s)))
  )
    return null;
  const span = s.match(
    /第?([零〇一二两三四五六七八九十百千\d]+)章?(?:到|至|[-—~])第?([零〇一二两三四五六七八九十百千\d]+)章/,
  );
  const prefix = s.match(/前([一二两三四五六七八九十百千\d]+)章/);
  const qty = s.match(
    /(?:拆成|分为|作为|分成|写成|改为|这|共|拆分为|拆分成|整理成)([一二两三四五六七八九十百千\d]+)章/,
  );
  const mentioned = chapterMention(s);
  const packed = headings >= 2;
  let first: number | undefined, last: number | undefined;
  if (span) {
    first = numberOf(span[1]);
    last = numberOf(span[2]);
  } else if (prefix) {
    first = 1;
    last = numberOf(prefix[1]);
  } else if (qty) {
    first = chapter.number;
    last = first + numberOf(qty[1]) - 1;
  } else if (mentioned && !/(?:参考|根据|对照|仿照)第/.test(s)) {
    first = last = mentioned;
  } else if (!packed && /全部章节|所有章节|每一?章|各章|逐章|整本|全书/.test(s) && chapters.length > 1) {
    first = Math.min(...chapters.map((c) => c.number));
    last = Math.max(...chapters.map((c) => c.number));
  }
  const multi = !!(first && last && last > first);
  const scoped = chapters.filter((c) => !first || !last || (c.number >= first && c.number <= last));
  if (
    !force &&
    !packed &&
    !split &&
    ((!multi && !fragments && !plan) || (multi && scoped.some((c) => c.status !== "draft")))
  )
    return null;
  const refine =
    plan ||
    (!packed && (split || fragments || (multi && scoped.length === 1) || force)) ||
    (!split && !edit && (implied || (force && !!s)));
  return {
    instruction: instruction.trim() || "识别稿件结构，按情节提出分章方案，保留原文。",
    chapter_id: chapter.id,
    revision_id: chapter.revision_id,
    first,
    last,
    target_words: wordGoal(s),
    refine,
  };
}
