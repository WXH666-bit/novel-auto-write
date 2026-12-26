import type { GuideAction } from "./writingGuide";
import { useId } from "react";
import {
  ArrowUpLeft,
  BookOpen,
  BookOpenCheck,
  Compass,
  Feather,
  Fingerprint,
  MessagesSquare,
  Network,
  Route,
  ScanSearch,
  Unplug,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import type { AgentTarget, AgentWorkMode } from "./types";

export function PaperBoat() {
  const id = useId();
  return (
    <svg className="agent-lake" viewBox="0 0 230 106" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={id} x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".32" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <circle cx="148" cy="27" r="15" fill="var(--red)" opacity=".8" />
      <path
        fill={"url(#" + id + ")"}
        opacity=".61"
        d="M6 59 33 43 45 45 82 24 90 26 101 36 107 35 126 46 140 40 151 42 173 30 181 33 206 54 225 60v10H6Z"
      />
      <path
        fill={"url(#" + id + ")"}
        d="m7 61 25-11 9 2 15-8 10-1 23 11 5-2 18 8 44-14 11 3 21-10 7 1 24 19v11H7Z"
      />
      <path
        fill="currentColor"
        opacity=".34"
        d="m6 60 23-4 11-4 8 2 15-4 19 7 16 2 6 2H6Zm151 1 11-2 10-4 11 1 15-6 17 10Z"
      />
      <g stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
        <path
          d="M53 23q4-1 7 3 1-5 6-6m-1-7q3 0 5 2 1-3 4-4m4 10q2 0 4 2 2-3 5-3"
          strokeWidth="1.2"
          opacity=".84"
        />
        <path
          opacity=".32"
          d="M22 64h51m85 0h39M43 68h18m111 1h14M14 74h21m14 3h30m82-4h50M77 88h74m-19 4h35m-72 1h26m-9 5h16m-53-3h10m62-14h27m-120 2h12"
        />
        <g strokeWidth="1.3">
          <path fill="var(--white)" d="m78 65 25 5 12-24 19 23 20-7-20 22H95Z" />
          <path fill="currentColor" opacity=".16" d="m115 46-1 27 20-4Z" />
          <path fill="currentColor" opacity=".67" d="m78 65 37 9-20 10Z" />
          <path fill="currentColor" opacity=".88" d="m95 84 59-22-20 22Z" />
          <path d="m78 65 37 9m-20 10 59-22m-39-16-1 24" />
        </g>
      </g>
    </svg>
  );
}

type Prompt = [LucideIcon, string, string];

function starters(
  mode: AgentWorkMode,
  target: AgentTarget["type"],
  hasChapter: boolean,
  available: { motivation: boolean; tension: boolean },
): Prompt[] {
  if (mode === "global") {
    return [
      [Route, "梳理全书脉络", "按故事时间梳理主线，标出推动情节转向的关键选择。"],
      [ScanSearch, "追踪未回收的伏笔", "找出还没有回收的伏笔，注明埋下它们的章节，并给出回收思路。"],
      [BookOpenCheck, "核对前后设定", "检查全书的人物、时间与设定，列出前后矛盾的地方和对应的原文。"],
    ];
  }
  const tension: Prompt = [
    Network,
    "增加关系张力",
    "根据现有设定，提出三种能让关系变得紧张的选择，说明各自的代价。",
  ];
  if (target === "character") {
    return [
      available.motivation
        ? [Fingerprint, "补齐人物动力", "帮我补齐这个人物的动机、目标和核心冲突"]
        : [UserRound, "构思人物背景", "结合故事背景，为这个人物设计一段影响其选择的经历。"],
      [MessagesSquare, "设计说话方式", "设计这个人物独有的说话方式，用三句简短的对白示范。"],
      available.tension ? tension : [Unplug, "制造内心冲突", "这个人物最想要什么，又最怕为它失去什么？"],
    ];
  }
  if (target === "thread") {
    return [
      [Route, "梳理线索进展", "按出现顺序整理这条线索，标出每次透露的新信息。"],
      [ScanSearch, "检查伏笔", "这条线索还有哪些细节没交代？请指出适合埋伏笔的场景。"],
      [Compass, "构思下一步", "为这条情节线设计两个走向，各写出一个能改变人物决定的转折。"],
    ];
  }
  if (target === "relationship") {
    return [
      [Network, "梳理关系变化", "结合原文，梳理这段关系发生变化的关键节点。"],
      [Unplug, "寻找冲突点", "找出让这段关系失衡的诱因，说明谁会先采取行动。"],
      [Feather, "试写转折场景", "试写一个让这段关系出现转折的场景，用动作表现变化。"],
    ];
  }
  if (!hasChapter) {
    return [
      [Feather, "起草第一章", "根据已有设定，起草第一章的开篇，从一个具体的动作切入。"],
      [Compass, "用悬念开场", "帮我写一段开篇，先制造一个悬念，让读者带着问题往下读。"],
    ];
  }

  const dialogue: Prompt = [
    MessagesSquare,
    "打磨人物对白",
    "挑出本章最值得打磨的一段对白，让人物的真实意图藏在言外之意里。",
  ];
  return [
    [Feather, "续写下一段", "顺着本章结尾续写一段正文，保持原有的叙述视角和行文节奏。"],
    [BookOpen, "梳理本章线索", "梳理本章的关键线索，区分读者已知和人物已知的信息。"],
    available.tension ? tension : dialogue,
  ];
}

export function AgentWelcome({
  mode,
  target,
  hasChapter,
  available,
  onChoose,
  next,
}: {
  next?: GuideAction;
  mode: AgentWorkMode;
  target: AgentTarget["type"];
  hasChapter: boolean;
  available: { motivation: boolean; tension: boolean };
  onChoose: (prompt: string) => void;
}) {
  return (
    <section className="agent-welcome">
      <PaperBoat />
      <h2>和 Agent 一起写</h2>
      <div className="agent-starters" role="group" aria-label="快捷提问">
        {next?.prompt ? (
          <div className="leaf-next">
            <p>{next.note}</p>
            <button type="button" disabled={next.disabled} onClick={() => onChoose(next.prompt!.text)}>
              <Feather size={15} />
              {next.prompt.label}
              <ArrowUpLeft size={15} />
            </button>
          </div>
        ) : (
          starters(mode, target, hasChapter, available).map(([Icon, label, prompt]) => (
            <button key={label} type="button" onClick={() => onChoose(prompt)} title={prompt}>
              <Icon size={16} strokeWidth={1.65} />
              {label}
              <ArrowUpLeft size={15} strokeWidth={1.6} />
            </button>
          ))
        )}
      </div>
    </section>
  );
}
