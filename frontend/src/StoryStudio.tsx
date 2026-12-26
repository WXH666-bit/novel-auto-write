import { WritingPanel, WritingSummary, useSerialWriting, type Writing } from "./SerialWriting";
import { ContinuityArchive } from "./ContinuityArchive";
import { chapterMention, discussion, hasBookScope, headingCount, manuscriptRequest, writingIntent, type WritingIntent } from "./writingIntent";
import { nextWritingStep, type GuideAction } from "./writingGuide";
import { useQuickConnect } from "./QuickConnect";
import { AgentWelcome } from "./AgentWelcome";
import { BookHeader, DeskTools, Divider } from "./DeskChrome";
import { useDesk, type Notebook, type Panel } from "./desk";
import { Manuscript, Notes, References, Tasks, Proof } from "./WritingSurface";
import { CardDialog, Planning } from "./Planning";
import type { CanonItem, GenerationJob } from "./types";
import { type CSSProperties, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "motion/react";

import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Bookmark,
  ChevronDown,
  Clock3,
  BookOpenCheck,
  Bot,
  Check,
  CheckCircle2,
  CircleAlert,
  Eye,
  History,
  Cpu,
  FileText,
  FileDiff,
  Loader2,
  MessageCircle,
  Network,
  PencilLine,
  Plus,
  RefreshCw,
  Search,
  SquarePen,
  Sparkles,
  Square,
  Table2,
  Trash2,
  Upload,
  UserRound,
  X,
} from "lucide-react";
import {
  applyAssistantProposals,
  cancelAssistantRun,
  createAssistantConversation,
  createChapter,
  createCharacter,
  deleteCharacterPortrait,
  getCharacter,
  getCharacters,
  getChapters,
  getChapter,
  getAssistantConversation,
  getProjects,
  getStoryGraph,
  getStoryMap,
  listAssistantConversations,
  listAssistantMessages,
  listAssistantProposals,
  listAssistantRuns,
  listenAssistantEvents,
  apiErrorCode,
  retryAssistantRun,
  rejectAssistantProposals,
  sendAssistantMessage,
  updateCharacter,
  uploadCharacterPortrait,
} from "./api";
import type {
  AgentPatch,
  AgentContextSnapshot,
  AgentTarget,
  AgentWorkMode,
  AssistantConversation,
  AssistantEvent,
  AssistantProposal,
  AssistantProposalStatus,
  AssistantProposalUpdatePatch,
  CharacterCard,
  Chapter,
  EntityViewMode,
  MemoryRun,
  ProjectMemory,
  Project,
  ProviderProfile,
  StoryGraph,
  StoryGraphEdge,
  StoryGraphNode,
  StoryMap,
  StudioMode,
} from "./types";

type AgentFieldDraft = {
  proposalId: string;
  label: string;
  status: AssistantProposalStatus;
  before: string;
  value: unknown;
  conflict: boolean;
};

type AgentDraftPatch = AssistantProposalUpdatePatch & {
  label?: string;
};

const Threads = lazy(() => import("./Threads").then((module) => ({ default: module.Threads })));
const World = lazy(() => import("./Threads").then((module) => ({ default: module.World })));
const StoryGraphView = lazy(() => import("./StoryGraphView"));

const AUTOMATIC_APPLY_PREVIEW_MS = 6000;

export type ChapterAgentDraft = {
  proposalId: string;
  summary: string;
  status: AssistantProposalStatus;
  before: string;
  after: string;
  replacement: string;
  editPath: string;
  editValue: string;
  editsWholeChapter: boolean;
  start: number;
  end: number;
};

type NoticeTone = "info" | "success" | "warning" | "error";

function isPreviewProposal(proposal: AssistantProposal) {
  return proposal.status === "building" || proposal.status === "proposed";
}

/**
 * Empty-state shortcuts should only be offered when their target exists.
 * Otherwise they encourage a vague request that the Agent cannot safely
 * attach to a character or a relationship graph.
 */
export function getAgentQuickPromptVisibility(
  target: Pick<AgentTarget, "type" | "id">,
  relationNodeCount: number,
) {
  return {
    motivation:
      target.type === "character" &&
      Boolean(target.id) &&
      target.id !== "new-character",
    tension: relationNodeCount >= 2,
  };
}

export function resolveAgentMessageTarget(
  target: AgentTarget,
  workMode: AgentWorkMode | "project",
  activeChapter: Pick<Chapter, "id"> | null,
): AgentTarget {
  if (workMode === "global") {
    return { type: "project", id: target.type === "project" ? target.id : "", chapter_id: null };
  }
  // An entity selected in the people/graph surfaces remains useful context,
  // while the selected chapter is attached automatically.  There is no
  // selection-only mode anymore.
  if (["character", "thread", "relationship"].includes(target.type)) {
    return { ...target, chapter_id: activeChapter?.id || null };
  }
  if (workMode !== "project" && activeChapter) {
    return {
      type: "chapter",
      id: activeChapter.id,
      chapter_id: activeChapter.id,
    };
  }
  return target.type === "project" ? { ...target, chapter_id: null } : target;
}

export function shouldAutoCreateChapterDraft(message: string): boolean {
  const value = message.trim();
  if (!value) return false;
  const writingAction = /(写|写作|创作|创造|创建|续写|扩写|改写|重写|起草|生成|仿写|撰写|编写)/;
  const chapterObject = /(第\s*[一二三四五六七八九十百千万零〇两\d]+\s*章|章节|正文|开篇|序章|草稿)/;
  return writingAction.test(value) && chapterObject.test(value);
}

function isWritableChapter(chapter: Chapter | null | undefined): chapter is Chapter {
  if (!chapter) return false;
  return !["confirmed", "accepted", "published", "committed"].includes(
    String(chapter.status || "draft").toLowerCase(),
  );
}

function studioChapterStatusLabel(status?: string | null) {
  const value = String(status || "draft").toLowerCase();
  if (["confirmed", "accepted", "published", "committed"].includes(value)) {
    return "已完成";
  }
  if (["generating", "running", "queued"].includes(value)) return "写作中";
  if (["failed", "rejected"].includes(value)) return "需处理";
  return "草稿";
}

function conversationWorkMode(purpose?: string): AgentWorkMode {
  return ["global", "global_story", "setup_global"].includes(
    String(purpose || "").toLowerCase(),
  )
    ? "global"
    : "chapter";
}

function providerModelName(profile?: ProviderProfile | null) {
  return (
    profile?.model_roles?.assistant ||
    profile?.model_roles?.default ||
    profile?.model_roles?.writer ||
    profile?.default_model ||
    ""
  );
}

function providerDisplayName(profile?: ProviderProfile | null) {
  if (!profile) return "尚未添加模型";
  const model = providerModelName(profile);
  return model ? `${profile.name} · ${model}` : profile.name;
}

interface StoryStudioProps {
  userId: string;
  hasLocalDraft: (chapterId: string) => boolean;
  canon: CanonItem[];
  job: GenerationJob | null;
  onReview: () => void;
  onExport: () => void;
  reviewAvailable: boolean;
  project: Project;
  storyMap: StoryMap;
  chapters: Chapter[];
  activeChapter: Chapter | null;
  activeContent: string;
  assistantProvider?: ProviderProfile | null;
  assistantProviders?: ProviderProfile[];
  memoryRun: MemoryRun | null;
  projectMemory?: ProjectMemory | null;
  initialMode?: StudioMode;
  autoOpenAgent?: boolean;
  onContentChange: (content: string) => void;
  onCreateChapter: () => void;
  onImport: () => void;
  onGenerate: () => void;
  onModeChange: (mode: StudioMode) => void;
  onBack: () => void;
  onChapter: (chapter: Chapter) => void;
  onAnalyzeMemory: () => void;
  onRetryMemory?: () => void;
  onMemoryRun?: (run: MemoryRun) => void;
  onNotice?: (tone: NoticeTone, message: string) => void;
}

const emptyCharacter = (projectId: string): CharacterCard => ({
  id: "new-character",
  project_id: projectId,
  name: "",
  aliases: [],
  role: "",
  age: "",
  gender: "",
  pronouns: "",
  appearance: "",
  personality: "",
  occupation: "",
  background: "",
  goals: "",
  motivation: "",
  conflict_fears: "",
  abilities: "",
  arc: "",
  voice: "",
  tags: [],
  custom_fields: {},
  portrait: null,
  status: "active",
  source_refs: [],
});

const fieldGroups: Array<{
  title: string;
  fields: Array<{
    key: keyof CharacterCard;
    label: string;
    placeholder: string;
    multiline?: boolean;
  }>;
}> = [
  {
    title: "角色坐标",
    fields: [
      { key: "name", label: "姓名", placeholder: "角色在故事里的称呼" },
      {
        key: "aliases",
        label: "别名",
        placeholder: "用逗号分隔，例如：小林、灯塔守",
      },
      {
        key: "role",
        label: "身份 / 作用",
        placeholder: "主角、引路人、隐藏反派…",
      },
      { key: "age", label: "年龄", placeholder: "可写年龄或人生阶段" },
      { key: "gender", label: "性别", placeholder: "可留空" },
      { key: "pronouns", label: "称谓", placeholder: "他 / 她 / 祂 / 名字" },
      { key: "occupation", label: "职业", placeholder: "他如何在世界里谋生？" },
    ],
  },
  {
    title: "可被看见的部分",
    fields: [
      {
        key: "appearance",
        label: "外貌",
        placeholder: "让读者能记住的细节…",
        multiline: true,
      },
      {
        key: "personality",
        label: "性格",
        placeholder: "习惯、底色、矛盾…",
        multiline: true,
      },
      {
        key: "background",
        label: "背景",
        placeholder: "来自哪里，经历过什么？",
        multiline: true,
      },
      {
        key: "abilities",
        label: "能力 / 局限",
        placeholder: "擅长什么，又付出什么代价？",
        multiline: true,
      },
      {
        key: "voice",
        label: "说话方式",
        placeholder: "节奏、口头禅、避讳…",
        multiline: true,
      },
    ],
  },
  {
    title: "推动故事的部分",
    fields: [
      {
        key: "motivation",
        label: "深层动机",
        placeholder: "他真正想要什么？",
        multiline: true,
      },
      {
        key: "goals",
        label: "目标",
        placeholder: "这一阶段正在追逐什么？",
        multiline: true,
      },
      {
        key: "conflict_fears",
        label: "冲突 / 恐惧",
        placeholder: "阻碍和最害怕失去的是什么？",
        multiline: true,
      },
      {
        key: "arc",
        label: "人物弧",
        placeholder: "他会如何改变？",
        multiline: true,
      },
    ],
  },
];

function characterPayload(character: CharacterCard): Record<string, unknown> {
  return {
    name: character.name.trim() || "未命名人物",
    aliases: character.aliases,
    role: character.role || "",
    age: character.age || "",
    gender: character.gender || "",
    pronouns: character.pronouns || "",
    appearance: character.appearance || "",
    personality: character.personality || "",
    motivation: character.motivation || "",
    goals: character.goals || "",
    conflict_fears: character.conflict_fears || "",
    occupation: character.occupation || "",
    background: character.background || "",
    abilities: character.abilities || "",
    arc: character.arc || "",
    voice: character.voice || "",
    tags: character.tags,
    custom_fields: character.custom_fields,
    // Clicking manual save is an explicit confirmation. Agent proposals stay
    // pending until applied; a saved card is active unless it was already
    // confirmed, which should remain confirmed.
    status: character.status === "confirmed" ? "confirmed" : "active",
    image_media_id: character.image_media_id || null,
    source_type: "manual",
    ...(character.version ? { expected_version: character.version } : {}),
  };
}

function fieldValue(
  character: CharacterCard,
  key: keyof CharacterCard,
): string {
  const value = character[key];
  if (Array.isArray(value)) return value.join("、");
  if (value === undefined || value === null) return "";
  return String(value);
}

function patchPath(path: string) {
  return path.replace(/^(character|人物)\.?/, "").replace(/^profile\.?/, "");
}

function applyCharacterPatch(
  character: CharacterCard,
  patch: AgentPatch,
): CharacterCard {
  const key = patchPath(patch.path) as keyof CharacterCard;
  if (!(key in character)) return character;
  if (key === "aliases" || key === "tags") {
    const value = Array.isArray(patch.value)
      ? patch.value.map(String)
      : String(patch.value ?? "")
          .split(/[、,，\n]/)
          .map((item) => item.trim())
          .filter(Boolean);
    return { ...character, [key]: value } as CharacterCard;
  }
  if (
    typeof character[key] === "object" &&
    key !== "portrait" &&
    key !== "custom_fields"
  ) {
    return character;
  }
  return { ...character, [key]: String(patch.value ?? "") } as CharacterCard;
}

function isCharacterProposal(proposal: AssistantProposal) {
  return (
    proposal.target.type === "character" ||
    proposal.target_type === "character" ||
    String(proposal.operation || "").includes("character")
  );
}

function isGraphProposal(proposal: AssistantProposal) {
  const operation = String(proposal.operation || "").toLowerCase();
  const targetType = String(
    proposal.target_type || proposal.target.type || "",
  ).toLowerCase();
  return (
    targetType.includes("graph") ||
    targetType.includes("thread") ||
    targetType.includes("relation") ||
    targetType.includes("relationship") ||
    operation.includes("graph") ||
    operation.includes("edge") ||
    operation.includes("relation")
  );
}

function targetsCharacter(
  proposal: AssistantProposal,
  character: CharacterCard,
) {
  if (!isCharacterProposal(proposal)) return false;
  const targetId = proposal.target_id || proposal.target.id;
  return (
    !targetId ||
    targetId === "new-character" ||
    character.id === "new-character" ||
    targetId === character.id
  );
}

function proposalWithPatch(
  proposal: AssistantProposal,
  patch: AgentPatch,
): AssistantProposal {
  const normalizedPath = patchPath(patch.path);
  const patches = [
    ...proposal.patches.filter(
      (item) => patchPath(item.path) !== normalizedPath,
    ),
    patch,
  ];
  return { ...proposal, patches };
}

function characterAgentDrafts(
  character: CharacterCard | null,
  proposals: AssistantProposal[],
  manualPaths: Set<string>,
): Record<string, AgentFieldDraft> {
  if (!character) return {};
  const result: Record<string, AgentFieldDraft> = {};
  proposals
    .filter(
      (proposal) =>
        isPreviewProposal(proposal) && targetsCharacter(proposal, character),
    )
    .forEach((proposal) => {
      proposal.patches.forEach((patch) => {
        const path = patchPath(patch.path);
        if (!(path in character)) return;
        result[path] = {
          proposalId: proposal.id,
          label: patch.label || path,
          status: proposal.status,
          before: fieldValue(character, path as keyof CharacterCard),
          value: patch.value,
          conflict: manualPaths.has(path),
        };
      });
    });
  return result;
}

function proposalDraftCharacter(
  projectId: string,
  proposal: AssistantProposal,
): CharacterCard | null {
  if (!isCharacterProposal(proposal) || !isPreviewProposal(proposal))
    return null;
  if (
    proposal.target_id ||
    (proposal.target.id && proposal.target.id !== "new-character")
  )
    return null;
  return proposal.patches.reduce<CharacterCard>(
    (card, patch) => applyCharacterPatch(card, patch),
    {
      ...emptyCharacter(projectId),
      id: `agent-draft-${proposal.id}`,
      status: "pending",
    } as CharacterCard,
  );
}

function chapterPatchValues(proposal: AssistantProposal) {
  return Object.fromEntries(
    proposal.patches.map((patch) => [patchPath(patch.path), patch.value]),
  ) as Record<string, unknown>;
}

export function chapterAgentDraft(
  chapter: Pick<Chapter, "id"> | null,
  content: string,
  proposals: AssistantProposal[],
): ChapterAgentDraft | null {
  if (!chapter) return null;
  for (const proposal of [...proposals].reverse()) {
    if (!isPreviewProposal(proposal)) continue;
    const operation = String(proposal.operation || "").toLowerCase();
    const targetType = String(
      proposal.target_type || proposal.target.type || "",
    ).toLowerCase();
    if (!targetType.includes("chapter") && !operation.includes("chapter")) {
      continue;
    }
    const patch = chapterPatchValues(proposal);
    const patchChapterId = String(
      patch.chapter_id ?? patch.chapterId ?? "",
    );
    const proposalChapterId = String(
      proposal.target_id || proposal.target.id || patchChapterId || "",
    );
    if (
      (proposalChapterId && proposalChapterId !== chapter.id) &&
      patchChapterId !== chapter.id
    ) {
      continue;
    }
    const directPatch = proposal.patches.find((item) =>
      ["new_content", "newContent"].includes(patchPath(item.path)),
    );
    const replacementPatch = proposal.patches.find((item) =>
      ["replacement", "new_text", "newText", "content"].includes(
        patchPath(item.path),
      ),
    );
    const directContent = directPatch?.value;
    const replacementValue = replacementPatch?.value;
    if (typeof directContent !== "string" && typeof replacementValue !== "string") {
      continue;
    }
    const startValue = Number(
      patch.selection_start ?? patch.selectionStart ?? patch.start ?? 0,
    );
    const endValue = Number(
      patch.selection_end ?? patch.selectionEnd ?? patch.end ?? content.length,
    );
    const start = Number.isFinite(startValue)
      ? Math.max(0, Math.min(content.length, startValue))
      : 0;
    const end = Number.isFinite(endValue)
      ? Math.max(start, Math.min(content.length, endValue))
      : content.length;
    const replacement =
      typeof directContent === "string"
        ? directContent
        : String(replacementValue || "");
    const after =
      typeof directContent === "string"
        ? directContent
        : content.slice(0, start) + replacement + content.slice(end);
    return {
      proposalId: proposal.id,
      summary: proposal.summary,
      status: proposal.status,
      before: content,
      after,
      replacement,
      editPath: String((directPatch || replacementPatch)?.path || "replacement"),
      editValue:
        typeof directContent === "string" ? directContent : replacement,
      editsWholeChapter: typeof directContent === "string",
      start,
      end,
    };
  }
  return null;
}

function findGraphNode(
  graph: StoryGraph,
  value: unknown,
): StoryGraphNode | undefined {
  if (!value) return undefined;
  const raw =
    typeof value === "object" && value
      ? String(
          (value as Record<string, unknown>).node_id ||
            (value as Record<string, unknown>).character_id ||
            (value as Record<string, unknown>).id ||
            (value as Record<string, unknown>).name ||
            "",
        )
      : String(value);
  return graph.nodes.find(
    (node) =>
      node.id === raw ||
      node.ref_id === raw ||
      node.character_id === raw ||
      node.label === raw,
  );
}

const GRAPH_NODE_GAP_X = 340;
const GRAPH_NODE_GAP_Y = 150;
const GRAPH_LAYOUT_STEP_X = 390;
const GRAPH_LAYOUT_STEP_Y = 190;

function graphPositionCollides(
  position: { x: number; y: number },
  occupied: Array<{ x: number; y: number }>,
) {
  return occupied.some(
    (item) =>
      Math.abs(item.x - position.x) < GRAPH_NODE_GAP_X &&
      Math.abs(item.y - position.y) < GRAPH_NODE_GAP_Y,
  );
}

function nextOpenGraphPosition(
  occupied: Array<{ x: number; y: number }>,
) {
  for (let index = 0; index < 240; index += 1) {
    const columns = Math.max(2, Math.min(4, Math.ceil(Math.sqrt(occupied.length + 1))));
    const row = Math.floor(index / columns);
    const column = index % columns;
    const candidate = {
      x: 80 + column * GRAPH_LAYOUT_STEP_X,
      y: 80 + row * GRAPH_LAYOUT_STEP_Y,
    };
    if (!graphPositionCollides(candidate, occupied)) return candidate;
  }
  return { x: 80, y: 80 + occupied.length * GRAPH_LAYOUT_STEP_Y };
}

export function spreadOverlappingGraphNodes(
  nodes: StoryGraphNode[],
  edges: StoryGraphEdge[] = [],
): StoryGraphNode[] {
  const originals = nodes.map((node) => ({
    x: Number.isFinite(node.position?.x) ? node.position.x : 0,
    y: Number.isFinite(node.position?.y) ? node.position.y : 0,
  }));
  const hasNodeCollision = originals.some((position, index) =>
    graphPositionCollides(position, originals.slice(0, index)),
  );
  const positionById = new Map(
    nodes.map((node, index) => [node.id, originals[index]]),
  );
  const hasEdgeThroughNode = edges.some((edge) => {
    const source = positionById.get(edge.source);
    const target = positionById.get(edge.target);
    if (!source || !target) return false;
    const dx = target.x - source.x;
    const dy = target.y - source.y;
    const distanceSquared = dx * dx + dy * dy;
    if (distanceSquared < 1) return false;
    return nodes.some((node) => {
      if (node.id === edge.source || node.id === edge.target) return false;
      const position = positionById.get(node.id);
      if (!position) return false;
      const projection =
        ((position.x - source.x) * dx + (position.y - source.y) * dy) /
        distanceSquared;
      if (projection <= 0.12 || projection >= 0.88) return false;
      const projectedX = source.x + projection * dx;
      const projectedY = source.y + projection * dy;
      return (
        Math.abs(position.x - projectedX) < GRAPH_NODE_GAP_X * 0.58 &&
        Math.abs(position.y - projectedY) < GRAPH_NODE_GAP_Y * 0.72
      );
    });
  });
  const needsLayout = hasNodeCollision || hasEdgeThroughNode;
  if (!needsLayout) return nodes;

  const byId = new Map(nodes.map((node, index) => [node.id, index]));
  const outgoing = new Map<string, string[]>();
  const indegree = new Map(nodes.map((node) => [node.id, 0]));
  edges.forEach((edge) => {
    if (!byId.has(edge.source) || !byId.has(edge.target)) return;
    outgoing.set(edge.source, [...(outgoing.get(edge.source) || []), edge.target]);
    indegree.set(edge.target, (indegree.get(edge.target) || 0) + 1);
  });
  const ranks = new Map<string, number>();
  const queue = nodes
    .filter((node) => (indegree.get(node.id) || 0) === 0)
    .map((node) => node.id);
  queue.forEach((id) => ranks.set(id, 0));
  while (queue.length) {
    const source = queue.shift() as string;
    const sourceRank = ranks.get(source) || 0;
    (outgoing.get(source) || []).forEach((target) => {
      ranks.set(target, Math.max(ranks.get(target) || 0, sourceRank + 1));
      indegree.set(target, (indegree.get(target) || 0) - 1);
      if ((indegree.get(target) || 0) === 0) queue.push(target);
    });
  }
  nodes.forEach((node, index) => {
    if (!ranks.has(node.id)) ranks.set(node.id, edges.length ? index % 3 : 0);
  });
  const layers = new Map<number, StoryGraphNode[]>();
  nodes.forEach((node) => {
    const rank = ranks.get(node.id) || 0;
    layers.set(rank, [...(layers.get(rank) || []), node]);
  });
  const positions = new Map<string, { x: number; y: number }>();
  if (!edges.length) {
    const columns = Math.max(2, Math.min(4, Math.ceil(Math.sqrt(nodes.length))));
    nodes.forEach((node, index) => {
      positions.set(node.id, {
        x: 80 + (index % columns) * GRAPH_LAYOUT_STEP_X,
        y: 80 + Math.floor(index / columns) * GRAPH_LAYOUT_STEP_Y,
      });
    });
  } else {
    [...layers.entries()]
      .sort(([left], [right]) => left - right)
      .forEach(([rank, layer]) => {
        const verticalOffset =
          Math.max(0, (nodes.length - layer.length) * 18) +
          (rank % 2 === 1 ? Math.round(GRAPH_LAYOUT_STEP_Y * 0.78) : 0);
        layer.forEach((node, index) => {
          positions.set(node.id, {
            x: 80 + rank * GRAPH_LAYOUT_STEP_X,
            y: 80 + verticalOffset + index * GRAPH_LAYOUT_STEP_Y,
          });
        });
      });
  }
  const occupied: Array<{ x: number; y: number }> = [];
  return nodes.map((node) => {
    let position = positions.get(node.id) || nextOpenGraphPosition(occupied);
    if (graphPositionCollides(position, occupied)) {
      position = nextOpenGraphPosition(occupied);
    }
    occupied.push(position);
    return { ...node, position };
  });
}

export function graphWithAgentDrafts(
  graph: StoryGraph,
  proposals: AssistantProposal[],
): StoryGraph {
  const nodes = graph.nodes.map((node) => ({
    ...node,
    data: { ...(node.data || {}) },
  }));
  const edges = graph.edges.map((edge) => ({
    ...edge,
    data: { ...(edge.data || {}) },
  }));
  const working: StoryGraph = { ...graph, nodes, edges };
  const ensureDraftEndpoint = (
    value: unknown,
    proposal: AssistantProposal,
    endpointIndex: number,
  ) => {
    const existing = findGraphNode(working, value);
    if (existing) return existing;
    const label =
      typeof value === "object" && value
        ? String(
            (value as Record<string, unknown>).name ||
              (value as Record<string, unknown>).label ||
              (value as Record<string, unknown>).id ||
              "",
          ).trim()
        : String(value || "").trim();
    if (!label) return undefined;
    const endpoint: StoryGraphNode = {
      id: `agent-draft-endpoint-${textHash(label)}`,
      type: "character",
      label,
      subtitle: "关系草稿端点",
      status: proposal.status === "building" ? "Agent 制作中" : "Agent 草稿",
      position: {
        x: 90 + (endpointIndex % 3) * GRAPH_LAYOUT_STEP_X,
        y: 90 + Math.floor(endpointIndex / 3) * GRAPH_LAYOUT_STEP_Y,
      },
      data: {
        agentDraft: true,
        agentEndpointDraft: true,
        sourceProposalId: proposal.id,
        draftStatus: proposal.status,
      },
    };
    working.nodes.push(endpoint);
    return endpoint;
  };
  const previewRows = proposals.filter(isPreviewProposal);
  // Provider/list responses are commonly newest-first, which puts a
  // relationship before the two character proposals it references. Build
  // every node first, then resolve edge names against that complete draft
  // graph so the canvas and the accessible relation table stay equivalent.
  const orderedRows = [
    ...previewRows.filter(
      (proposal) =>
        !String(proposal.operation || "").toLowerCase().includes("graph_edge"),
    ),
    ...previewRows.filter((proposal) =>
      String(proposal.operation || "").toLowerCase().includes("graph_edge"),
    ),
  ];
  orderedRows
    .forEach((proposal, index) => {
      const operation = String(proposal.operation || "");
      const patch = Object.fromEntries(
        proposal.patches.map((item) => [patchPath(item.path), item.value]),
      );
      if (isCharacterProposal(proposal)) {
        const targetId = proposal.target_id || proposal.target.id;
        const existing = targetId
          ? working.nodes.find(
              (node) =>
                node.character_id === targetId || node.ref_id === targetId,
            )
          : undefined;
        if (existing) {
          existing.label = String(patch.name ?? existing.label);
          existing.subtitle = String(patch.role ?? existing.subtitle ?? "");
          existing.data = {
            ...(existing.data || {}),
            agentDraft: true,
            proposalId: proposal.id,
            draftPatches: proposalUpdatePatches(proposal),
            draftStatus: proposal.status,
          };
          existing.status =
            proposal.status === "building" ? "Agent 制作中" : "Agent 草稿";
        } else {
          working.nodes.push({
            id: `agent-draft-node-${proposal.id}`,
            type: "character",
            label: String(patch.name || "Agent 建议人物"),
            subtitle: String(patch.role || patch.motivation || "资料生成中"),
            status:
              proposal.status === "building" ? "Agent 制作中" : "Agent 草稿",
            position: {
              x: 90 + (index % 3) * GRAPH_LAYOUT_STEP_X,
              y: 90 + Math.floor(index / 3) * GRAPH_LAYOUT_STEP_Y,
            },
            data: {
              agentDraft: true,
              proposalId: proposal.id,
              draftPatches: proposalUpdatePatches(proposal),
              draftStatus: proposal.status,
            },
          });
        }
        return;
      }
      if (operation.includes("graph_node")) {
        const targetId = proposal.target_id || proposal.target.id;
        const existing = targetId
          ? working.nodes.find((node) => node.id === targetId)
          : undefined;
        if (existing) {
          existing.label = String(patch.label ?? existing.label);
          existing.subtitle = String(patch.subtitle ?? existing.subtitle ?? "");
          existing.data = {
            ...(existing.data || {}),
            ...patch,
            agentDraft: true,
            proposalId: proposal.id,
            draftPatches: proposalUpdatePatches(proposal),
            draftStatus: proposal.status,
          };
          existing.status =
            proposal.status === "building" ? "Agent 制作中" : "Agent 草稿";
        } else {
          const rawType = String(patch.node_type || patch.type || "event");
          const type: StoryGraphNode["type"] =
            rawType === "character" || rawType === "thread" ? rawType : "event";
          working.nodes.push({
            id: `agent-draft-node-${proposal.id}`,
            type,
            label: String(patch.label || patch.name || "Agent 建议节点"),
            subtitle: String(patch.subtitle || "资料生成中"),
            status:
              proposal.status === "building" ? "Agent 制作中" : "Agent 草稿",
            position: {
              x: 90 + (index % 3) * GRAPH_LAYOUT_STEP_X,
              y: 90 + Math.floor(index / 3) * GRAPH_LAYOUT_STEP_Y,
            },
            data: {
              ...patch,
              agentDraft: true,
              proposalId: proposal.id,
              draftPatches: proposalUpdatePatches(proposal),
              draftStatus: proposal.status,
            },
          });
        }
        return;
      }
      if (operation.includes("graph_edge")) {
        const sourceValue =
          patch.source_node_id ||
          patch.source_character_id ||
          patch.source_character ||
          patch.source_name ||
          patch.source ||
          patch.from;
        const targetValue =
          patch.target_node_id ||
          patch.target_character_id ||
          patch.target_character ||
          patch.target_name ||
          patch.target ||
          patch.to;
        // Relationship patches can arrive before their endpoint nodes. Keep
        // temporary endpoints in the live canvas until the complete batch is
        // persisted, so the user can watch the graph form without flicker.
        const source = ensureDraftEndpoint(
          sourceValue,
          proposal,
          working.nodes.length,
        );
        const target = ensureDraftEndpoint(
          targetValue,
          proposal,
          working.nodes.length,
        );
        if (!source || !target || source.id === target.id) return;
        working.edges.push({
          id: `agent-draft-edge-${proposal.id}`,
          source: source.id,
          target: target.id,
          label: String(
            patch.label || patch.relation_type || patch.relation || "建议关系",
          ),
          kind: String(patch.relation_type || patch.relation || "relationship"),
          direction: patch.directed === false ? "undirected" : "directed",
          status: "draft",
          data: {
            ...patch,
            agentDraft: true,
            proposalId: proposal.id,
            draftPatches: proposalUpdatePatches(proposal),
            draftStatus: proposal.status,
          },
        });
      }
    });
  return {
    ...working,
    nodes: spreadOverlappingGraphNodes(working.nodes, working.edges),
  };
}

export type AgentBuildSummary = {
  total: number;
  readyCount: number;
  building: boolean;
  chapterCount: number;
  characterCount: number;
  graphProposalCount: number;
  nodeCount: number;
  edgeCount: number;
  patchCount: number;
};

export function summarizeAgentBuild(
  proposals: AssistantProposal[],
  graph: StoryGraph,
): AgentBuildSummary {
  const previewProposals = proposals.filter(isPreviewProposal);
  const structureProposals = previewProposals.filter(
    (proposal) => isCharacterProposal(proposal) || isGraphProposal(proposal),
  );
  return {
    total: previewProposals.length,
    readyCount: previewProposals.filter(
      (proposal) => proposal.status === "proposed",
    ).length,
    building: previewProposals.some(
      (proposal) => proposal.status === "building",
    ),
    chapterCount: previewProposals.filter((proposal) => {
      const operation = String(proposal.operation || "").toLowerCase();
      const type = String(
        proposal.target_type || proposal.target.type || "",
      ).toLowerCase();
      return operation.includes("chapter") || type.includes("chapter");
    }).length,
    characterCount: structureProposals.filter(
      (proposal) => isCharacterProposal(proposal) && !isGraphProposal(proposal),
    ).length,
    graphProposalCount: structureProposals.filter(isGraphProposal).length,
    nodeCount: graph.nodes.filter((node) => node.data?.agentDraft).length,
    edgeCount: graph.edges.filter((edge) => edge.data?.agentDraft).length,
    patchCount: previewProposals.reduce(
      (total, proposal) => total + proposal.patches.length,
      0,
    ),
  };
}

function notifyFallback(
  onNotice: StoryStudioProps["onNotice"],
  tone: NoticeTone,
  message: string,
) {
  onNotice?.(tone, message);
}

function formatDate(value?: string) {
  if (!value) return "刚刚";
  return value.replace("T", " ").slice(0, 16);
}

function CharacterPortrait({
  character,
  large = false,
}: {
  character: CharacterCard;
  large?: boolean;
}) {
  if (character.portrait?.url) {
    return (
      <img
        className={large ? "character-portrait large" : "character-portrait"}
        src={character.portrait.url}
        alt={character.portrait.alt || `${character.name || "人物"}头像`}
      />
    );
  }
  return (
    <span
      className={
        large
          ? "character-portrait character-portrait-placeholder large"
          : "character-portrait character-portrait-placeholder"
      }
      aria-hidden="true"
    >
      {(character.name || "人").slice(0, 1)}
    </span>
  );
}

function CharacterCardView({
  character,
  onOpen,
}: {
  character: CharacterCard;
  onOpen: () => void;
}) {
  return (
    <motion.article
      layoutId={`character-card-${character.id}`}
      className="character-card"
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpen();
        }
      }}
      aria-label={`打开人物${character.name || "未命名人物"}`}
    >
      <div className="character-card-image">
        <CharacterPortrait character={character} />
        <span className={`character-card-status status-${character.status}`}>
          {character.status === "confirmed"
            ? "已入典"
            : character.status === "active"
              ? "已生效"
              : character.status === "needs_review"
                ? "需整理"
                : "草稿"}
        </span>
      </div>
      <div className="character-card-copy">
        <span className="eyebrow">人物资料</span>
        <h3>{character.name || "未命名人物"}</h3>
        <p>
          {character.role ||
            character.motivation ||
            character.goals ||
            "还没有角色摘要。"}
        </p>
        <div className="character-card-tags">
          {(character.tags.length ? character.tags : ["待补全"])
            .slice(0, 3)
            .map((tag) => (
              <span key={tag}>{tag}</span>
            ))}
        </div>
      </div>
      <span className="character-card-open">
        <ArrowRight size={15} />
      </span>
    </motion.article>
  );
}

function CharacterDetailOverlay({
  character,
  onClose,
}: {
  character: CharacterCard;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const focusables = layerRef.current?.querySelectorAll<HTMLElement>(
        "button, [href], input, textarea, select, [tabindex]:not([tabindex='-1'])",
      );
      if (!focusables?.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      previous?.focus();
    };
  }, [onClose]);
  return (
    <motion.div
      ref={layerRef}
      className="character-detail-layer"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="character-detail-title"
    >
      <button
        className="character-detail-scrim"
        onClick={onClose}
        aria-label="关闭人物详情"
      />
      <motion.article
        layoutId={`character-card-${character.id}`}
        className="character-detail-card"
        transition={
          reduceMotion
            ? { duration: 0 }
            : { type: "spring", stiffness: 280, damping: 28 }
        }
      >
        <div className="character-detail-hero">
          <CharacterPortrait character={character} large />
          <div>
            <span className="eyebrow">
              人物资料 · {character.status === "confirmed" ? "已生效" : character.status === "needs_review" ? "需整理" : "草稿"}
            </span>
            <h2 id="character-detail-title">
              {character.name || "未命名人物"}
            </h2>
            <p>{character.role || "尚未填写身份"}</p>
          </div>
          <button
            ref={closeRef}
            className="quiet-icon"
            onClick={onClose}
            aria-label="关闭人物详情"
          >
            <X size={17} />
          </button>
        </div>
        <div className="character-detail-body">
          <div className="character-detail-stats">
            <span>
              <small>别名</small>
              <strong>{character.aliases.join(" / ") || "—"}</strong>
            </span>
            <span>
              <small>年龄</small>
              <strong>{character.age || "—"}</strong>
            </span>
            <span>
              <small>称谓</small>
              <strong>{character.pronouns || "—"}</strong>
            </span>
          </div>
          <div className="character-detail-grid">
            {fieldGroups
              .flatMap((group) => group.fields)
              .filter(
                (field) =>
                  field.key !== "name" &&
                  field.key !== "aliases" &&
                  fieldValue(character, field.key),
              )
              .map((field) => (
                <section key={String(field.key)}>
                  <span>{field.label}</span>
                  <p>{fieldValue(character, field.key)}</p>
                </section>
              ))}
          </div>
          <div className="character-detail-footer">
            <span>
              <CheckCircle2 size={13} /> 设定与正文保持项目隔离
            </span>
            <span>更新于 {formatDate(character.updated_at)}</span>
          </div>
        </div>
      </motion.article>
    </motion.div>
  );
}

function CharacterImagePicker({
  character,
  onFile,
  onRemove,
  busy,
}: {
  character: CharacterCard;
  onFile: (file: File) => void;
  onRemove: () => void;
  busy: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="character-image-picker">
      <div className="character-image-preview">
        <CharacterPortrait character={character} large />
      </div>
      <div>
        <strong>人物肖像</strong>
        <p>支持 JPG、PNG、WebP，单张不超过 10 MB。</p>
        <div className="character-image-actions">
          <button
            type="button"
            className="button button-secondary button-small"
            onClick={() => inputRef.current?.click()}
            disabled={busy}
          >
            <Upload size={13} /> {character.portrait ? "更换图片" : "上传图片"}
          </button>
          {character.portrait && (
            <button
              type="button"
              className="text-button text-danger"
              onClick={onRemove}
              disabled={busy}
            >
              <Trash2 size={13} /> 移除
            </button>
          )}
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="visually-hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onFile(file);
          event.target.value = "";
        }}
      />
    </div>
  );
}

function CharacterForm({
  character,
  onChange,
  onSave,
  onUpload,
  onRemovePortrait,
  busy,
  agentDrafts,
}: {
  character: CharacterCard;
  onChange: (next: CharacterCard, path?: string) => void;
  onSave: () => void;
  onUpload: (file: File) => void;
  onRemovePortrait: () => void;
  busy: boolean;
  agentDrafts: Record<string, AgentFieldDraft>;
}) {
  const update = (key: keyof CharacterCard, value: string) => {
    if (key === "aliases" || key === "tags") {
      onChange(
        {
          ...character,
          [key]: value
            .split(/[、,，\n]/)
            .map((item) => item.trim())
            .filter(Boolean),
        } as CharacterCard,
        String(key),
      );
    } else
      onChange({ ...character, [key]: value } as CharacterCard, String(key));
  };
  const [customKey, setCustomKey] = useState("");
  const [customValue, setCustomValue] = useState("");
  const addCustom = () => {
    const key = customKey.trim();
    if (!key) return;
    onChange(
      {
        ...character,
        custom_fields: { ...character.custom_fields, [key]: customValue },
      },
      `custom_fields.${key}`,
    );
    setCustomKey("");
    setCustomValue("");
  };
  return (
    <div className="character-form-shell">
      <CharacterImagePicker
        character={character}
        onFile={onUpload}
        onRemove={onRemovePortrait}
        busy={busy}
      />
      {fieldGroups.map((group) => (
        <section className="character-form-group" key={group.title}>
          <div className="character-form-group-head">
            <span className="eyebrow">{group.title}</span>
            <small>手动填写，或在右侧让 Agent 提建议</small>
          </div>
          <div className="character-form-table">
            {group.fields.map((field) => {
              const path = String(field.key);
              const draft = agentDrafts[path];
              const draftValue = draft
                ? Array.isArray(draft.value)
                  ? draft.value.join("、")
                  : String(draft.value ?? "")
                : "";
              return (
                <label
                  className={`character-field ${draft ? "is-agent-updated" : ""} ${draft?.conflict ? "has-agent-conflict" : ""}`}
                  key={path}
                >
                  <span>{field.label}</span>
                  {field.multiline ? (
                    <textarea
                      rows={3}
                      value={fieldValue(character, field.key)}
                      onChange={(event) =>
                        update(field.key, event.target.value)
                      }
                      placeholder={field.placeholder}
                    />
                  ) : (
                    <input
                      value={fieldValue(character, field.key)}
                      onChange={(event) =>
                        update(field.key, event.target.value)
                      }
                      placeholder={field.placeholder}
                    />
                  )}
                  {draft && (
                    <div className="agent-field-draft">
                      <em>
                        <Sparkles size={11} /> Agent 草稿
                        {draft.conflict ? " · 与手动编辑冲突" : ""}
                      </em>
                      <small>
                        <del>{draft.before || "空白"}</del>
                        <ArrowRight size={11} />
                        <strong>{draftValue || "空白"}</strong>
                      </small>
                      <span className="agent-draft-batch-hint">
                        {draft.status === "building" ? "Agent 正在补全" : "即将自动保存"}
                      </span>
                    </div>
                  )}
                </label>
              );
            })}
          </div>
        </section>
      ))}
      <section className="character-form-group">
        <div className="character-form-group-head">
          <span className="eyebrow">标签与自定义字段</span>
          <small>给这张卷宗留下你的索引</small>
        </div>
        <label className="character-field">
          <span>标签</span>
          <input
            value={character.tags.join("、")}
            onChange={(event) => update("tags", event.target.value)}
            placeholder="主角、灯塔、秘密"
          />
        </label>
        <div className="custom-field-add">
          <input
            value={customKey}
            onChange={(event) => setCustomKey(event.target.value)}
            placeholder="字段名，例如：秘密"
          />
          <input
            value={customValue}
            onChange={(event) => setCustomValue(event.target.value)}
            placeholder="字段内容"
          />
          <button
            type="button"
            className="button button-secondary button-small"
            onClick={addCustom}
          >
            <Plus size={13} /> 添加字段
          </button>
        </div>
        {Object.entries(character.custom_fields).map(([key, value]) => (
          <div className="custom-field-row" key={key}>
            <strong>{key}</strong>
            <input
              value={value}
              onChange={(event) =>
                onChange(
                  {
                    ...character,
                    custom_fields: {
                      ...character.custom_fields,
                      [key]: event.target.value,
                    },
                  },
                  `custom_fields.${key}`,
                )
              }
            />
            <button
              type="button"
              className="quiet-icon"
              onClick={() => {
                const next = { ...character.custom_fields };
                delete next[key];
                onChange(
                  { ...character, custom_fields: next },
                  `custom_fields.${key}`,
                );
              }}
              aria-label={`删除${key}`}
            >
              <X size={13} />
            </button>
          </div>
        ))}
      </section>
      <div className="character-form-footer">
        <span>
          <CheckCircle2 size={13} /> Agent 改动会自动写入并保存
        </span>
        <button
          type="button"
          className="button button-primary"
          onClick={onSave}
          disabled={busy}
        >
          {busy ? <Loader2 size={14} className="spin" /> : <Check size={14} />}{" "}
          {busy ? "保存中…" : "保存人物卷宗"}
        </button>
      </div>
    </div>
  );
}

type AgentCharacterDraft = {
  proposal: AssistantProposal;
  character: CharacterCard;
};

function AgentCharacterDraftCard({
  proposal,
  character,
}: AgentCharacterDraft) {
  const patches = proposal.patches.slice(0, 6);
  const building = proposal.status === "building";
  return (
    <article
      className={`character-card character-card-agent-draft${building ? " is-agent-building" : ""}`}
      aria-label={`${character.name || "未命名人物"} Agent 草稿`}
    >
      <div className="character-card-image">
        <CharacterPortrait character={character} />
        <span className="character-card-status status-pending">
          {building ? "制卡中" : "Agent 草稿"}
        </span>
      </div>
      <div className="character-card-copy">
        <h3>{character.name || "未命名人物"}</h3>
        <p>
          {character.role || character.motivation || "正在形成的人物建议"}
        </p>
        {patches.length ? (
          <dl className="character-draft-fields">
            {patches.map((patch) => {
              const path = patch.path;
              const value = Array.isArray(patch.value)
                  ? patch.value.join("、")
                  : String(patch.value ?? "");
              return (
                <div key={path}>
                  <dt>{patch.label || patchPath(path)}</dt>
                  <dd>{value || "空白"}</dd>
                </div>
              );
            })}
          </dl>
        ) : (
          <div
            className="character-draft-writing"
            aria-label="Agent 正在填写人物字段"
          >
            <span />
            <span />
            <span />
          </div>
        )}
        <span className="character-draft-progress" role="status">
          {building
            ? patches.length
              ? `正在写入第 ${patches.length + 1} 项资料…`
              : "正在起草第一项资料…"
            : `${proposal.patches.length} 项资料正在自动保存`}
        </span>
        <small>
          {building
            ? "字段到达时会逐项填入这张卡片"
            : "资料已生成，正在自动写入人物卷宗"}
        </small>
      </div>
    </article>
  );
}

function CharacterGallery({
  characters,
  draftCharacters = [],
  onOpen,
  onCreate,
}: {
  characters: CharacterCard[];
  draftCharacters?: AgentCharacterDraft[];
  onOpen: (character: CharacterCard) => void;
  onCreate: () => void;
}) {
  return (
    <section
      className="character-gallery"
      aria-labelledby="character-gallery-title"
    >
      <div className="character-gallery-head">
        <div>
          <span className="eyebrow">人物卡片</span>
          <h3 id="character-gallery-title">人物卡片</h3>
          <p>点击卡片展卷查看；选择表格继续编辑。</p>
        </div>
        <button
          type="button"
          className="button button-secondary button-small"
          onClick={onCreate}
        >
          <Plus size={13} /> 新增卡片
        </button>
      </div>
      {characters.length || draftCharacters.length ? (
        <div className="character-gallery-grid">
          {characters.map((character) => (
            <CharacterCardView
              character={character}
              key={character.id}
              onOpen={() => onOpen(character)}
            />
          ))}
          {draftCharacters.map(({ proposal, character }) => (
            <AgentCharacterDraftCard
              key={proposal.id}
              proposal={proposal}
              character={character}
            />
          ))}
        </div>
      ) : (
        <div className="character-gallery-empty">
          <UserRound size={17} />
          <span>还没有人物卡片</span>
          <small>先写下一个名字，或让 Agent 从故事里找出第一位人物。</small>
        </div>
      )}
    </section>
  );
}

function fallbackGraph(
  characters: CharacterCard[],
  storyMap: StoryMap,
  activeChapter: Chapter | null,
): StoryGraph {
  const nodes: StoryGraphNode[] = characters.map((character, index) => ({
    id: `character-${character.id}`,
    type: "character",
    label: character.name || "未命名人物",
    subtitle: character.role,
    image_url: character.portrait?.url,
    status: character.status,
    position: {
      x: 80 + (index % 3) * 250,
      y: 80 + Math.floor(index / 3) * 150,
    },
    ref_id: character.id,
    character_id: character.id,
    source_refs: character.source_refs,
    data: {
      is_fallback: true,
      ref_id: character.id,
      character_id: character.id,
      source_refs: character.source_refs,
    },
    scope_chapter_id: activeChapter?.id,
  }));
  (storyMap.threads || [])
    .filter(
      (thread) =>
        !activeChapter ||
        thread.points?.some(
          (point) => point.chapter_number === activeChapter.number,
        ),
    )
    .slice(0, 6)
    .forEach((thread, index) =>
    nodes.push({
      id: `thread-${thread.id}`,
      type: "thread",
      label: thread.title,
      subtitle: thread.next_beat,
      status: thread.status,
      position: {
        x: 100 + (index % 2) * 300,
        y: 440 + Math.floor(index / 2) * 140,
      },
      ref_id: thread.id,
      plot_thread_id: thread.id,
      data: {
        is_fallback: true,
        ref_id: thread.id,
        thread_id: thread.id,
        plot_thread_id: thread.id,
      },
      scope_chapter_id: activeChapter?.id,
    }),
  );
  (storyMap.timeline || [])
    .filter(
      (event) => !activeChapter || event.chapter_id === activeChapter.id,
    )
    .slice(0, 8)
    .forEach((event, index) =>
    nodes.push({
      id: `event-${event.id}`,
      type: "event",
      label: event.title,
      subtitle: event.date_label || event.description,
      status: event.status,
      position: {
        x: 680 + (index % 2) * 260,
        y: 80 + Math.floor(index / 2) * 150,
      },
      ref_id: event.id,
      chapter_id: event.chapter_id,
      source_refs: event.source_ref ? [event.source_ref] : [],
      data: {
        is_fallback: true,
        ref_id: event.id,
        chapter_id: event.chapter_id,
        source_refs: event.source_ref ? [event.source_ref] : [],
        event_id: event.id,
      },
      scope_chapter_id: activeChapter?.id,
    }),
  );
  return { chapter_id: activeChapter?.id, nodes, edges: [] };
}

function graphNodeIdentity(node: StoryGraphNode) {
  const ref =
    node.character_id || node.plot_thread_id || node.chapter_id || node.ref_id;
  return `${node.type}:${ref || node.id}`;
}

function mergeStoryGraphs(
  persisted: StoryGraph,
  fallback: StoryGraph,
): StoryGraph {
  const nodes = [...persisted.nodes];
  const identities = new Set(nodes.map(graphNodeIdentity));
  fallback.nodes.forEach((node) => {
    const identity = graphNodeIdentity(node);
    if (identities.has(identity)) return;
    identities.add(identity);
    nodes.push(node);
  });
  const nodeIds = new Set(nodes.map((node) => node.id));
  return {
    ...persisted,
    nodes,
    edges: persisted.edges.filter(
      (edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target),
    ),
  };
}

function EmptyStoryGraph({
  onCreateChapter,
  onShowCharacters,
}: {
  onCreateChapter: () => void;
  onShowCharacters: () => void;
}) {
  return (
    <div className="studio-empty story-graph-empty">
      <Network size={22} />
      <strong>先为本章铺一张稿纸</strong>
      <p>故事图谱按章节保存。新建稿纸后，就能为本章添加人物、情节节点和关系。</p>
      <div className="manuscript-empty-actions">
        <button
          type="button"
          className="button button-primary"
          onClick={onCreateChapter}
        >
          <Plus size={14} /> 新建稿纸
        </button>
        <button
          type="button"
          className="button button-secondary"
          onClick={onShowCharacters}
        >
          <UserRound size={14} /> 先整理人物
        </button>
      </div>
    </div>
  );
}

function MemoryProposalInbox({
  projectId,
  memoryEpoch,
  onChanged,
}: {
  projectId: string;
  memoryEpoch?: number;
  onChanged: (proposals: AssistantProposal[]) => void | Promise<void>;
}) {
  const queryClient = useQueryClient();
  const proposalsQuery = useQuery({
    queryKey: ["memory-proposals", projectId],
    queryFn: () => listAssistantProposals(projectId),
    staleTime: 10_000,
  });
  const proposals = (proposalsQuery.data || []).filter(
    (proposal) => proposal.status === "proposed",
  );
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState("");
  const handledBatchRef = useRef("");

  useEffect(() => {
    if (syncing || !proposals.length) return;
    const key = proposals.map((proposal) => proposal.id).sort().join("|");
    if (handledBatchRef.current === key) return;
    handledBatchRef.current = key;
    setSyncing(true);
    setNotice("");
    void applyAssistantProposals(
      projectId,
      proposals.map((proposal) => proposal.id),
      {
        expected_memory_epoch:
          proposals[0].base_memory_epoch ?? memoryEpoch,
        expected_versions: Object.fromEntries(
          proposals
            .filter((proposal) => proposal.base_version != null)
            .map((proposal) => [
              proposal.id,
              proposal.base_version as number,
            ]),
        ),
      },
    )
      .then(async ({ proposals: applied }) => {
        queryClient.setQueryData<AssistantProposal[]>(
          ["memory-proposals", projectId],
          (current) =>
            (current || []).map((item) => {
              const next = applied.find(
                (proposal) => proposal.id === item.id,
              );
              return next
                ? {
                    ...item,
                    ...next,
                    patches: next.patches.length
                      ? next.patches
                      : item.patches,
                  }
                : item;
            }),
        );
        await onChanged(applied);
        setNotice(`已自动同步 ${applied.length || proposals.length} 项故事资料。`);
      })
      .catch((error) => {
        setNotice(
          error instanceof Error
            ? error.message
            : "故事资料自动同步失败，请刷新后重试。",
        );
      })
      .finally(() => setSyncing(false));
  }, [memoryEpoch, onChanged, projectId, proposals, queryClient, syncing]);

  if (!proposalsQuery.isLoading && !proposals.length && !syncing && !notice) {
    return null;
  }
  return (
    <section className="memory-proposal-inbox memory-auto-sync" aria-live="polite">
      <span className="memory-auto-sync-mark">
        {syncing || proposalsQuery.isLoading ? (
          <Loader2 size={14} className="spin" />
        ) : (
          <CheckCircle2 size={14} />
        )}
      </span>
      <div>
        <strong>
          {syncing || proposalsQuery.isLoading
            ? "正在自动同步故事资料"
            : "故事资料已自动同步"}
        </strong>
        <small>
          {notice || "人物、关系和情节线会直接纳入项目，无需逐项确认。"}
        </small>
      </div>
    </section>
  );
}
function textHash(value: string) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * Keep provider-side structured output out of the conversation transcript.
 *
 * Newer workers persist the natural-language reply separately from
 * proposals, but conversations created by an older worker (or by a gateway
 * that ignored the two-pass contract) can still contain a JSON/YAML
 * `proposals` tail. The proposal cards below are the review surface, so
 * rendering that machine payload in the assistant bubble only adds noise and
 * can expose implementation details to the author.
 */
export function visibleAgentMessage(content: string): string {
  const raw = String(content || "").trim();
  if (!raw) return "";

  const fenced = raw.match(/^```(?:json|jsonc)?\s*([\s\S]*?)\s*```$/i);
  const candidate = fenced?.[1]?.trim() || raw;
  try {
    const parsed = JSON.parse(candidate) as unknown;
    if (parsed && typeof parsed === "object") {
      const envelope = parsed as Record<string, unknown>;
      const reply = envelope.reply ?? envelope.message;
      if (
        typeof reply === "string" &&
        ("proposals" in envelope || "changes" in envelope)
      ) {
        return visibleAgentMessage(reply);
      }
    }
  } catch {
    // Some old provider responses are YAML-like or truncated JSON. The line
    // based fallback below still removes their proposals section safely.
  }

  const proposalsStart = raw.search(
    /(?:^|\r?\n)\s*["']?proposals?["']?\s*:/i,
  );
  if (proposalsStart >= 0) {
    const visibleLines = raw.slice(0, proposalsStart).trim().split(/\r?\n/);
    const finalLine = visibleLines[visibleLines.length - 1] || "";
    if (
      /(?:如果|若|如需|如有|when|if).*(?:提交|返回|提供|生成|结构化|申请|提案|proposal|change)/i.test(
        finalLine,
      )
    ) {
      visibleLines.pop();
    }
    return visibleLines.join("\n").trim();
  }
  return raw;
}

function assistantMessageText(content: string): string {
  const visible = visibleAgentMessage(content);
  return visible || (String(content || "").trim() ? "已生成改动，正在自动写入。" : "");
}

type LiveSendState = {
  conversationId: string;
  baselineSequence: number;
  baselineProposalIds: Set<string>;
  runId: string;
  followedProposalIds: Set<string>;
  bufferedProposals: Map<string, AssistantProposal>;
};

type LiveEventMatch = "current" | "awaiting-run" | "stale";

export function classifyLiveAgentEvent(
  event: Pick<AssistantEvent, "sequence" | "run_id">,
  conversationId: string,
  pending: Pick<LiveSendState, "conversationId" | "baselineSequence" | "runId"> | null,
  knownRunIds: ReadonlySet<string>,
): LiveEventMatch {
  if (!pending || pending.conversationId !== conversationId) return "stale";
  if (
    event.sequence > 0 &&
    event.sequence <= pending.baselineSequence
  ) {
    return "stale";
  }
  if (pending.runId) {
    return event.run_id && event.run_id !== pending.runId
      ? "stale"
      : "current";
  }
  if (event.run_id) {
    // A reconnect may replay a completed run after a new send started.
    // Runs loaded before the send are never allowed to move the workspace.
    return knownRunIds.has(event.run_id) ? "stale" : "current";
  }
  // Some older event rows omitted run_id. Hold their proposals until the POST
  // response supplies the authoritative run id instead of following a
  // historical replay immediately.
  return "awaiting-run";
}

function canFollowAgentProposal(proposal: AssistantProposal) {
  const operation = String(proposal.operation || "").toLowerCase();
  const targetType = String(
    proposal.target_type || proposal.target.type || "",
  ).toLowerCase();
  return (
    targetType.includes("chapter") ||
    targetType.includes("character") ||
    targetType.includes("thread") ||
    targetType.includes("relation") ||
    targetType.includes("graph") ||
    operation.includes("chapter") ||
    operation.includes("character") ||
    operation.includes("graph") ||
    operation.includes("relation")
  );
}

function proposalUpdatePatches(
  proposal: AssistantProposal,
  overrides?: Record<string, unknown>,
): AgentDraftPatch[] {
  return proposal.patches.map((patch) => {
    const path = patch.path;
    return {
      op: "replace",
      path,
      label: patch.label,
      value: overrides && Object.prototype.hasOwnProperty.call(overrides, path)
        ? overrides[path]
        : patch.value,
    };
  });
}

function diffPreviewText(value: string) {
  const clean = value.trim();
  return clean.length > 2400 ? `${clean.slice(0, 2400)}\n……` : clean || "（空白）";
}

function GlobalDiffWorkspace({
  project,
  chapters,
  proposals,
  onInspectChapter,
}: {
  project: Project;
  chapters: Chapter[];
  proposals: AssistantProposal[];
  onInspectChapter: (chapter: Chapter) => void;
}) {
  const [submitting, setSubmitting] = useState<"apply" | "reject" | "">("");
  const targetIds = Array.from(new Set(proposals.map((proposal) => String(
    proposal.target_id || proposal.scope_chapter_id || proposal.target.chapter_id || proposal.target.id || "",
  )))).filter((id) => chapters.some((chapter) => chapter.id === id));
  const targetQueries = useQueries({ queries: targetIds.map((id) => ({
    queryKey: ["chapters", project.id, "detail", id], queryFn: () => getChapter(id),
  })) });
  const chapterRows = chapters.map((chapter) => targetQueries.find((query) => query.data?.id === chapter.id)?.data || chapter);
  const rows = useMemo(
    () =>
      proposals
        .map((proposal) => {
          const chapterId = String(
            proposal.target_id ||
              proposal.scope_chapter_id ||
              proposal.target.chapter_id ||
              proposal.target.id ||
              "",
          );
          const chapter = chapterRows.find((item) => item.id === chapterId) || null;
          const draft = chapter && chapter.content !== undefined
            ? chapterAgentDraft(chapter, chapter.content || "", [proposal])
            : null;
          return { proposal, chapter, draft };
        })
        .sort((left, right) => {
          const leftOrder = left.chapter?.number ?? Number.MAX_SAFE_INTEGER;
          const rightOrder = right.chapter?.number ?? Number.MAX_SAFE_INTEGER;
          return leftOrder - rightOrder;
        }),
    [chapterRows, proposals],
  );
  useEffect(() => {
    if (!proposals.length) setSubmitting("");
  }, [proposals.length]);
  const ready = rows.length > 0 && targetQueries.every((query) => query.isSuccess) && rows.every(({ proposal }) => proposal.status === "proposed");
  const act = (action: "apply" | "reject") => {
    if (!ready || submitting) return;
    setSubmitting(action);
    window.dispatchEvent(
      new CustomEvent("story-studio-global-diff-action", {
        detail: {
          projectId: project.id,
          action,
          done: () => setSubmitting(""),
          proposalIds: rows.map(({ proposal }) => proposal.id),
        },
      }),
    );
  };
  return (
    <section className="global-diff-workspace" aria-label="全书改动 Diff">
      <header className="global-diff-head">
        <div>
          <span className="eyebrow">全书协作校样</span>
          <h2>逐章查看 Agent 的改动</h2>
          <p>
            核对改动后整批写入。全书协作会同时确认涉及的章节，并重新整理记忆。
          </p>
        </div>
        {rows.length > 0 && (
          <div className="global-diff-actions">
            <button
              type="button"
              className="button button-secondary"
              onClick={() => act("reject")}
              disabled={!ready || Boolean(submitting)}
            >
              <X size={14} /> {submitting === "reject" ? "正在拒绝…" : "全部拒绝"}
            </button>
            <button
              type="button"
              className="button button-primary"
              onClick={() => act("apply")}
              disabled={!ready || Boolean(submitting)}
            >
              <Check size={14} /> {submitting === "apply" ? "正在接受…" : "全部接受"}
            </button>
          </div>
        )}
      </header>
      {rows.length ? (
        <div className="global-diff-ledger">
          <div className="global-diff-sequence" aria-label="章节处理顺序">
            {rows.map(({ proposal, chapter }, index) => (
              <span
                key={proposal.id}
                className={proposal.status === "building" ? "is-writing" : "is-ready"}
              >
                <b>{String(index + 1).padStart(2, "0")}</b>
                {chapter ? `第 ${chapter.number} 章` : "全书设定"}
              </span>
            ))}
          </div>
          {rows.map(({ proposal, chapter, draft }, index) => (
            <article
              id={`global-diff-${proposal.id}`}
              className={`global-diff-sheet ${proposal.status === "building" ? "is-writing" : "is-ready"}`}
              key={proposal.id}
            >
              <header>
                <span className="global-diff-order">{String(index + 1).padStart(2, "0")}</span>
                <div>
                  <small>{chapter ? `第 ${chapter.number} 章` : "全书资料"}</small>
                  <strong>{chapter?.title || proposal.summary}</strong>
                </div>
                <span className="global-diff-state">
                  {proposal.status === "building" ? "Agent 正在修改" : "等待整批确认"}
                </span>
                {chapter && (
                  <button type="button" onClick={() => onInspectChapter(chapter)}>
                    打开稿纸 <ArrowRight size={12} />
                  </button>
                )}
              </header>
              {draft ? (
                <div className="global-diff-columns">
                  <section>
                    <span>修改前</span>
                    <pre>{diffPreviewText(draft.before)}</pre>
                  </section>
                  <section>
                    <span>修改后</span>
                    <pre>{diffPreviewText(draft.after)}</pre>
                  </section>
                </div>
              ) : (
                <div className="global-setting-diff">
                  {proposal.patches.map((patch) => (
                    <div key={`${proposal.id}-${patch.path}`}>
                      <span>{patch.label || patch.path}</span>
                      <ins>
                        {typeof patch.value === "string"
                          ? patch.value
                          : JSON.stringify(patch.value, null, 2)}
                      </ins>
                    </div>
                  ))}
                </div>
              )}
            </article>
          ))}
        </div>
      ) : (
        <div className="global-diff-empty">
          <FileDiff size={24} />
          <strong>还没有待确认的全书改动</strong>
          <p>在右侧切换到“全书协作”，告诉 Agent 需要贯穿哪些章节检查或修改。</p>
        </div>
      )}
    </section>
  );
}

function AgentLiveBuildRail({
  summary,
  activeSurface,
  workMode,
  onShowCharacters,
  onShowGraph,
}: {
  summary: AgentBuildSummary;
  activeSurface: "characters" | "graph" | null;
  workMode: AgentWorkMode;
  onShowCharacters: () => void;
  onShowGraph: () => void;
}) {
  if (!summary.total) return null;
  const graphCount = summary.nodeCount + summary.edgeCount;
  return (
    <section
      className={`agent-live-build${summary.building ? " is-building" : " is-ready"}`}
      aria-label="Agent 实时制作进度"
      aria-live="polite"
    >
      <span className="agent-live-build-mark" aria-hidden="true">
        <Sparkles size={15} />
      </span>
      <div className="agent-live-build-copy">
        <span>
          {summary.building
            ? "实时制作中"
            : workMode === "global"
              ? "本批生成完成"
              : "正在自动保存"}
        </span>
        <strong>
          {summary.building
            ? "Agent 正在把内容写进草稿"
            : workMode === "global"
              ? "内容已生成，正在等待整批确认"
              : "内容已生成，正在写入项目"}
        </strong>
        <small>
          {summary.chapterCount ? `正文 ${summary.chapterCount} · ` : ""}
          人物 {summary.characterCount} · 节点 {summary.nodeCount} · 关系 {summary.edgeCount} · 已写入 {summary.patchCount} 项
        </small>
      </div>
      <div className="agent-live-build-controls">
        <div className="agent-live-build-switch" role="group" aria-label="查看 Agent 制作内容">
          <button
            type="button"
            className={activeSurface === "characters" ? "is-active" : ""}
            onClick={onShowCharacters}
            disabled={!summary.characterCount}
          >
            <UserRound size={13} /> 人物卡 <b>{summary.characterCount}</b>
          </button>
          <button
            type="button"
            className={activeSurface === "graph" ? "is-active" : ""}
            onClick={onShowGraph}
            disabled={!graphCount && !summary.graphProposalCount}
          >
            <Network size={13} /> 故事图谱 <b>{graphCount}</b>
          </button>
        </div>
      </div>
      <span
        className="agent-live-build-progress"
        role="progressbar"
        aria-label={summary.building ? "Agent 正在生成内容" : "Agent 内容生成进度"}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={summary.building ? undefined : 100}
      >
        <i />
      </span>
    </section>
  );
}

function AgentDock({
  guide,
  onBusy,
  writing,
  activeContent,
  onEditorProvider,
  hasLocalDraft,
  permission,
  project,
  target,
  character,
  chapters,
  activeChapter,
  onChapter,
  assistantProvider,
  assistantProviders = [],
  onProposalPreview,
  onProposalDismiss,
  onFollowProposal,
  onProposalApplied,
  graph,
  mobileVisible = true,
  autoOpen = false,
  onNotice,
  workMode,
  onWorkModeChange,
  onOpenGlobalDiff,
  onMemoryRun,
}: {
  writing: Writing;
  guide?: GuideAction;
  onBusy: (busy: boolean) => void;
  activeContent: string;
  onEditorProvider: (id: string) => void;
  hasLocalDraft: StoryStudioProps["hasLocalDraft"];
  permission: Notebook["permissions"] | "loading";
  project: Project;
  target: AgentTarget;
  character: CharacterCard | null;
  chapters: Chapter[];
  activeChapter: Chapter | null;
  onChapter: (chapter: Chapter) => void;
  assistantProvider?: ProviderProfile | null;
  assistantProviders?: ProviderProfile[];
  onProposalPreview: (proposal: AssistantProposal) => void;
  onProposalDismiss: (proposalId: string) => void;
  onFollowProposal?: (proposal: AssistantProposal) => void;
  onProposalApplied: (
    proposal: AssistantProposal | AssistantProposal[],
  ) => void | Promise<void>;
  graph: StoryGraph;
  mobileVisible?: boolean;
  autoOpen?: boolean;
  onNotice?: StoryStudioProps["onNotice"];
  workMode: AgentWorkMode;
  onWorkModeChange: (mode: AgentWorkMode) => void;
  onOpenGlobalDiff: () => void;
  onMemoryRun?: (run: MemoryRun) => void;
}) {
  const queryClient = useQueryClient();
  const [conversation, setConversation] =
    useState<AssistantConversation | null>(null);
  const connect = useQuickConnect();
  const selectableProviders = useMemo(
    () =>
      assistantProviders.filter(
        (profile) =>
          Boolean(profile.id) &&
          profile.enabled !== false &&
          !profile.deleted_at,
      ),
    [assistantProviders],
  );
  const defaultAssistantProvider =
    selectableProviders.find((profile) => profile.id === assistantProvider?.id) ||
    selectableProviders.find((profile) => profile.is_default) ||
    selectableProviders[0] ||
    null;
  const [selectedProviderId, setSelectedProviderId] = useState(
    assistantProvider?.id || "",
  );
  const providerProjectRef = useRef("");
  const conversationRef = useRef<AssistantConversation | null>(null);
  useEffect(() => {
    conversationRef.current = conversation;
  }, [conversation]);
  useEffect(() => {
    const fallbackId = defaultAssistantProvider?.id || "";
    if (providerProjectRef.current !== project.id) {
      providerProjectRef.current = project.id;
      setSelectedProviderId(fallbackId);
      return;
    }
    if (conversationRef.current) return;
    setSelectedProviderId((current) =>
      selectableProviders.some((profile) => profile.id === current)
        ? current
        : fallbackId,
    );
  }, [defaultAssistantProvider?.id, project.id, selectableProviders]);
  const [messages, setMessages] = useState<AssistantConversation["messages"]>(
    [],
  );
  const [proposals, setProposals] = useState<AssistantProposal[]>([]);
  const proposalsRef = useRef<AssistantProposal[]>([]);
  useEffect(() => {
    proposalsRef.current = proposals;
  }, [proposals]);
  const [message, setMessage] = useState("");
  const [automatic, setAutomatic] = useState(true);
  const messageInput = useRef<HTMLTextAreaElement>(null);
  const historyTrigger = useRef<HTMLButtonElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const [readingEarlier, setReadingEarlier] = useState(false);
  const scrollToLatest = useCallback(() => {
    if (transcript.current) transcript.current.scrollTop = 0;
    setReadingEarlier(false);
  }, []);
  useEffect(scrollToLatest, [scrollToLatest, conversation?.id]);
  const insertPrompt = (prompt: string) => {
    setMessage((draft) => (draft ? [draft, prompt].join("\n") : prompt));
    messageInput.current?.focus();
  };
  const [streamingText, setStreamingText] = useState("");
  const [status, setStatus] = useState<AssistantConversation["status"]>("idle");
  const [liveOutputStarted, setLiveOutputStarted] = useState(false);
  const [busyProposal, setBusyProposal] = useState("");
  const [notice, setNotice] = useState(
    autoOpen && defaultAssistantProvider ? "可以从人物、背景或故事主线开始聊。" : "",
  );
  const [historyOpen, setHistoryOpen] = useState(false);
  const closeHistory = () => {
    setHistoryOpen(false);
    historyTrigger.current?.focus();
  };
  const [historySearch, setHistorySearch] = useState("");
  const [historyMode, setHistoryMode] = useState<"all" | AgentWorkMode>("all");
  const [allowImage, setAllowImage] = useState(false);
  const [failedRunId, setFailedRunId] = useState("");
  const [retrying, setRetrying] = useState(false);
  const [currentRunId, setCurrentRunId] = useState("");
  const [stopping, setStopping] = useState(false);
  const [activeStage, setActiveStage] = useState("");
  const sequenceRef = useRef(0);
  const streamingMessageIdRef = useRef("");
  const streamingTextRef = useRef("");
  const lastAssistantReplyRef = useRef("");
  const knownAssistantMessageIdsRef = useRef<Set<string>>(new Set());
  const followProposalRef = useRef(onFollowProposal);
  const activeRunIdRef = useRef("");
  const knownRunIdsRef = useRef<Set<string>>(new Set());
  const liveSendRef = useRef<LiveSendState | null>(null);
  const conversationCursorIdRef = useRef("");
  const autoApplyBatchRef = useRef("");
  const lastProposalActivityRef = useRef(0);
  const initializedHistory = useRef(false);
  const agentIsBusy =
    status === "queued" ||
    status === "running" ||
    status === "streaming" ||
    (status === "reconnecting" && Boolean(currentRunId));
  useEffect(() => { onBusy(agentIsBusy); }, [agentIsBusy, onBusy]);
  useEffect(() => {
    followProposalRef.current = onFollowProposal;
  }, [onFollowProposal]);
  const beginLiveSend = useCallback(
    (
      conversationId: string,
      baselineSequence: number,
      baselineProposalIds: Iterable<string>,
    ) => {
      liveSendRef.current = {
        conversationId,
        baselineSequence,
        baselineProposalIds: new Set(baselineProposalIds),
        runId: "",
        followedProposalIds: new Set(),
        bufferedProposals: new Map(),
      };
      activeRunIdRef.current = "";
      setCurrentRunId("");
    },
    [],
  );
  const activateLiveRun = useCallback((conversationId: string, runId: string) => {
    if (!runId) return;
    const pending = liveSendRef.current;
    if (!pending || pending.conversationId !== conversationId) return;
    pending.runId = runId;
    activeRunIdRef.current = runId;
    setCurrentRunId(runId);
    knownRunIdsRef.current.add(runId);
    const buffered = [...pending.bufferedProposals.values()];
    pending.bufferedProposals.clear();
    buffered.forEach((proposal) => {
      if (pending.followedProposalIds.size > 0) return;
      if (!canFollowAgentProposal(proposal)) return;
      if (pending.followedProposalIds.has(proposal.id)) return;
      pending.followedProposalIds.add(proposal.id);
      followProposalRef.current?.(proposal);
    });
  }, []);
  const matchLiveEvent = useCallback(
    (event: AssistantEvent, conversationId: string): LiveEventMatch => {
      const pending = liveSendRef.current;
      const match = classifyLiveAgentEvent(
        event,
        conversationId,
        pending,
        knownRunIdsRef.current,
      );
      if (match === "current" && pending && !pending.runId && event.run_id) {
        if (knownRunIdsRef.current.has(event.run_id)) return "stale";
        pending.runId = event.run_id;
        activeRunIdRef.current = event.run_id;
        setCurrentRunId(event.run_id);
      }
      return match;
    },
    [],
  );
  const maybeFollowLiveProposal = useCallback(
    (
      proposal: AssistantProposal,
      event: AssistantEvent,
      conversationId: string,
    ) => {
      if (!canFollowAgentProposal(proposal)) return;
      const match = matchLiveEvent(event, conversationId);
      if (match === "stale") return;
      const pending = liveSendRef.current;
      if (!pending) return;
      if (match === "awaiting-run") {
        pending.bufferedProposals.set(proposal.id, proposal);
        return;
      }
      // A run can create characters, nodes and relationships together. Keep
      // the first relevant surface steady so the author can watch fields
      // arrive instead of being bounced between tabs for every proposal.
      if (pending.followedProposalIds.size > 0) return;
      if (pending.followedProposalIds.has(proposal.id)) return;
      pending.followedProposalIds.add(proposal.id);
      followProposalRef.current?.(proposal);
    },
    [matchLiveEvent],
  );
  const conversationsQuery = useQuery({
    queryKey: ["assistant-conversations", project.id],
    queryFn: () => listAssistantConversations(project.id),
    staleTime: 15_000,
  });
  const conversationRows = conversationsQuery.data || [];
  const filteredConversationRows = useMemo(() => {
    const query = historySearch.trim().toLocaleLowerCase();
    return conversationRows.filter((row) => {
      if (
        historyMode !== "all" &&
        conversationWorkMode(row.purpose) !== historyMode
      ) {
        return false;
      }
      return (
        !query ||
        [
          row.title || "新的写作对话",
          row.provider_name || "",
          row.provider_model || "",
        ].some((value) => value.toLocaleLowerCase().includes(query))
      );
    });
  }, [conversationRows, historyMode, historySearch]);
  const rememberedTurns = messages.filter((item) => item.role === "user").length;

  const loadConversation = useCallback(
    async (conversationId: string) => {
      try {
        if (conversationCursorIdRef.current !== conversationId) {
          sequenceRef.current = 0;
          conversationCursorIdRef.current = conversationId;
        }
        const metadata = await getAssistantConversation(
          project.id,
          conversationId,
        );
        const loadedMessages = await listAssistantMessages(
          project.id,
          conversationId,
        );
        const inferredTarget =
          [...loadedMessages].reverse().find((item) => item.target)?.target ||
          target;
        const loadedProposals = metadata.proposals?.length
          ? metadata.proposals
          : await listAssistantProposals(project.id, conversationId);
        const loaded = {
          ...metadata,
          target: inferredTarget,
          messages: loadedMessages,
          proposals: loadedProposals,
        };
        conversationRef.current = loaded;
        setConversation(loaded);
        setSelectedProviderId(
          loaded.provider_profile_id || defaultAssistantProvider?.id || "",
        );
        onWorkModeChange(conversationWorkMode(loaded.purpose));
        setMessages(loadedMessages);
        streamingMessageIdRef.current = "";
        streamingTextRef.current = "";
        setStreamingText("");
        setLiveOutputStarted(false);
        knownAssistantMessageIdsRef.current = new Set(
          loadedMessages
            .filter((item) => item.role === "assistant")
            .map((item) => item.id),
        );
        lastAssistantReplyRef.current =
          [...loadedMessages]
            .reverse()
            .find((item) => item.role === "assistant" && item.content.trim())
            ?.content || "";
        proposalsRef.current
          .filter(
            (proposal) =>
              !loadedProposals.some((loadedProposal) => loadedProposal.id === proposal.id),
          )
          .forEach((proposal) => onProposalDismiss(proposal.id));
        proposalsRef.current = loadedProposals;
        setProposals(loadedProposals);
        loadedProposals
          .filter((proposal) => proposal.status === "proposed")
          .forEach(onProposalPreview);
        const runs = await listAssistantRuns(project.id, conversationId).catch(
          () => [],
        );
        const latestRun = runs.at(-1);
        knownRunIdsRef.current = new Set(
          runs.map((run) => run.id).filter(Boolean),
        );
        const latestIsBusy =
          latestRun?.status === "queued" || latestRun?.status === "running";
        activeRunIdRef.current = latestIsBusy ? latestRun?.id || "" : "";
        setCurrentRunId(activeRunIdRef.current);
        setStatus(
          latestIsBusy
            ? latestRun?.status === "queued"
              ? "queued"
              : "running"
            : latestRun?.status === "cancelled"
              ? "cancelled"
            : latestRun?.status === "failed" ||
                latestRun?.status === "needs_retry"
              ? "error"
              : "idle",
        );
        setActiveStage(latestIsBusy ? latestRun?.stage || "queued" : "");
        setFailedRunId(
          latestRun &&
            (latestRun.status === "failed" ||
              latestRun.status === "needs_retry")
            ? latestRun.id
            : "",
        );
        if (latestRun?.status === "cancelled") {
          setNotice("上次任务已停止，你可以沿着这段对话继续说。");
        } else if (
          latestRun?.status === "failed" ||
          latestRun?.status === "needs_retry"
        ) {
          setNotice(
            latestRun.error || "上次任务没有完成，可以从原位置继续重试。",
          );
        } else if (!latestIsBusy) {
          setNotice("");
        }
      } catch (error) {
        notifyFallback(
          onNotice,
          "warning",
          error instanceof Error ? error.message : "历史会话读取失败。",
        );
      }
    },
    [
      defaultAssistantProvider?.id,
      onNotice,
      onProposalDismiss,
      onProposalPreview,
      onWorkModeChange,
      project.id,
      target,
    ],
  );

  useEffect(() => {
    if (initializedHistory.current) return;
    // A newly created conversation is already authoritative. The history
    // query invalidation that follows its first message must not reload that
    // same row and overwrite the still-running run id with a list snapshot.
    if (conversation?.id) {
      initializedHistory.current = true;
      return;
    }
    if (!conversationRows.length) return;
    initializedHistory.current = true;
    void loadConversation(conversationRows[0].id);
  }, [conversation?.id, conversationRows, loadConversation]);

  useEffect(() => {
    if (!historyOpen) return undefined;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setHistoryOpen(false);
      setHistorySearch("");
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [historyOpen]);

  useEffect(() => {
    const openConversation = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          projectId?: string;
          conversationId?: string;
        }>
      ).detail;
      if (
        detail?.projectId !== project.id ||
        !detail.conversationId
      ) {
        return;
      }
      setHistoryOpen(false);
      void loadConversation(detail.conversationId);
    };
    window.addEventListener(
      "story-studio-open-conversation",
      openConversation,
    );
    return () =>
      window.removeEventListener(
        "story-studio-open-conversation",
        openConversation,
      );
  }, [loadConversation, project.id]);

  useEffect(() => {
    const openProposal = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          projectId?: string;
          proposalId?: string;
        }>
      ).detail;
      if (detail?.projectId !== project.id || !detail.proposalId) return;
      setHistoryOpen(false);
      void listAssistantProposals(project.id)
        .then((rows) => {
          const selected = rows.find((item) => item.id === detail.proposalId);
          if (!selected) {
            notifyFallback(onNotice, "warning", "这条改动已经自动处理或不存在。");
            return;
          }
          setProposals((current) => [
            selected,
            ...current.filter((item) => item.id !== selected.id),
          ]);
          onProposalPreview(selected);
          followProposalRef.current?.(selected);
          setNotice("已定位这条 Agent 改动，系统会自动写入项目。");
        })
        .catch((error) =>
          notifyFallback(
            onNotice,
            "warning",
            error instanceof Error ? error.message : "Agent 改动读取失败。",
          ),
        );
    };
    window.addEventListener("story-studio-open-proposal", openProposal);
    return () =>
      window.removeEventListener("story-studio-open-proposal", openProposal);
  }, [onNotice, onProposalPreview, project.id]);

  useEffect(() => {
    if (!conversation?.id) return undefined;
    const conversationId = conversation.id;
    const cleanup = listenAssistantEvents(
      project.id,
      conversationId,
      (event: AssistantEvent) => {
        if (event.sequence && event.sequence <= sequenceRef.current) return;
        if (event.sequence) sequenceRef.current = event.sequence;
        const liveEventMatch = matchLiveEvent(event, conversationId);
        if (liveEventMatch === "current" && event.run_id) {
          activeRunIdRef.current = event.run_id;
          setCurrentRunId(event.run_id);
        }
        if (event.type === "message_delta") {
          // A replay can include deltas for a message that was already loaded
          // from the durable transcript. Keep the message card as the single
          // source of truth in that case; otherwise the same reply briefly
          // appears once as history and once as a streaming bubble.
          if (
            event.message_id &&
            knownAssistantMessageIdsRef.current.has(event.message_id)
          ) {
            setLiveOutputStarted(true);
            setStatus("streaming");
            if (event.run_id) setFailedRunId("");
            return;
          }
          streamingMessageIdRef.current = event.message_id || "";
          if (event.delta) setLiveOutputStarted(true);
          setStreamingText((current) => {
            const next = current + event.delta;
            streamingTextRef.current = next;
            return next;
          });
          setStatus("streaming");
          if (event.run_id) setFailedRunId("");
        } else if (event.type === "message_replace") {
          const messageId =
            event.message_id || `assistant-${event.run_id || event.sequence}`;
          streamingMessageIdRef.current = messageId;
          streamingTextRef.current = "";
          setStreamingText("");
          setLiveOutputStarted(Boolean(event.content.trim()));
          // An empty replace is the worker's retry/reset frame. Allow the
          // following deltas through even when this message id was present in
          // the durable transcript loaded before the retry started.
          if (event.content.trim()) {
            knownAssistantMessageIdsRef.current.add(messageId);
          } else {
            knownAssistantMessageIdsRef.current.delete(messageId);
          }
          lastAssistantReplyRef.current = event.content;
          setMessages((current) => {
            const exists = current.some((item) => item.id === messageId);
            return exists
              ? current.map((item) =>
                  item.id === messageId
                    ? { ...item, content: event.content, status: "completed" }
                    : item,
                )
              : [
                  ...current,
                  {
                    id: messageId,
                    role: "assistant",
                    content: event.content,
                    status: "completed",
                  },
                ];
          });
        } else if (event.type === "message_completed") {
          streamingMessageIdRef.current = "";
          streamingTextRef.current = "";
          setStreamingText("");
          setLiveOutputStarted(false);
          setStatus("idle");
          setActiveStage("");
          activeRunIdRef.current = "";
          setCurrentRunId("");
          void loadConversation(conversationId);
          const completedSend =
            liveEventMatch === "current" ? liveSendRef.current : null;
          if (completedSend && (event.proposal_count || 0) > 0) {
            // A fast extractor can persist all proposal frames between two
            // browser paints. Re-read the durable rows and reveal the first
            // new surface even if that burst was coalesced during reconnect.
            void listAssistantProposals(project.id, conversationId)
              .then((rows) => {
                if (
                  liveSendRef.current &&
                  liveSendRef.current !== completedSend
                ) {
                  return;
                }
                const fresh = rows.filter(
                  (proposal) =>
                    isPreviewProposal(proposal) &&
                    !completedSend.baselineProposalIds.has(proposal.id),
                );
                fresh.forEach((proposal) => onProposalPreview(proposal));
                const first = fresh.find(canFollowAgentProposal);
                if (
                  first &&
                  completedSend.followedProposalIds.size === 0
                ) {
                  completedSend.followedProposalIds.add(first.id);
                  followProposalRef.current?.(first);
                }
              })
              .catch(() => undefined);
          }
        } else if (event.type === "proposal_created") {
          lastProposalActivityRef.current = Date.now();
          autoApplyBatchRef.current = "";
          setLiveOutputStarted(true);
          const nextProposals = [
            ...proposalsRef.current.filter(
              (item) => item.id !== event.proposal.id,
            ),
            event.proposal,
          ];
          proposalsRef.current = nextProposals;
          setProposals(nextProposals);
          onProposalPreview(event.proposal);
          // Global requests can create people and relationships while the
          // author is still looking at a blank manuscript. Move the central
          // workspace with the live proposal stream so those pale-teal drafts
          // are visible without hunting for a secondary action. The matcher
          // gates this to the current send's run/cursor, not history replay.
          maybeFollowLiveProposal(event.proposal, event, conversationId);
        } else if (event.type === "proposal_patch") {
          lastProposalActivityRef.current = Date.now();
          autoApplyBatchRef.current = "";
          setLiveOutputStarted(true);
          const existing = proposalsRef.current.find(
            (proposal) => proposal.id === event.proposal_id,
          );
          const base =
            existing ||
            ({
              id: event.proposal_id,
              conversation_id: conversationId,
              target: event.target || target,
              summary: "Agent 正在整理提案",
              patches: [],
              status: "building",
              target_type: event.target?.type,
              target_id: event.target?.id || undefined,
            } satisfies AssistantProposal);
          const preview = proposalWithPatch(base, event.patch);
          const nextProposals = [
            ...proposalsRef.current.filter(
              (proposal) => proposal.id !== event.proposal_id,
            ),
            preview,
          ];
          proposalsRef.current = nextProposals;
          setProposals(nextProposals);
          onProposalPreview(preview);
          maybeFollowLiveProposal(preview, event, conversationId);
        } else if (event.type === "proposal_completed") {
          lastProposalActivityRef.current = Date.now();
          autoApplyBatchRef.current = "";
          const completedProposal = proposalsRef.current.find(
            (proposal) => proposal.id === event.proposal_id,
          );
          if (completedProposal) {
            const next = {
              ...completedProposal,
              status: "proposed" as const,
            };
            const nextProposals = proposalsRef.current.map((proposal) =>
              proposal.id === event.proposal_id ? next : proposal,
            );
            proposalsRef.current = nextProposals;
            setProposals(nextProposals);
            onProposalPreview(next);
          }
          // Patch events are the live draft stream. Once the producer marks a
          // proposal ready, fetch the durable row once to pick up metadata
          // that was intentionally omitted from the skeleton/patch frames.
          void listAssistantProposals(project.id, conversationId)
            .then((rows) => {
              const next = rows.find(
                (proposal) => proposal.id === event.proposal_id,
              );
              if (!next) return;
              const nextProposals = [
                ...proposalsRef.current.filter(
                  (proposal) => proposal.id !== next.id,
                ),
                next,
              ];
              proposalsRef.current = nextProposals;
              setProposals(nextProposals);
              onProposalPreview(next);
              maybeFollowLiveProposal(next, event, conversationId);
            })
            .catch(() => undefined);
          if (
            !activeRunIdRef.current ||
            (event.run_id && event.run_id !== activeRunIdRef.current)
          ) {
            setStatus("idle");
          }
        } else if (event.type === "proposal_discarded") {
          const discarded = new Set(event.proposal_ids);
          const removed = proposalsRef.current.filter((proposal) =>
            discarded.has(proposal.id),
          );
          const nextProposals = proposalsRef.current.filter(
            (proposal) => !discarded.has(proposal.id),
          );
          proposalsRef.current = nextProposals;
          setProposals(nextProposals);
          removed.forEach((proposal) => onProposalDismiss(proposal.id));
        } else if (event.type === "status") {
          if (
            liveEventMatch === "stale" &&
            (!event.run_id || event.run_id !== activeRunIdRef.current)
          ) {
            return;
          }
          setStatus(event.status);
          if (event.stage) setActiveStage(event.stage);
          if (event.message) {
            const noticeText = visibleAgentMessage(event.message);
            const sameAsReply =
              Boolean(noticeText) &&
              (visibleAgentMessage(lastAssistantReplyRef.current) ===
                noticeText ||
                visibleAgentMessage(streamingTextRef.current) === noticeText);
            if (!sameAsReply) setNotice(event.message);
          }
          if (event.status === "idle") {
            const pendingLiveSend = liveSendRef.current;
            if (
              (!event.run_id && !pendingLiveSend?.runId) ||
              event.run_id === activeRunIdRef.current
            ) {
              activeRunIdRef.current = "";
              setCurrentRunId("");
              liveSendRef.current = null;
            }
            setFailedRunId("");
            streamingMessageIdRef.current = "";
            streamingTextRef.current = "";
            setStreamingText("");
            setLiveOutputStarted(false);
            setActiveStage("");
            void loadConversation(conversationId);
          } else if (event.status === "cancelled") {
            activeRunIdRef.current = "";
            setCurrentRunId("");
            liveSendRef.current = null;
            streamingMessageIdRef.current = "";
            streamingTextRef.current = "";
            setStreamingText("");
            setLiveOutputStarted(false);
            setActiveStage("");
          }
        } else if (event.type === "error") {
          if (
            liveEventMatch === "stale" &&
            (!event.run_id || event.run_id !== activeRunIdRef.current)
          ) {
            return;
          }
          setStatus("error");
          setFailedRunId(event.run_id || "");
          setNotice(
            event.message || "Agent 本次任务没有完成，可以从原位置继续重试。",
          );
        }
      },
      () => {
        if (!activeRunIdRef.current) return;
        setStatus((current) =>
          current === "error" ? current : "reconnecting",
        );
        setNotice("正在恢复实时连接，已收到的内容不会丢失…");
      },
      sequenceRef.current,
      () => {
        setStatus((current) => (current === "reconnecting" ? "idle" : current));
        setNotice((current) =>
          current.startsWith("正在恢复实时连接") ? "实时连接已恢复。" : current,
        );
      },
    );
    return cleanup;
  }, [conversation?.id, loadConversation, onProposalPreview, project.id]);

  const startNewConversation = (
    nextMode: AgentWorkMode = workMode,
    nextProviderId: string = selectedProviderId,
  ) => {
    proposals.forEach((proposal) => onProposalDismiss(proposal.id));
    setConversation(null);
    conversationRef.current = null;
    setMessages([]);
    proposalsRef.current = [];
    setProposals([]);
    setStreamingText("");
    setLiveOutputStarted(false);
    setStatus("idle");
    setFailedRunId("");
    setActiveStage("");
    streamingMessageIdRef.current = "";
    streamingTextRef.current = "";
    lastAssistantReplyRef.current = "";
    knownAssistantMessageIdsRef.current = new Set();
    activeRunIdRef.current = "";
    setCurrentRunId("");
    knownRunIdsRef.current = new Set();
    liveSendRef.current = null;
    conversationCursorIdRef.current = "";
    setSelectedProviderId(nextProviderId);
    setAllowImage(false);
    onWorkModeChange(nextMode);
    setNotice(nextMode === "global" ? "新的全书协作已准备好。" : "新的章节对话已准备好。");
    setHistoryOpen(false);
    setHistorySearch("");
    sequenceRef.current = 0;
  };
  const ensureConversation = async (mode: AgentWorkMode, chapter: Chapter | null) => {
    const current = conversationRef.current || conversation;
    if (current && conversationWorkMode(current.purpose) === mode) {
      return current;
    }
    const conversationTarget: AgentTarget =
      mode === "global"
        ? { type: "project", id: project.id, chapter_id: null }
        : resolveAgentMessageTarget(target, "chapter", chapter);
    const created = await createAssistantConversation(project.id, {
      target: conversationTarget,
      purpose: mode,
      title: "新的写作对话",
      provider_profile_id:
        selectedProviderId || defaultAssistantProvider?.id || null,
    });
    const loaded = {
      ...created,
      target: conversationTarget,
      messages: created.messages || [],
      proposals: created.proposals || [],
    };
    // Event sequences are scoped to a conversation. Reusing the previous
    // conversation's cursor can discard the beginning of a newly-created
    // stream (including run.started and the first live draft patches).
    sequenceRef.current = 0;
    conversationCursorIdRef.current = created.id;
    conversationRef.current = loaded;
    setConversation(loaded);
    setMessages((current) => {
      // Conversation creation returns before the POST that records the first
      // user message. Preserve that optimistic bubble while the server starts
      // the run, then let the durable response replace it on completion.
      const pending = current.filter((item) => item.id.startsWith("local-"));
      return [...loaded.messages, ...pending];
    });
    knownAssistantMessageIdsRef.current = new Set(
      loaded.messages
        .filter((item) => item.role === "assistant")
        .map((item) => item.id),
    );
    setProposals(loaded.proposals);
    queryClient.invalidateQueries({
      queryKey: ["assistant-conversations", project.id],
    });
    return loaded;
  };
  const contextSnapshot = (
    chapter: Chapter | null = activeChapter,
    writeIntent = false,
    mode = workMode,
  ): AgentContextSnapshot => {
    return {
      chapter_id: mode === "global" ? null : chapter?.id || null,
      base_revision_id: mode === "global" ? null : chapter?.revision_id || null,
      selection: null,
      agent_write_intent: writeIntent,
      agent_mode: mode,
      ...(mode === "global" && chapter?.status === "draft" && chapter.revision_id && draftHeadings >= 2
        ? { reference_chapter_id: chapter.id, reference_revision_id: chapter.revision_id }
        : {}),
    };
  };
  const draftHeadings = useMemo(() => headingCount(activeContent), [activeContent]);
  const lastRequest = [...messages].reverse().find(item => item.role === "user")?.content || "";
  const draftInstructions = message.trim() || (
    manuscriptRequest(lastRequest, activeChapter, chapters, draftHeadings) ? lastRequest : ""
  );
  const packedDraft = activeChapter?.status === "draft" && draftHeadings >= 2;
  const planDraft = (instruction: string, force = false, followUp?: WritingIntent) => {
    const input = manuscriptRequest(instruction, activeChapter, chapters, draftHeadings, force);
    if (!input) return false;
    if (writing.active) {
      setNotice("请先处理正在进行的任务。");
      writing.show(true);
      return true;
    }
    if (chapters.some(c => (c.id === input.chapter_id || (input.first && input.last && c.number >= input.first && c.number <= input.last)) && hasLocalDraft(c.id))) {
      setNotice("原稿正在保存，请等保存完成后重新规划。");
      return true;
    }
    if (!boundProviderIsSelectable) input.refine = false;
    setHistoryOpen(false);
    setAllowImage(false);
    setNotice("");
    writing.planDraft(input, boundProviderIsSelectable ? providerSelectValue : "", followUp);
    return true;
  };
  const planContinuation = (intent: WritingIntent) => {
    if (automatic && packedDraft && activeChapter.id === writing.tail?.id && intent.mode === "serial" &&
      planDraft("只拆分原文，按原来的顺序保留各章。", true, intent)) return;
    writing.start(intent);
  };
  const send = async () => {
    const content = message.trim();
    if (!content || agentIsBusy || permission === "loading") return;
    if (!globalPending.length && automatic && planDraft(content)) return;
    const intent = writingIntent(content);
    if (intent && !globalPending.length) {
      if (writing.active) {
        setNotice("请先处理正在进行的连写任务。");
        writing.show(true);
      } else {
        planContinuation(intent);
      }
      setAllowImage(false);
      return;
    }
    const currentConversation = conversationRef.current || conversation;
    if (
      currentConversation?.id &&
      currentConversation.provider_available === false
    ) {
      setNotice("原对话使用的模型已不可用，请先在输入区选择一个可用模型。");
      return;
    }
    if (
      !currentConversation?.id &&
      !(selectedProviderId || defaultAssistantProvider?.id)
    ) {
      connect();
      return;
    }
    const mentioned = /(?:参考|参照|根据|沿用|对照|模仿|回顾)\s*第/.test(content)
      ? undefined : chapterMention(content);
    const asksForText = shouldAutoCreateChapterDraft(content) && !discussion(content);
    const bookRequest = hasBookScope(content);
    const mode: AgentWorkMode = !automatic
      ? workMode
      : bookRequest || (!activeChapter && !asksForText && mentioned === undefined)
        ? "global"
        : "chapter";
    const switching = mode !== workMode;
    if (switching && proposals.some(p => p.status === "proposed")) {
      setNotice("请先处理本轮校样，再切换写作范围。");
      return;
    }
    let workingChapter = activeChapter;
    if (mode === "chapter" && mentioned !== undefined && !bookRequest) {
      const named = chapters.find(c => c.number === mentioned);
      if (!named && (!asksForText || mentioned !== writing.last + 1 || permission === "suggest")) {
        setNotice("未找到第 " + mentioned + " 章。可以从书末新建稿纸。");
        return;
      }
      if (named && named.id !== activeChapter?.id) {
        if (!automatic) {
          setNotice("指定章节和当前稿纸不同，请先打开目标章节。");
          return;
        }
        onChapter(named);
      }
      workingChapter = named || null;
    }
    const writeIntent = permission !== "suggest" && mode === "chapter" && asksForText &&
      (!workingChapter || isWritableChapter(workingChapter));
    if (!workingChapter && writeIntent && (writing.active || (!activeChapter && chapters.length > 0 && mentioned === undefined))) {
      setNotice(writing.active ? "连写任务正在使用书末，请先处理该任务。" : "请等稿纸加载完成后再发送。");
      return;
    }
    if (!workingChapter && writeIntent) {
      setStatus("queued");
      setNotice("正在为这次写作创建一张 Agent 草稿稿纸…");
      try {
        const nextNumber =
          chapters.reduce(
            (maximum, chapter) => Math.max(maximum, chapter.number || 0),
            0,
          ) + 1;
        workingChapter = await createChapter(project.id, {
          chapter_number: nextNumber,
          title: `第${nextNumber}章 · Agent 草稿`,
          status: "draft",
        });
        queryClient.setQueryData<Chapter[]>(
          ["chapters", project.id],
          (current) =>
            [...(current || []), workingChapter as Chapter].sort(
              (left, right) => left.number - right.number,
            ),
        );
        onChapter(workingChapter);
      } catch (error) {
        setStatus("error");
        setNotice(
          error instanceof Error
            ? error.message
            : "Agent 草稿稿纸创建失败，请稍后重试。",
        );
        return;
      }
    }
    if (!workingChapter && mode === "chapter") {
      setNotice(
        "当前还没有章节；可以切换到全书协作，或先新建一张稿纸。",
      );
      setStatus("idle");
      return;
    }
    if (
      mode === "global" &&
      proposals.some((proposal) => proposal.status === "proposed")
    ) {
      setNotice("请先在左侧全书 Diff 接受或拒绝本批改动，再继续新的全书任务。");
      onOpenGlobalDiff();
      return;
    }
    if (switching) startNewConversation(mode);
    scrollToLatest();
    setMessage("");
    setNotice("");
    setStreamingText("");
    setLiveOutputStarted(false);
    setStatus("streaming");
    setFailedRunId("");
    beginLiveSend(
      switching ? "" : conversation?.id || "",
      sequenceRef.current,
      proposals.map((proposal) => proposal.id),
    );
    const snapshot = contextSnapshot(workingChapter, writeIntent, mode);
    const messageTarget = resolveAgentMessageTarget(
      mode === "global"
        ? { type: "project", id: project.id, chapter_id: null }
        : target,
      mode,
      workingChapter,
    );
    const authorisedAssets = mode === "chapter" && allowImage && canSeeImage && imageId ? [imageId] : [];
    setAllowImage(false); // image permission is intentionally one-shot
    const localMessage = {
      id: `local-${Date.now()}`,
      role: "user" as const,
      content,
      created_at: new Date().toISOString(),
      proposal_ids: [],
      target: messageTarget,
      context_snapshot: snapshot,
      authorized_asset_ids: authorisedAssets,
    };
    setMessages((current) => [...current, localMessage]);
    try {
      const active = await ensureConversation(mode, workingChapter);
      const pendingLiveSend = liveSendRef.current;
      if (pendingLiveSend) {
        const sameConversation = pendingLiveSend.conversationId === active.id;
        pendingLiveSend.conversationId = active.id;
        if (!sameConversation) pendingLiveSend.baselineSequence = 0;
      }
      await sendAssistantMessage(project.id, active.id, content, {
        target: messageTarget,
        context_snapshot: snapshot,
        authorized_asset_ids: authorisedAssets,
        expected_version: active.version,
      }).then(({ message: savedMessage, run: startedRun, conversation: updatedConversation }) => {
        activateLiveRun(
          active.id,
          startedRun.id || savedMessage.run_id || "",
        );
        if (updatedConversation) {
          setConversation((current) =>
            current?.id === updatedConversation.id
              ? { ...current, ...updatedConversation, target: current.target }
              : current,
          );
          void queryClient.invalidateQueries({
            queryKey: ["assistant-conversations", project.id],
          });
        }
        setMessages((current) =>
          current.map((item) =>
            item.id === localMessage.id ? savedMessage : item,
          ),
        );
      });
    } catch (error) {
      setStatus("error");
      setNotice(
        error instanceof Error
          ? error.message
          : "Agent 暂时不可用，请检查 Provider 配置。\n",
      );
      liveSendRef.current = null;
      activeRunIdRef.current = "";
    }
  };
  const applyPendingProposals = useCallback(async (proposalIds: string[]) => {
    if (busyProposal) return;
    const selected = proposals.filter(
      (proposal) =>
        proposalIds.includes(proposal.id) && proposal.status === "proposed",
    );
    if (!selected.length) return;
    if (selected.some((p) => {
      if (p.target.type !== "chapter" && !p.operation?.includes("chapter")) return false;
      const id = p.target_id || p.target.id || p.scope_chapter_id || activeChapter?.id;
      return id && hasLocalDraft(id);
    })) {
      notifyFallback(onNotice, "warning", "相关章节仍有本机草稿，请先保存并核对改动。");
      return;
    }
    setBusyProposal("auto-apply");
    try {
      const { proposals: nextRows, memory_run: nextMemoryRun } = await applyAssistantProposals(
        project.id,
        selected.map((proposal) => proposal.id),
        {
          expected_memory_epoch: selected[0].base_memory_epoch,
          expected_versions: Object.fromEntries(
            selected
              .filter((proposal) => proposal.base_version != null)
              .map((proposal) => [
                proposal.id,
                proposal.base_version as number,
              ]),
          ),
        },
      );
      setProposals((current) =>
        current.map((item) => {
          const next = nextRows.find((proposal) => proposal.id === item.id);
          return next
            ? {
                ...item,
                ...next,
                patches: next.patches.length ? next.patches : item.patches,
              }
            : item;
        }),
      );
      nextRows.forEach((proposal) => onProposalDismiss(proposal.id));
      await queryClient.invalidateQueries({
        queryKey: ["project-attention", project.id],
      });
      await onProposalApplied(nextRows);
      if (nextRows.some((proposal) => proposal.target.type === "chapter")) {
        await queryClient.invalidateQueries({
          queryKey: ["chapters", project.id],
        });
      }
      await queryClient.invalidateQueries({
        queryKey: ["project-memory", project.id],
      });
      if (nextMemoryRun) onMemoryRun?.(nextMemoryRun);
      setNotice(
        workMode === "global"
          ? `已接受 ${nextRows.length} 处全书改动，新的全书记忆正在后台整理。`
          : `已自动写入并保存 ${nextRows.length} 处改动。`,
      );
    } catch (error) {
      const code = apiErrorCode(error);
      notifyFallback(
        onNotice,
        "warning",
        code === "proposal_conflict"
          ? "项目内容已在别处变化，这次 Agent 改动未覆盖新内容；请让 Agent 重新生成。"
          : error instanceof Error
            ? error.message
            : "Agent 改动自动写入失败。\n",
      );
    } finally {
      setBusyProposal("");
    }
  }, [
    activeChapter?.id,
    hasLocalDraft,
    busyProposal,
    onNotice,
    onProposalApplied,
    onProposalDismiss,
    onMemoryRun,
    project.id,
    proposals,
    queryClient,
    workMode,
  ]);
  const rejectPendingProposals = useCallback(async (proposalIds: string[]) => {
    if (busyProposal) return;
    const selected = proposals.filter(
      (proposal) =>
        proposalIds.includes(proposal.id) && proposal.status === "proposed",
    );
    if (!selected.length) return;
    setBusyProposal("reject-global");
    try {
      const nextRows = await rejectAssistantProposals(
        project.id,
        selected.map((proposal) => proposal.id),
        { reason: "作者拒绝本批全书 Diff" },
      );
      setProposals((current) =>
        current.map((item) =>
          nextRows.find((proposal) => proposal.id === item.id) || item,
        ),
      );
      nextRows.forEach((proposal) => onProposalDismiss(proposal.id));
      setNotice(`已拒绝 ${nextRows.length} 处全书改动，正文保持不变。`);
    } catch (error) {
      notifyFallback(
        onNotice,
        "warning",
        error instanceof Error ? error.message : "全书改动拒绝失败。",
      );
    } finally {
      setBusyProposal("");
    }
  }, [busyProposal, onNotice, onProposalDismiss, project.id, proposals]);
  useEffect(() => {
    const handleGlobalDiffAction = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          projectId?: string;
          action?: "apply" | "reject";
          done?: () => void;
          proposalIds?: string[];
        }>
      ).detail;
      if (detail?.projectId !== project.id || !detail.proposalIds?.length) return;
      if (detail.action === "apply") {
        void applyPendingProposals(detail.proposalIds).finally(detail.done);
      } else if (detail.action === "reject") {
        void rejectPendingProposals(detail.proposalIds).finally(detail.done);
      }
    };
    window.addEventListener("story-studio-global-diff-action", handleGlobalDiffAction);
    return () =>
      window.removeEventListener(
        "story-studio-global-diff-action",
        handleGlobalDiffAction,
      );
  }, [applyPendingProposals, project.id, rejectPendingProposals]);
  useEffect(() => {
    if (
      workMode === "global" ||
      permission === "suggest" || permission === "loading" ||
      busyProposal ||
      status === "queued" ||
      status === "running" ||
      status === "streaming" ||
      proposals.some((proposal) => proposal.status === "building")
    ) {
      return undefined;
    }
    const pending = proposals.filter(
      (proposal) => proposal.status === "proposed",
    );
    if (!pending.length) return undefined;
    const key = pending.map((proposal) => proposal.id).sort().join("|");
    if (autoApplyBatchRef.current === key) return undefined;
    const elapsed = Date.now() - lastProposalActivityRef.current;
    const wait = permission === "draft" && lastProposalActivityRef.current
      ? Math.max(0, AUTOMATIC_APPLY_PREVIEW_MS - elapsed)
      : 0;
    const timer = window.setTimeout(() => {
      autoApplyBatchRef.current = key;
      void applyPendingProposals(pending.map((proposal) => proposal.id));
    }, wait);
    return () => window.clearTimeout(timer);
  }, [applyPendingProposals, busyProposal, proposals, status, workMode, permission]);
  const retryFailedRun = async () => {
    if (!conversation || !failedRunId || retrying) return;
    setRetrying(true);
    try {
      const retried = await retryAssistantRun(
        project.id,
        conversation.id,
        failedRunId,
      );
      beginLiveSend(
        conversation.id,
        sequenceRef.current,
        proposals.map((proposal) => proposal.id),
      );
      activateLiveRun(conversation.id, retried.id);
      setFailedRunId("");
      setLiveOutputStarted(false);
      setStatus("queued");
      setNotice("已从上次中断处继续，正在重新连接 Agent…");
      await queryClient.invalidateQueries({
        queryKey: ["project-attention", project.id],
      });
    } catch (error) {
      setStatus("error");
      setNotice(
        error instanceof Error ? error.message : "重试没有启动，请稍后再试。",
      );
    } finally {
      setRetrying(false);
    }
  };
  const stopActiveRun = async () => {
    if (stopping) return;
    setStopping(true);
    try {
      let activeConversation = conversationRef.current || conversation;
      let runId = currentRunId || activeRunIdRef.current;
      for (
        let attempt = 0;
        attempt < 40 && (!activeConversation || !runId);
        attempt += 1
      ) {
        await new Promise((resolve) => window.setTimeout(resolve, 50));
        activeConversation = conversationRef.current;
        runId = activeRunIdRef.current;
      }
      if (!activeConversation || !runId) {
        throw new Error("任务仍在建立连接，请稍后再试。");
      }
      await cancelAssistantRun(project.id, activeConversation.id, runId);
      activeRunIdRef.current = "";
      setCurrentRunId("");
      liveSendRef.current = null;
      streamingMessageIdRef.current = "";
      streamingTextRef.current = "";
      setStreamingText("");
      setLiveOutputStarted(false);
      setStatus("cancelled");
      setActiveStage("");
      setNotice("已停止本次任务，已经写出的内容仍留在对话中。你可以继续补充新指令。");
      await queryClient.invalidateQueries({
        queryKey: ["assistant-conversations", project.id],
      });
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "任务没有停止，请稍后重试。",
      );
    } finally {
      setStopping(false);
    }
  };
  const changeWorkMode = (nextMode: AgentWorkMode) => {
    if (nextMode === workMode) return;
    const latest = conversationRows.find(
      (row) => conversationWorkMode(row.purpose) === nextMode,
    );
    onWorkModeChange(nextMode);
    if (latest) {
      void loadConversation(latest.id);
    } else {
      startNewConversation(nextMode);
    }
  };
  const selectedProvider = selectableProviders.find(
    (profile) => profile.id === selectedProviderId,
  );
  const hasConversationProvider = Boolean(conversation?.id);
  const conversationProviderUnavailable = Boolean(
    conversation?.id && conversation.provider_available === false,
  );
  const effectiveProviderName = hasConversationProvider
    ? conversation?.provider_name || "原模型"
    : (selectedProvider || defaultAssistantProvider)?.name || "尚未添加模型";
  const effectiveProviderModel = hasConversationProvider
    ? conversation?.provider_model || ""
    : providerModelName(selectedProvider || defaultAssistantProvider);
  const effectiveProviderLabel = effectiveProviderModel
    ? `${effectiveProviderName} · ${effectiveProviderModel}`
    : effectiveProviderName;
  const canSeeImage = hasConversationProvider
    ? conversation?.provider_capabilities?.vision === true
    : (selectedProvider || defaultAssistantProvider)?.capabilities?.vision === true;
  const providerSelectValue = hasConversationProvider
    ? conversation?.provider_profile_id ||
      (conversationProviderUnavailable ? "__unavailable__" : selectedProviderId || defaultAssistantProvider?.id || "")
    : selectedProviderId || defaultAssistantProvider?.id || "";
  const imageId =
    workMode === "chapter" && target.type === "character" && character?.portrait
      ? character.image_media_id || character.portrait.id
      : "";
  useEffect(() => {
    setAllowImage(false);
  }, [imageId, providerSelectValue, conversation?.id]);
  const boundProviderIsSelectable = selectableProviders.some(
    (profile) => profile.id === providerSelectValue,
  );
  useEffect(() => {
    onEditorProvider(providerSelectValue);
  }, [onEditorProvider, providerSelectValue]);
  const changeConversationProvider = (nextProviderId: string) => {
    if (!nextProviderId || nextProviderId === providerSelectValue) return;
    const nextProvider = selectableProviders.find(
      (profile) => profile.id === nextProviderId,
    );
    if (!nextProvider) return;
    if (conversation?.id) {
      startNewConversation(workMode, nextProviderId);
      setNotice(
        `已切换到 ${providerDisplayName(nextProvider)}，原对话仍保留在历史记录中。`,
      );
      return;
    }
    setSelectedProviderId(nextProviderId);
    setNotice(`新对话将使用 ${providerDisplayName(nextProvider)}。`);
  };
  const targetLabel =
    workMode === "global"
      ? project.title
      : target.type === "character"
        ? character?.name || findGraphNode(graph, target.id)?.label || "未命名人物"
        : target.type === "thread"
          ? findGraphNode(graph, target.id)?.label || "当前情节线"
          : target.type === "relationship"
            ? graph.edges.find((edge) => edge.id === target.id)?.label || "当前关系"
            : activeChapter?.title || "当前稿纸";
  const targetScopeLabel =
    workMode === "global"
      ? "全书协作"
      : target.type === "character"
        ? "人物设定"
        : target.type === "thread"
          ? "情节线"
          : target.type === "relationship"
            ? "人物关系"
            : "当前章节";
  const globalPending =
    workMode === "global" || permission === "suggest"
      ? proposals.filter((proposal) => proposal.status === "proposed")
      : [];
  const quickPromptVisibility = getAgentQuickPromptVisibility(target, graph.nodes.length);
  const reduceMotion = useReducedMotion();
  const showThinkingTransition =
    !liveOutputStarted && (status === "queued" || status === "running" || status === "streaming");
  const thinkingTitle = status === "queued" ? "Agent 正在准备这次协作" : "Agent 正在思考";
  const thinkingDetail =
    activeStage === "extracting_proposals"
      ? "正在把回复整理成人物卡、正文或图谱草稿"
      : activeStage === "streaming"
        ? `正在起草关于${targetScopeLabel}的回应`
        : status === "queued"
          ? "正在恢复本轮上下文与较早对话记忆"
          : `正在梳理${targetScopeLabel}与当前上下文`;
  const hasPreviewProposal = proposals.some(isPreviewProposal);
  const agentRailTone =
    status === "error"
      ? "error"
      : hasPreviewProposal
        ? "change"
        : status === "reconnecting" || status === "disconnected"
          ? "warning"
          : agentIsBusy
            ? "busy"
            : "idle";
  const agentRailText =
    (status === "error" || status === "cancelled") && notice
      ? notice
      : hasPreviewProposal
        ? workMode === "global"
          ? "全书改动已进入校样"
          : permission === "suggest"
            ? "建议已进入校样"
            : "改动已显示在当前内容"
        : notice ||
          (status === "reconnecting"
            ? "正在恢复实时连接，已收到的内容不会丢失…"
            : status === "disconnected"
              ? "实时连接暂时中断，正在等待恢复。"
              : agentIsBusy
                ? "Agent 正在处理当前请求…"
                : selectableProviders.length ? "Agent 已就位" : "可以自己写，也可以连接模型。");
  const showNotice = agentRailTone !== "idle" || Boolean(notice);
  const ScopeIcon =
    workMode === "global"
      ? BookOpenCheck
      : target.type === "character"
        ? UserRound
        : target.type === "thread" || target.type === "relationship"
          ? Network
          : Bookmark;
  const modelLabel = effectiveProviderModel || effectiveProviderName;
  return (
    <aside className={`agent-dock ${mobileVisible ? "" : "mobile-panel-hidden"}`} data-writing={writing.visible}>
      {(writing.visible || writing.active) && (
        <WritingPanel writing={writing} available={selectableProviders} provider={boundProviderIsSelectable ? providerSelectValue : ""}
          onSubmitted={() => {setMessage(""); setAllowImage(false);}}/>
      )}
      <header className="agent-toolbar">
        <div className="agent-modes" role="group" aria-label="Agent 工作方式选择">
          <button type="button" aria-pressed={automatic} onClick={() => setAutomatic(true)}
            title="根据指令选择本章或全书">自动</button>
          <button type="button" aria-label="当前章节" aria-pressed={!automatic && workMode === "chapter"}
            onClick={() => {setAutomatic(false); changeWorkMode("chapter");}}
            disabled={!activeChapter || agentIsBusy}>本章</button>
          <button type="button" aria-label="全书协作" aria-pressed={!automatic && workMode === "global"}
            onClick={() => {setAutomatic(false); changeWorkMode("global");}}
            disabled={agentIsBusy}>全书</button>
        </div>
        <button type="button" className="serial-trigger" aria-label="连写与稿纸" title="连写多章或建空白稿纸"
          disabled={!writing.active && (agentIsBusy || !!globalPending.length)}
          onClick={() => {
            setHistoryOpen(false);
            setAllowImage(false);
            if (writing.active) writing.show(true);
            else planContinuation(writingIntent(message) || {mode:"serial",count:5,instruction:message,target_words:2000});
          }}>
          <FileText size={14}/>{writing.active && writing.task ? writing.task.pages.length+"/"+writing.task.total : "连写"}
        </button>
        <button
          type="button"
          className="agent-head-action"
          ref={historyTrigger}
          onClick={() => setHistoryOpen((open) => !open)}
          aria-label={historyOpen ? "收起历史对话" : "查看历史对话"}
          aria-expanded={historyOpen}
          title="历史对话"
        >
          <History size={17} />
        </button>
        <button
          type="button"
          className="agent-head-action"
          onClick={() => {
            startNewConversation();
            messageInput.current?.focus();
          }}
          aria-label="新建 Agent 对话"
          title="新对话"
        >
          <SquarePen size={16} />
        </button>
      </header>
      <div className={`agent-status-rail agent-status-rail-${agentRailTone}`} aria-label="Agent 当前状态">
        <div className="agent-topic">
          <ScopeIcon size={14} aria-hidden="true" />
          <strong title={targetLabel}>{targetLabel}</strong>
          {globalPending.length > 0 ? (
            <button type="button" onClick={onOpenGlobalDiff}>
              查看 {globalPending.length} 处 Diff
            </button>
          ) : (
            rememberedTurns > 0 && (
              <small title={`已记住 ${rememberedTurns} 轮对话`}>{rememberedTurns} 轮对话</small>
            )
          )}
        </div>
        <div
          className={showNotice ? "agent-feedback" : "visually-hidden"}
          role="status"
          aria-live={agentRailTone === "error" ? "assertive" : "polite"}
          aria-atomic="true"
        >
          {agentRailTone === "busy" && <Loader2 className="spin" size={12} />}
          {(agentRailTone === "error" || agentRailTone === "warning") && <CircleAlert size={13} />}
          <span title={agentRailText}>{agentRailText}</span>
          {failedRunId && (
            <button type="button" onClick={() => void retryFailedRun()} disabled={retrying}>
              <RefreshCw size={12} /> {retrying ? "正在重试…" : "继续重试"}
            </button>
          )}
        </div>
      </div>
      <AnimatePresence initial={false}>
        {historyOpen && (
          <motion.section
            className="agent-history-panel"
            role="dialog"
            aria-label="历史 Agent 会话"
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                closeHistory();
              }
            }}
            initial={reduceMotion ? false : { opacity: 0, x: 18 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, x: 18 }}
            transition={{ duration: reduceMotion ? 0 : 0.18 }}
          >
            <header>
              <strong>历史对话</strong>
              <button
                type="button"
                className="agent-head-action"
                onClick={closeHistory}
                aria-label="关闭历史对话"
              >
                <X size={15} />
              </button>
            </header>
            <label className="agent-history-search">
              <Search size={13} />
              <input
                value={historySearch}
                onChange={(event) => setHistorySearch(event.target.value)}
                placeholder="搜索对话或模型"
                aria-label="搜索历史对话"
                autoFocus
              />
            </label>
            <div className="agent-history-modes" role="group" aria-label="筛选历史对话">
              {(
                [
                  ["all", "全部"],
                  ["global", "全书协作"],
                  ["chapter", "当前章节"],
                ] as const
              ).map(([value, label]) => (
                <button
                  type="button"
                  key={value}
                  className={historyMode === value ? "is-active" : ""}
                  onClick={() => setHistoryMode(value)}
                >
                  {label}
                </button>
              ))}
            </div>
            <button type="button" className="agent-history-new" onClick={() => startNewConversation()}>
              <Plus size={14} /> 新建{workMode === "global" ? "全书" : "章节"}对话
            </button>
            <div className="agent-history-list" role="listbox" aria-label="历史对话列表">
              {filteredConversationRows.length ? (
                filteredConversationRows.map((row) => {
                  const selected = row.id === conversation?.id;
                  return (
                    <button
                      type="button"
                      role="option"
                      aria-selected={selected}
                      key={row.id}
                      onClick={() => {
                        setHistoryOpen(false);
                        setHistorySearch("");
                        void loadConversation(row.id);
                      }}
                    >
                      <span className="agent-history-glyph" aria-hidden="true">
                        {selected ? <Bot size={13} /> : <MessageCircle size={13} />}
                      </span>
                      <span className="agent-history-copy">
                        <strong>{row.title || "新的写作对话"}</strong>
                        <small>
                          {conversationWorkMode(row.purpose) === "global" ? "全书协作" : "当前章节"}
                          {row.updated_at ? ` · ${formatDate(row.updated_at)}` : ""}
                        </small>
                        <small className="agent-history-model">
                          <Cpu size={9} aria-hidden="true" />
                          {row.provider_name || "原模型"}
                          {row.provider_model ? ` · ${row.provider_model}` : ""}
                          {row.provider_available === false ? " · 已不可用" : ""}
                        </small>
                      </span>
                      {selected && <i>正在使用</i>}
                    </button>
                  );
                })
              ) : (
                <div className="agent-history-empty">
                  <MessageCircle size={18} />
                  <strong>{historySearch ? "没有匹配的对话" : "还没有历史对话"}</strong>
                  <small>{historySearch ? "换一个关键词试试" : "发送第一条消息后会自动保存在这里"}</small>
                </div>
              )}
            </div>
          </motion.section>
        )}
      </AnimatePresence>
      {imageId && (
        <div className="agent-image-auth">
          {canSeeImage ? (
            <label>
              <input
                type="checkbox"
                checked={allowImage}
                onChange={(event) => setAllowImage(event.target.checked)}
              />
              本次允许查看人物图
            </label>
          ) : (
            <small>当前模型不支持看图</small>
          )}
        </div>
      )}
      <div
        ref={transcript}
        className="agent-transcript"
        aria-live="polite"
        onScroll={(event) => setReadingEarlier(event.currentTarget.scrollTop < -48)}
      >
        <div className="agent-messages">
          {writing.active && <WritingSummary writing={writing} onOpen={()=>writing.show(true)}/>}
          {messages.length === 0 && !streamingText && !agentIsBusy ? (
            <AgentWelcome
              mode={workMode}
              target={target.type}
              hasChapter={Boolean(activeChapter)}
              available={quickPromptVisibility}
              next={automatic && !writing.active && !globalPending.length ? guide : undefined}
              onChoose={insertPrompt}
            />
          ) : (
            <>
              {messages.map((item) => {
                const content =
                  item.role === "assistant" ? assistantMessageText(item.content) : item.content;
                if (!content) return null;
                return item.status === "partial" ? (
                  <details className="agent-message agent-message-partial" key={item.id}>
                    <summary>上次未完成</summary>
                    <p>{content}</p>
                  </details>
                ) : (
                  <div className={`agent-message agent-message-${item.role}`} key={item.id}>
                    <span>
                      {item.role === "user" ? "你" : item.role === "assistant" ? "Agent" : "系统"}
                    </span>
                    <p>{content}</p>
                    {item.context_snapshot?.selection && (
                      <small className="agent-message-context">
                        选区 {item.context_snapshot.selection.start}–{item.context_snapshot.selection.end}
                      </small>
                    )}
                  </div>
                );
              })}
              <AnimatePresence initial={false}>
                {showThinkingTransition && (
                  <motion.div
                    key="agent-thinking"
                    className="agent-thinking"
                    role="status"
                    aria-label={thinkingTitle}
                    initial={reduceMotion ? false : { opacity: 0, y: 5 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                    transition={{ duration: reduceMotion ? 0 : 0.2 }}
                  >
                    <span className="agent-thinking-mark" aria-hidden="true">
                      <PencilLine size={13} />
                    </span>
                    <span className="agent-thinking-copy">
                      <strong>{thinkingTitle}</strong>
                      <small>{thinkingDetail}</small>
                    </span>
                    <span className="agent-thinking-ink" aria-hidden="true">
                      <span className="agent-thinking-dots">
                        <i />
                        <i />
                        <i />
                      </span>
                      <span className="agent-thinking-stroke" />
                    </span>
                  </motion.div>
                )}
              </AnimatePresence>
              {streamingText &&
                (!streamingMessageIdRef.current ||
                  !messages.some((item) => item.id === streamingMessageIdRef.current)) && (
                  <div className="agent-message agent-message-assistant agent-message-live">
                    <span>Agent</span>
                    <p>
                      {visibleAgentMessage(streamingText)}
                      <i className="agent-caret" />
                    </p>
                  </div>
                )}
            </>
          )}
        </div>
      </div>
      <div className="agent-compose">
        {readingEarlier && (
          <button
            type="button"
            className="agent-latest"
            aria-label="回到最新消息"
            title="回到最新消息"
            onClick={scrollToLatest}
          >
            <ArrowDown size={16} />
          </button>
        )}
        {automatic && !writing.active && !globalPending.length && !agentIsBusy && activeChapter?.status === "draft" &&
          activeChapter.revision_id && activeContent.trim() && (
            (packedDraft && (!guide || !!draftInstructions)) || /稿件|原稿|章节|拆|分章|梗概|大纲|章纲|每一?章|几章|段落|片段/.test(message)) && (
          <button type="button" className="ms-trigger" onClick={() => {
            const next = writingIntent(draftInstructions);
            if (packedDraft && next?.mode === "serial" && !manuscriptRequest(draftInstructions, activeChapter, chapters, draftHeadings)) planContinuation(next);
            else planDraft(draftInstructions, true);
          }}>
            <FileText size={13}/>
            {draftHeadings >= 2 ? "识别到 " + draftHeadings + " 章" : "按原稿规划"}
            <span>{packedDraft ? (draftInstructions ? "预览计划" : "预览分章") : "让 Agent 分析"}</span>
            <ArrowRight size={13}/>
          </button>
        )}
        <textarea
          ref={messageInput}
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              (event.metaKey || event.ctrlKey) &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              void send();
            }
          }}
          placeholder={
            globalPending.length
              ? "请先在校样中处理待确认的改动"
              : automatic && target.type !== "character"
                ? "写下想法，或试试「接着写五章」"
                : workMode === "global"
                ? "想从全书的哪条线索开始？"
                : target.type === "character"
                  ? "聊聊这个人物的故事…"
                  : "写下你的想法…"
          }
          rows={2}
          aria-label="发送给 Agent 的消息"
          disabled={globalPending.length > 0}
        />
        <div className="agent-compose-bar">
          {selectableProviders.length === 0 ? (
            <button className="leaf-connect-trigger" type="button" onClick={() => connect()}>
              <Sparkles size={14} />连接模型
            </button>
          ) : <label className="agent-provider" title={effectiveProviderLabel}>
            <Sparkles size={14} />
            <span aria-hidden="true">
              {conversationProviderUnavailable
                ? "原模型不可用"
                : providerSelectValue
                  ? modelLabel
                  : "尚未添加模型"}
            </span>
            <ChevronDown size={13} />
            <select
              value={providerSelectValue}
              onChange={(event) => changeConversationProvider(event.target.value)}
              disabled={agentIsBusy || selectableProviders.length === 0}
              aria-label="选择 Agent 模型"
              title={effectiveProviderLabel}
            >
              {!providerSelectValue && <option value="">尚未添加模型</option>}
              {providerSelectValue && !boundProviderIsSelectable && (
                <option value={providerSelectValue} disabled>
                  {effectiveProviderLabel} · 不可用
                </option>
              )}
              {selectableProviders.map((profile) => (
                <option key={profile.id} value={profile.id}>
                  {providerDisplayName(profile)}
                </option>
              ))}
            </select>
          </label>}
          {canSeeImage && (
            <span className="agent-vision" title="模型支持看图" role="img" aria-label="模型支持看图">
              <Eye size={15} />
            </span>
          )}
          {agentIsBusy ? (
            <button
              type="button"
              className="agent-submit agent-stop-button"
              onClick={() => void stopActiveRun()}
              disabled={stopping}
              title={stopping ? "正在停止…" : "停止"}
              aria-label="停止 Agent 当前任务"
            >
              {stopping ? <Loader2 className="spin" size={15} /> : <Square size={12} fill="currentColor" />}
            </button>
          ) : (
            <button
              type="button"
              className="agent-submit"
              onClick={() => void send()}
              title="发送（Ctrl / ⌘ + Enter）"
              aria-keyshortcuts="Control+Enter Meta+Enter"
              aria-label="发送"
              disabled={!message.trim() || globalPending.length > 0 || permission === "loading"}
            >
              <ArrowUp size={19} strokeWidth={2.2} />
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}

export default function StoryStudio({
  userId, hasLocalDraft, canon, job, onReview, onExport, reviewAvailable, onGenerate,
  project,
  storyMap,
  chapters,
  activeChapter,
  activeContent,
  assistantProvider,
  assistantProviders = [],
  memoryRun,
  projectMemory,
  initialMode = "characters",
  autoOpenAgent = false,
  onContentChange,
  onCreateChapter,
  onImport,
  onAnalyzeMemory,
  onRetryMemory,
  onMemoryRun,
  onModeChange,
  onChapter,
  onNotice,
}: StoryStudioProps) {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<StudioMode>(initialMode);
  const [visitedPlanning, setVisitedPlanning] = useState(false);
  useEffect(() => {
    if (mode === "planning") setVisitedPlanning(true);
  }, [mode]);
  const [agentWorkMode, setAgentWorkMode] = useState<AgentWorkMode>("chapter");
  const [entityView, setEntityView] = useState<EntityViewMode>(
    initialMode === "story-map" ? "graph" : "table",
  );
  const [selectedCharacterId, setSelectedCharacterId] = useState<string | null>(
    null,
  );
  const [editing, setEditing] = useState<CharacterCard | null>(null);
  const [isNewCharacter, setIsNewCharacter] = useState(false);
  const [expandedCharacter, setExpandedCharacter] =
    useState<CharacterCard | null>(null);
  const [manualPaths, setManualPaths] = useState<Set<string>>(new Set());
  const [previewProposals, setPreviewProposals] = useState<
    Record<string, AssistantProposal>
  >({});
  const [graphTarget, setGraphTarget] = useState<AgentTarget | null>(null);
  const [pendingPortrait, setPendingPortrait] = useState<File | null>(null);
  const [pendingPortraitUrl, setPendingPortraitUrl] = useState("");
  const changeMode = (next: StudioMode) => {
    setMode(next);
    if (next !== "story-map") setGraphTarget(null);
    onModeChange(next);
  };
  useEffect(() => {
    setMode(initialMode);
    setEntityView(initialMode === "story-map" ? "graph" : "table");
  }, [initialMode, project.id]);
  useEffect(() => {
    // Project changes are the reset boundary. Internal Agent-driven surface
    // changes also update `initialMode` in the shell, but must preserve the
    // draft person/edge that the user just asked to reveal.
    setIsNewCharacter(false);
    setSelectedCharacterId(null);
    setGraphTarget(null);
    setAgentWorkMode("chapter");
  }, [project.id]);
  const charactersQuery = useQuery({
    queryKey: ["characters", project.id],
    queryFn: () => getCharacters(project.id),
  });
  const graphQuery = useQuery({
    queryKey: ["story-graph", project.id, activeChapter?.id],
    queryFn: () => getStoryGraph(project.id, activeChapter?.id),
    enabled: Boolean(activeChapter),
    retry: false,
  });
  const characters = charactersQuery.data || [];
  const [editorProvider, setEditorProvider] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const d = useDesk({
    userId, project, chapters, chapter: activeChapter, content: activeContent,
    provider: editorProvider || assistantProvider?.id, change: onContentChange, open: onChapter, mode,
    setMode: changeMode, notify: (tone, msg) => notifyFallback(onNotice, tone, msg),
  });
  const writing = useSerialWriting(project.id, chapters, hasLocalDraft, d.goto);
  const selectedCharacter =
    characters.find((character) => character.id === selectedCharacterId) ||
    null;
  useEffect(() => {
    if (!selectedCharacterId && characters[0])
      setSelectedCharacterId(characters[0].id);
    if (
      selectedCharacterId &&
      !characters.some((character) => character.id === selectedCharacterId) &&
      !isNewCharacter
    )
      setSelectedCharacterId(characters[0]?.id || null);
  }, [characters, isNewCharacter, selectedCharacterId]);
  useEffect(() => {
    if (!isNewCharacter) {
      setEditing(
        selectedCharacter
          ? {
              ...selectedCharacter,
              aliases: [...selectedCharacter.aliases],
              tags: [...selectedCharacter.tags],
              custom_fields: { ...selectedCharacter.custom_fields },
            }
          : null,
      );
      setManualPaths(new Set());
    }
  }, [isNewCharacter, selectedCharacter]);
  useEffect(
    () => () => {
      if (pendingPortraitUrl) URL.revokeObjectURL(pendingPortraitUrl);
    },
    [pendingPortraitUrl],
  );
  useEffect(() => {
    const onMobilePanel = (event: Event) => {
      const panel = (
        event as CustomEvent<"agent" | "content" | "dossier" | "graph">
      ).detail;
      if (panel === "graph") {
        changeMode("story-map");
        setEntityView("graph");
      } else if (panel === "content" || panel === "dossier") {
        // Content returns to whichever writing/people/graph surface was open;
        // the mobile tab should not silently discard that context.
        return;
      } else if (panel === "agent") {
        return;
      } else if (mode === "story-map") {
        changeMode("characters");
        setEntityView("table");
      }
    };
    window.addEventListener("story-studio-mobile-panel", onMobilePanel);
    return () =>
      window.removeEventListener("story-studio-mobile-panel", onMobilePanel);
  }, [mode]);
  const saveCharacterMutation = useMutation({
    mutationFn: async () => {
      if (!editing) throw new Error("还没有选择人物");
      const saved = isNewCharacter
        ? await createCharacter(project.id, characterPayload(editing))
        : await updateCharacter(
            project.id,
            editing.id,
            characterPayload(editing),
          );
      if (pendingPortrait) {
        const portrait = await uploadCharacterPortrait(
          project.id,
          saved.id,
          pendingPortrait,
          `${saved.name}的人物肖像`,
        );
        const refreshed = await getCharacter(saved.id);
        return { ...refreshed, portrait, image_media_id: portrait.id };
      }
      return saved;
    },
    onSuccess: (saved) => {
      queryClient.setQueryData<CharacterCard[]>(
        ["characters", project.id],
        (current) => {
          const list = current || [];
          return isNewCharacter
            ? [...list, saved]
            : list.map((item) => (item.id === saved.id ? saved : item));
        },
      );
      setSelectedCharacterId(saved.id);
      setEditing({
        ...saved,
        aliases: [...saved.aliases],
        tags: [...saved.tags],
        custom_fields: { ...saved.custom_fields },
      });
      setIsNewCharacter(false);
      setPendingPortrait(null);
      if (pendingPortraitUrl) URL.revokeObjectURL(pendingPortraitUrl);
      setPendingPortraitUrl("");
      setManualPaths(new Set());
      notifyFallback(onNotice, "success", "人物卷宗已保存，当前设定已生效。\n");
    },
    onError: (error) =>
      notifyFallback(
        onNotice,
        "error",
        error instanceof Error ? error.message : "人物卷宗保存失败。\n",
      ),
  });
  const refreshProjectAfterProposal = useCallback(
    async (input?: AssistantProposal | AssistantProposal[]) => {
      const appliedProposals = Array.isArray(input)
        ? input
        : input
          ? [input]
          : [];
      try {
        const [
          latestProjects,
          latestCharacters,
          latestChapters,
          latestStoryMap,
          latestGraph,
        ] = await Promise.all([
          getProjects(),
          getCharacters(project.id),
          getChapters(project.id, false),
          getStoryMap(project.id),
          getStoryGraph(project.id, activeChapter?.id),
        ]);
        queryClient.setQueryData(["projects"], latestProjects);
        queryClient.setQueryData(["characters", project.id], latestCharacters);
        queryClient.setQueryData(["chapters", project.id], latestChapters);
        await queryClient.invalidateQueries({ queryKey: ["chapters", project.id, "detail"] });
        queryClient.setQueryData(["story-map", project.id], latestStoryMap);
        queryClient.setQueryData(
          ["story-graph", project.id, activeChapter?.id],
          latestGraph,
        );
        const targetProposal =
          appliedProposals.find(
            (proposal) => proposal.target.type === "character",
          ) || appliedProposals[0];
        const targetId = targetProposal?.target_id || targetProposal?.target.id;
        const current =
          editing && editing.id !== "new-character"
            ? latestCharacters.find((item) => item.id === editing.id)
            : targetId && targetProposal?.target.type === "character"
              ? latestCharacters.find((item) => item.id === targetId)
              : undefined;
        if (current) {
          setSelectedCharacterId(current.id);
          setEditing({
            ...current,
            aliases: [...current.aliases],
            tags: [...current.tags],
            custom_fields: { ...current.custom_fields },
          });
          setIsNewCharacter(false);
        }
      } catch (error) {
        notifyFallback(
          onNotice,
          "warning",
          error instanceof Error
            ? error.message
            : "提案已应用，但项目资料刷新失败，请稍后重试。",
        );
      }
    },
    [activeChapter?.id, editing, onNotice, project.id, queryClient],
  );
  const handleProposalPreview = useCallback((proposal: AssistantProposal) => {
    setPreviewProposals((current) => ({ ...current, [proposal.id]: proposal }));
  }, []);
  const dismissProposalPreview = useCallback((proposalId: string) => {
    setPreviewProposals((current) => {
      if (!current[proposalId]) return current;
      const next = { ...current };
      delete next[proposalId];
      return next;
    });
  }, []);
  const followAgentProposal = (proposal: AssistantProposal) => {
    if (agentWorkMode === "global" || d.book.permissions === "suggest") {
      changeMode("global-diff");
      notifyFallback(
        onNotice,
        "info",
        "Agent 正在整理改动，请在校样中确认。",
      );
      return;
    }
    const operation = String(proposal.operation || "").toLowerCase();
    const targetType = String(
      proposal.target_type || proposal.target.type || "",
    ).toLowerCase();
    const patch = chapterPatchValues(proposal);
    const chapterId = String(
      (targetType.includes("chapter") ? proposal.target_id || proposal.target.id : "") ||
        patch.chapter_id ||
        patch.chapterId ||
        "",
    );
    if (targetType.includes("chapter") || operation.includes("chapter")) {
      const chapter = chapters.find((item) => item.id === chapterId);
      if (chapter) onChapter(chapter);
      changeMode("manuscript");
      notifyFallback(
        onNotice,
        "info",
        chapter
          ? `Agent 正文改动已显示在《${chapter.title}》标题旁。`
          : "正文改动已生成，但对应稿纸暂未找到。",
      );
      return;
    }
    if (
      targetType.includes("graph") ||
      targetType.includes("thread") ||
      targetType.includes("relation") ||
      targetType.includes("relationship") ||
      operation.includes("graph")
    ) {
      changeMode("story-map");
      setEntityView("graph");
      setGraphTarget(proposal.target);
      notifyFallback(onNotice, "info", "Agent 正在图谱中生成节点和连线，完成后会自动保存。");
      return;
    }
    if (targetType.includes("character") || operation.includes("character")) {
      changeMode("characters");
      setEntityView("table");
      const targetId = proposal.target_id || proposal.target.id;
      const current = targetId
        ? characters.find((item) => item.id === targetId)
        : undefined;
      setManualPaths(new Set());
      if (current) {
        setIsNewCharacter(false);
        setSelectedCharacterId(current.id);
        setEditing({
          ...current,
          aliases: [...current.aliases],
          tags: [...current.tags],
          custom_fields: { ...current.custom_fields },
        });
      } else {
        setIsNewCharacter(true);
        setSelectedCharacterId("new-character");
        // Keep the form's canonical new-character identity. Agent values are
        // rendered as a non-persistent diff beside each field.
        setEditing(emptyCharacter(project.id));
      }
      notifyFallback(onNotice, "info", "Agent 正在人物卷宗中逐项填写，完成后会自动保存。");
    }
  };
  const handleManualCharacterChange = useCallback(
    (next: CharacterCard, path?: string) => {
      setEditing(next);
      if (path) setManualPaths((current) => new Set(current).add(path));
    },
    [],
  );
  const handleUpload = (file: File) => {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      notifyFallback(onNotice, "warning", "请选择 JPG、PNG 或 WebP 图片。\n");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      notifyFallback(onNotice, "warning", "图片不能超过 10 MB。\n");
      return;
    }
    if (!editing) return;
    const url = URL.createObjectURL(file);
    if (pendingPortraitUrl) URL.revokeObjectURL(pendingPortraitUrl);
    setPendingPortrait(file);
    setPendingPortraitUrl(url);
    setEditing({
      ...editing,
      portrait: {
        id: "local-preview",
        project_id: project.id,
        url,
        filename: file.name,
        alt: `${editing.name || "人物"}人物肖像`,
      },
    });
  };
  const removePortrait = async () => {
    if (!editing) return;
    if (pendingPortraitUrl) URL.revokeObjectURL(pendingPortraitUrl);
    setPendingPortrait(null);
    setPendingPortraitUrl("");
    if (
      editing.id !== "new-character" &&
      editing.portrait?.id &&
      editing.portrait.id !== "local-preview"
    ) {
      try {
        await deleteCharacterPortrait(
          project.id,
          editing.id,
          editing.image_media_id || editing.portrait.id,
        );
        const refreshed = await getCharacter(editing.id);
        queryClient.setQueryData<CharacterCard[]>(
          ["characters", project.id],
          (current) =>
            (current || []).map((item) =>
              item.id === refreshed.id ? refreshed : item,
            ),
        );
        setEditing(refreshed);
        return;
      } catch (error) {
        notifyFallback(
          onNotice,
          "warning",
          error instanceof Error ? error.message : "头像移除失败。\n",
        );
      }
    }
    setEditing({ ...editing, portrait: null });
  };
  const newCharacter = () => {
    changeMode("characters");
    setIsNewCharacter(true);
    setSelectedCharacterId("new-character");
    setEditing(emptyCharacter(project.id));
    setManualPaths(new Set());
  };
  const storyGraphFallback = useMemo(
    () => fallbackGraph(characters, storyMap, activeChapter),
    [activeChapter, characters, project, storyMap],
  );
  const persistedGraph = graphQuery.data ||
    storyMap.graph || { nodes: [], edges: [] };
  const graph = useMemo(
    () => mergeStoryGraphs(persistedGraph, storyGraphFallback),
    [persistedGraph, storyGraphFallback],
  );
  const liveProposals = useMemo(
    () =>
      Object.values(previewProposals).filter(
        (proposal) =>
          !proposal.scope_chapter_id ||
          proposal.scope_chapter_id === activeChapter?.id,
      ),
    [activeChapter?.id, previewProposals],
  );
  const visibleGraph = useMemo(
    () => graphWithAgentDrafts(graph, liveProposals),
    [graph, liveProposals],
  );
  const agentBuild = useMemo(
    () => summarizeAgentBuild(liveProposals, visibleGraph),
    [liveProposals, visibleGraph],
  );
  const draftCharacters = useMemo(
    () =>
      liveProposals
        .map((proposal) => {
          const character = proposalDraftCharacter(project.id, proposal);
          return character ? { proposal, character } : null;
        })
        .filter((item): item is AgentCharacterDraft => Boolean(item)),
    [liveProposals, project.id],
  );
  const globalDiffProposals = useMemo(
    () => {
      const chapterOrder = new Map(
        chapters.map((chapter) => [chapter.id, chapter.number]),
      );
      return Object.values(previewProposals)
        .filter(isPreviewProposal)
        .sort((left, right) => {
          const chapterId = (proposal: AssistantProposal) =>
            String(
              proposal.target_id ||
                proposal.scope_chapter_id ||
                proposal.target.chapter_id ||
                proposal.target.id ||
                "",
            );
          const leftOrder = chapterOrder.get(chapterId(left)) ?? Number.MAX_SAFE_INTEGER;
          const rightOrder = chapterOrder.get(chapterId(right)) ?? Number.MAX_SAFE_INTEGER;
          return leftOrder - rightOrder;
        });
    },
    [chapters, previewProposals],
  );
  const manuscriptAgentDraft = useMemo(
    () => d.book.permissions === "suggest" || agentWorkMode === "global" || !d.ready
      ? null
      : chapterAgentDraft(activeChapter, activeContent, liveProposals),
    [activeChapter, activeContent, liveProposals, d.book.permissions, agentWorkMode, d.ready],
  );
  const agentDrafts = useMemo(
    () => characterAgentDrafts(editing, liveProposals, manualPaths),
    [editing, liveProposals, manualPaths],
  );
  const target = useMemo<AgentTarget>(
    () =>
      mode === "characters" && editing
        ? { type: "character", id: editing.id }
        : mode === "story-map" && graphTarget
          ? graphTarget
        : { type: "project", id: project.id },
    [editing?.id, graphTarget, mode, project.id],
  );
  const headings = useMemo(() => headingCount(activeContent), [activeContent]);
  const step = nextWritingStep(activeChapter, chapters, activeContent, headings);
  const simple = mode === "manuscript" && activeChapter?.status === "draft" && chapters.length === 1;
  const busy = !!(
    chatBusy ||
    d.working ||
    manuscriptAgentDraft ||
    (!activeChapter && chapters.length) ||
    globalDiffProposals.length
  );
  const organize = (rewrite = false) => {
    const request = manuscriptRequest(
      rewrite ? "根据原稿，保留情节和人物关系，逐章修订。" : "只拆分原文。",
      activeChapter,
      chapters,
      headings,
      true,
    );
    if (!request) return;
    if (hasLocalDraft(request.chapter_id)) {
      notifyFallback(onNotice, "info", "稿纸正在保存，请保存后再核对分章。");
      return;
    }
    d.panel("chat");
    writing.planDraft(request, editorProvider || assistantProvider?.id || "");
  };
  const guide: GuideAction = writing.active
    ? {
        label: "查看写作进度",
        note: "继续上次的写作任务",
        run: () => {
          d.panel("chat");
          writing.show(true);
        },
      }
    : {
        ...step,
        disabled: busy,
        run: () => {
          if (busy) return;
          switch (step.kind) {
            case "blank":
              onCreateChapter();
              break;
            case "open":
              d.goto(step.next);
              break;
            case "tasks":
              d.panel("tasks");
              break;
            case "split":
              organize();
              break;
            case "next":
              d.panel("chat");
              writing.start({
                mode: "serial",
                count: 1,
                after_number: activeChapter!.number,
                target_words: project.target_word_count || 2000,
                instruction: "接着前文，推进尚未解决的情节。",
              });
              break;
            case "begin":
            case "append":
              void d.run(
                "continue",
                step.kind === "begin" ? "从本章开场写起。" : "不复述上文，自然接写一段。",
              );
              break;
          }
        },
      };
  const rewrite = () => {
    if (writing.active) {
      guide.run();
      return;
    }
    if (step.kind === "split" && !d.selection) {
      organize(true);
      return;
    }
    void d.run("rewrite", "在保留人物、事实和叙事视角的前提下，改善节奏与措辞。");
  };
  return (
    <LayoutGroup>
      <div className={["studio-page z-desk",simple&&"first-chapter", "mode-"+mode, d.focus && "in-focus",
        d.menu && "menu-open", !d.prefs.left && "rail-closed", !d.prefs.right && "dock-closed",
      ].filter(Boolean).join(" ")}
        data-tone={d.prefs.theme}
        style={{"--rail":d.prefs.rail+"px","--dock":d.prefs.dock+"px"} as CSSProperties}>
        <DeskTools d={d} pending={globalDiffProposals.length} next={guide} onRewrite={rewrite} onNew={onCreateChapter} />
        {d.bookError && <button className="desk-failure" onClick={d.reload}>构思数据未能载入，点击重试</button>}
        {d.menu && <button className="desk-scrim" aria-label="关闭目录" onClick={()=>d.setMenu(false)} />}
        <div className="studio-layout">
          <aside className="studio-sidebar">
            <BookHeader d={d} />
            {globalDiffProposals.length > 0 && (
              <section className="studio-diff-index" aria-label="全书 Diff 章节索引">
                <header>
                  <span>全书校样</span>
                  <small>{globalDiffProposals.length} 处</small>
                </header>
                {globalDiffProposals.map((proposal, index) => {
                  const chapterId = String(
                    proposal.target_id ||
                      proposal.scope_chapter_id ||
                      proposal.target.chapter_id ||
                      proposal.target.id ||
                      "",
                  );
                  const changedChapter = chapters.find((item) => item.id === chapterId);
                  return (
                    <button
                      type="button"
                      key={proposal.id}
                      onClick={() => {
                        changeMode("global-diff");
                        window.requestAnimationFrame(() =>
                          document
                            .getElementById(`global-diff-${proposal.id}`)
                            ?.scrollIntoView({ behavior: "smooth", block: "start" }),
                        );
                      }}
                    >
                      <b>{String(index + 1).padStart(2, "0")}</b>
                      <span>
                        <strong>
                          {changedChapter
                            ? `第 ${changedChapter.number} 章 · ${changedChapter.title}`
                            : "全书资料"}
                        </strong>
                        <small>
                          {proposal.status === "building" ? "正在修改" : "等待整批确认"}
                        </small>
                      </span>
                    </button>
                  );
                })}
              </section>
            )}
            {mode !== "characters" && <StudioChapterList
              chapters={chapters}
              activeChapterId={activeChapter?.id}
              onChapter={(chapter) => d.goto(chapter)}
            />}
            {mode === "characters" && (
              <div className="studio-character-list">
                <div className="studio-character-list-head">
                  <span>人物索引</span>
                  <button
                    className="quiet-icon"
                    onClick={newCharacter}
                    aria-label="新增人物"
                  >
                    <Plus size={15} />
                  </button>
                </div>
                {characters.map((character) => (
                  <button
                    className={`studio-character-list-item ${character.id === selectedCharacterId ? "is-selected" : ""}`}
                    key={character.id}
                    onClick={() => {
                      setIsNewCharacter(false);
                      setSelectedCharacterId(character.id);
                    }}
                  >
                    <CharacterPortrait character={character} />
                    <span>
                      <strong>{character.name || "未命名人物"}</strong>
                      <small>{character.role || "待补身份"}</small>
                    </span>
                    <span className={`mini-status status-${character.status}`}>
                      {character.status === "confirmed" || character.status === "active"
                        ? "已生效"
                        : character.status === "needs_review"
                          ? "需整理"
                          : "草稿"}
                    </span>
                  </button>
                ))}
                {draftCharacters.length > 0 && (
                  <div className="studio-list-agent-drafts">
                    <Sparkles size={13} /> {draftCharacters.length} 张人物草稿生成中
                  </div>
                )}
                {characters.length === 0 && draftCharacters.length === 0 && (
                  <div className="studio-list-empty">
                    <UserRound size={16} />
                    还没有人物
                    <br />
                    <small>可手动新增，或请 Agent 先搭一张卷宗。</small>
                  </div>
                )}
              </div>
            )}
          </aside>
          <Divider side="rail" d={d}/>
          <main className="studio-main">
            {memoryRun && ["queued", "running"].includes(memoryRun.status) && (
              <button
                type="button"
                className="memory-progress-notice"
                onClick={() => changeMode("memory")}
              >
                <span className="memory-progress-seal" aria-hidden="true">
                  <BookOpenCheck size={15} />
                </span>
                <span>
                  <small>全书记忆正在后台整理</small>
                  <strong>{memoryRun.phase_label || "收集已确认正文与最新变更"}</strong>
                  <i
                    role="progressbar"
                    aria-label="全书记忆整理进度"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(memoryRun.progress || 0)}
                  >
                    <b style={{ width: `${Math.max(3, memoryRun.progress || 0)}%` }} />
                  </i>
                </span>
                <em>{Math.round(memoryRun.progress || 0)}%</em>
              </button>
            )}
            <AgentLiveBuildRail
              summary={agentBuild}
              workMode={agentWorkMode}
              activeSurface={
                mode === "story-map" ||
                (mode === "characters" && entityView === "graph")
                  ? "graph"
                  : mode === "characters"
                    ? "characters"
                    : null
              }
              onShowCharacters={() => {
                changeMode("characters");
                setEntityView("table");
              }}
              onShowGraph={() => {
                changeMode("story-map");
                setEntityView("graph");
              }}
            />
            {(visitedPlanning || mode === "planning") && (
              <div hidden={mode !== "planning"}>
                {d.ready ? <Planning d={d}/> : !d.bookError && <p role="status">正在打开构思手记…</p>}
              </div>
            )}
            {mode === "planning" ? null :
             mode === "world" || mode === "threads" ? (
               <Suspense fallback={<p role="status">正在整理故事资料…</p>}>
                 {mode === "world" ? <World d={d} canon={canon}/> : <Threads d={d} story={storyMap}/>}
               </Suspense>
             ) :
             mode === "proof" ? <Proof key={activeChapter?.id} d={d} onReview={onReview} reviewAvailable={reviewAvailable} onExport={onExport}/> :
             mode === "global-diff" ? (
              <GlobalDiffWorkspace
                project={project}
                chapters={chapters}
                proposals={globalDiffProposals}
                onInspectChapter={(chapter) => {
                  onChapter(chapter);
                  changeMode("manuscript");
                }}
              />
            ) : mode === "memory" ? (
              <StoryOverview
                archive={<ContinuityArchive projectId={project.id} chapters={chapters} open={d.goto} version={d.book.version} run={memoryRun} onRun={onMemoryRun}/>}
                project={project}
                chapters={chapters}
                storyMap={storyMap}
                memoryRun={memoryRun}
                projectMemory={projectMemory}
                onAnalyze={onAnalyzeMemory}
                onRetry={onRetryMemory}
                onProposalsChanged={(rows) => refreshProjectAfterProposal(rows)}
              />
            ) : mode === "manuscript" ? (
              activeChapter ? <Manuscript key={activeChapter.id} d={d} draft={manuscriptAgentDraft} characters={characters}/> :
              <EmptyManuscript
                project={project}
                onCreateChapter={onCreateChapter}
                onStartCharacter={() => {
                  newCharacter();
                  d.panel("chat");
                  window.dispatchEvent(
                    new CustomEvent("story-studio-mobile-panel", {
                      detail: "agent",
                    }),
                  );
                  window.requestAnimationFrame(() => {
                    document
                      .querySelector<HTMLTextAreaElement>(
                        '.agent-compose textarea[aria-label="发送给 Agent 的消息"]',
                      )
                      ?.focus();
                  });
                }}
                onImport={onImport}
              />
            ) : mode === "story-map" || entityView === "graph" ? (
              activeChapter ? (
                <Suspense fallback={<p role="status">正在加载故事图谱…</p>}><StoryGraphView
                  projectId={project.id}
                  chapterId={activeChapter.id}
                  chapterTitle={activeChapter.title}
                  graph={visibleGraph}
                  onNotice={onNotice}
                  onTargetChange={setGraphTarget}
                /></Suspense>
              ) : (
                <EmptyStoryGraph
                  onCreateChapter={onCreateChapter}
                  onShowCharacters={() => {
                    changeMode("characters");
                    setEntityView("table");
                  }}
                />
              )
            ) : (
              <div className="character-workbench">
                <div className="character-workbench-head">
                  <div>
                    <span className="eyebrow">人物资料</span>
                    <h2>
                      {isNewCharacter
                        ? "新增人物卷宗"
                        : editing?.name || "选择一位人物"}
                    </h2>
                    <p>
                      左侧选人物，中间按表格编辑；右侧 Agent
                      会把对话实时落到字段里。
                    </p>
                  </div>
                  <div
                    className="view-switch"
                    role="group"
                    aria-label="人物观察方式"
                  >
                    <button
                      className={entityView === "table" ? "is-active" : ""}
                      onClick={() => setEntityView("table")}
                    >
                      <Table2 size={14} /> 表格
                    </button>
                    <button
                      className={
                        (entityView as EntityViewMode) === "graph"
                          ? "is-active"
                          : ""
                      }
                      onClick={() => {
                        setEntityView("graph");
                        changeMode("characters");
                      }}
                    >
                      <Network size={14} /> 关系图
                    </button>
                  </div>
                </div>
                <CharacterGallery
                  characters={characters}
                  draftCharacters={draftCharacters}
                  onOpen={setExpandedCharacter}
                  onCreate={newCharacter}
                />
                {editing ? (
                  <CharacterForm
                    character={editing}
                    onChange={handleManualCharacterChange}
                    onSave={() => void saveCharacterMutation.mutate()}
                    onUpload={handleUpload}
                    onRemovePortrait={() => void removePortrait()}
                    busy={saveCharacterMutation.isPending}
                    agentDrafts={agentDrafts}
                  />
                ) : (
                  <div className="studio-empty">
                    <UserRound size={22} />
                    <strong>选择或新增一位人物</strong>
                    <p>
                      每本小说都有独立的人物卷宗；手动填写和 Agent
                      填写会共用同一张表。
                    </p>
                    <button
                      className="button button-primary"
                      onClick={newCharacter}
                    >
                      <Plus size={14} /> 新增人物
                    </button>
                  </div>
                )}
              </div>
            )}
          </main>
          <Divider side="dock" d={d}/>
          <aside className="desk-dock">
            <nav className="desk-panel-tabs" aria-label="写作助手">
              {(["chat", "notes", "refs", "tasks"] as Panel[]).map((name, index) =>
                <button key={name} aria-pressed={d.prefs.panel===name} onClick={()=>d.panel(name)}>
                  {["对话","旁批","资料","任务"][index]}
                  {((name==="notes" && (d.trial || d.working)) || (name==="tasks" && (writing.active || reviewAvailable || memoryRun?.status==="running"))) && <i/>}
                </button>
              )}
            </nav>
            <div className="desk-chat" hidden={d.prefs.panel!=="chat"}>
              <AgentDock
                guide={mode === "manuscript" && activeChapter?.status === "draft" ? guide : undefined}
                onBusy={setChatBusy}
                writing={writing}
                activeContent={activeContent}
                onEditorProvider={setEditorProvider}
                hasLocalDraft={hasLocalDraft}
                permission={d.ready ? d.book.permissions : "loading"}
                project={project}
                target={target}
                character={
                  target.type !== "character"
                    ? null
                    : editing?.id === target.id
                      ? editing
                      : characters.find((person) => person.id === target.id) ?? null
                }
                graph={visibleGraph}
                chapters={chapters}
                activeChapter={activeChapter}
                onChapter={onChapter}
                assistantProvider={assistantProvider}
                assistantProviders={assistantProviders}
                onProposalPreview={handleProposalPreview}
                onProposalDismiss={dismissProposalPreview}
                onFollowProposal={followAgentProposal}
                onProposalApplied={async (proposal) => {
                  (Array.isArray(proposal) ? proposal : [proposal]).forEach((item) =>
                    dismissProposalPreview(item.id),
                  );
                  setManualPaths(new Set());
                  await refreshProjectAfterProposal(proposal);
                }}
                autoOpen={autoOpenAgent}
                onNotice={onNotice}
                workMode={agentWorkMode}
                onWorkModeChange={setAgentWorkMode}
                onOpenGlobalDiff={() => {
                  changeMode("global-diff");
                  window.dispatchEvent(new CustomEvent("story-studio-mobile-panel", {detail:"content"}));
                }}
                onMemoryRun={onMemoryRun}
              />
            </div>
            {d.prefs.panel==="notes" && <Notes d={d}/>}
            {d.prefs.panel==="refs" && <References d={d} characters={characters} canon={canon}/>}
            {d.prefs.panel==="tasks" && <Tasks d={d} serial={<WritingSummary writing={writing} onOpen={()=>{
              d.panel("chat");
              if (writing.task) writing.show(true);
              else writing.start();
            }}/>} job={job} memory={memoryRun} review={onReview} retry={()=>onRetryMemory?.()}/>}
          </aside>
        </div>
        {d.edit && <CardDialog d={d} characters={characters}/>}
        {expandedCharacter && (
          <CharacterDetailOverlay
            character={expandedCharacter}
            onClose={() => setExpandedCharacter(null)}
          />
        )}
      </div>
    </LayoutGroup>
  );
}

function StudioChapterList({
  chapters,
  activeChapterId,
  onChapter,
}: {
  chapters: Chapter[];
  activeChapterId?: string | null;
  onChapter: (chapter: Chapter) => void;
}) {
  const list = useRef<HTMLElement>(null);
  useEffect(() => {
    list.current?.querySelector('[aria-current="page"]')?.scrollIntoView({block:"nearest"});
  }, [activeChapterId]);
  return (
    <section
      ref={list}
      className="studio-chapter-list"
      aria-labelledby="studio-chapter-list-title"
    >
      <div className="studio-chapter-list-head">
        <span id="studio-chapter-list-title">目录</span>
        <small>{chapters.length} 张稿纸</small>
      </div>
      {chapters.length ? (
        chapters.map((chapter) => (
          <button
            type="button"
            className={`studio-chapter-item ${chapter.id === activeChapterId ? "is-selected" : ""}`}
            key={chapter.id}
            aria-label={chapter.title}
            aria-current={chapter.id === activeChapterId ? "page" : undefined}
            onClick={() => onChapter(chapter)}
          >
            <span className="studio-chapter-number">
              {String(chapter.number).padStart(2, "0")}
            </span>
            <span>
              <strong title={chapter.title}>{chapter.title?.replace(/^第[零一二三四五六七八九十百千万两0-9\s]+章[\s·：:、-]*/, "") || chapter.title || "未命名稿纸"}</strong>
              <small>
                {chapter.summary
                  ? chapter.summary.slice(0, 28)
                  : chapter.summary_status === "running"
                    ? "摘要整理中…"
                    : "尚未整理摘要"}
              </small>
            </span>
            <span
              className={`studio-chapter-status chapter-${chapter.status || "draft"}`}
              title={studioChapterStatusLabel(chapter.status)}
            >
              {chapter.status === "generating" ? (
                <Loader2 size={12} className="spin" />
              ) : chapter.status === "failed" ||
                chapter.status === "rejected" ? (
                <CircleAlert size={12} />
              ) : chapter.status === "accepted" ||
                chapter.status === "confirmed" ? (
                <Check size={12} />
              ) : (
                <PencilLine size={12} />
              )}
            </span>
          </button>
        ))
      ) : (
        <p className="studio-list-empty">
          还没有稿纸；回到工作台新建一张空白稿纸。
        </p>
      )}
    </section>
  );
}

function EmptyManuscript({ project, onCreateChapter, onStartCharacter, onImport }: Pick<StoryStudioProps, "project" | "onCreateChapter" | "onImport"> & {onStartCharacter: () => void}) {
  return (
    <div className="manuscript-editor">
      <div className="manuscript-editor-head">
        <div><span className="manuscript-kicker">{project.title}</span><h2>开始写作</h2></div>
      </div>
      <div className="manuscript-empty">
        <FileText size={24} />
        <strong>还没有稿纸</strong>
        <p>
          先铺一张空白稿纸，或把已有章节带进来；Agent
          也可以从全局设定开始搭骨架。
        </p>
        <div className="manuscript-empty-actions">
          <button
            type="button"
            className="button button-primary"
            onClick={onCreateChapter}
          >
            <Plus size={14} /> 开始写正文
          </button>
          <button
            type="button"
            className="button button-secondary"
            onClick={onStartCharacter}
          >
            <UserRound size={14} /> 和 Agent 定人物
          </button>
          <button
            type="button"
            className="button button-secondary"
            onClick={onImport}
          >
            <Upload size={14} /> 导入旧稿
          </button>
        </div>
      </div>
    </div>
  );
}
function StoryOverview({
  archive,
  project: projectInput,
  chapters,
  storyMap,
  memoryRun,
  projectMemory,
  onAnalyze,
  onRetry,
  onProposalsChanged,
}: {
  project: Project;
  chapters: Chapter[];
  storyMap: StoryMap;
  memoryRun: MemoryRun | null;
  projectMemory?: ProjectMemory | null;
  onAnalyze: () => void;
  onRetry?: () => void;
  onProposalsChanged: (proposals: AssistantProposal[]) => void | Promise<void>;
  archive: React.ReactNode;
}) {
  const threads = storyMap.threads || [];
  const timeline = storyMap.timeline || [];
  const characters = storyMap.characters || [];
  const projectSummary = projectMemory?.project_summary;
  const project = projectInput;
  const summaryText =
    projectSummary?.summary_text ||
    "章节被确认后，故事摘要、人物关系与情节线会在这里形成。也可以手动整理一遍全书。";
  const memoryIsRunning = Boolean(
    memoryRun && ["queued", "running"].includes(memoryRun.status),
  );
  const memoryFailed = Boolean(
    memoryRun && ["failed", "stale", "needs_retry"].includes(memoryRun.status),
  );
  return (
    <div className="story-overview">
      <div className="story-overview-hero">
        <div>
          <span className="eyebrow">故事摘要</span>
          <h2>{project.title}</h2>
          <p>
            {project.logline ||
              "还没有一句话梗概。可以在右侧告诉 Agent：这本故事最想留下什么。"}
          </p>
        </div>
        <div className="story-overview-seal">
          <Sparkles size={19} />
          <span>
            记忆
            <br />卷
          </span>
        </div>
      </div>
      {memoryRun && (memoryIsRunning || memoryFailed) && (
        <section className={`memory-run-sheet ${memoryFailed ? "is-failed" : "is-running"}`}>
          <div className="memory-run-sheet-head">
            <span className="memory-run-number">
              v{Math.max(1, (projectSummary?.memory_epoch || 0) + 1)}
            </span>
            <div>
              <small>{memoryFailed ? "本次整理未发布" : "下一版正在形成"}</small>
              <strong>
                {memoryRun.phase_label ||
                  (memoryFailed ? "旧版全书记忆仍在安全使用" : "正在整理全书记忆")}
              </strong>
            </div>
            <b>{memoryFailed ? "—" : `${Math.round(memoryRun.progress || 0)}%`}</b>
          </div>
          <div
            className="memory-run-progress"
            role="progressbar"
            aria-label="全书记忆整理进度"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={memoryFailed ? undefined : Math.round(memoryRun.progress || 0)}
          >
            <span style={{ width: `${memoryFailed ? 100 : Math.max(3, memoryRun.progress || 0)}%` }} />
          </div>
          <p>
            {memoryFailed
              ? memoryRun.error || "可以重新整理；已发布的旧版摘要不会被覆盖。"
              : `旧版全书记忆 v${projectSummary?.memory_epoch || 0} 仍在安全使用，并叠加最新变更账本；你可以继续写作和对话。`}
          </p>
          {memoryFailed && onRetry ? (
            <button type="button" className="button button-secondary button-small" onClick={onRetry}>
              <RefreshCw size={13} /> 重新整理
            </button>
          ) : null}
        </section>
      )}
      {archive}
      <div className="story-overview-grid">
        <section className="overview-card overview-summary-card">
          <div className="overview-card-head">
            <div>
              <span className="eyebrow">稳定版全书记忆</span>
              <h3>全书摘要 · v{projectSummary?.memory_epoch || 0}</h3>
            </div>
            <span
              className={`overview-status ${memoryRun?.status === "running" || memoryRun?.status === "queued" ? "is-running" : ""}`}
            >
              {memoryRun?.status === "running" || memoryRun?.status === "queued"
                ? "整理中"
                : projectSummary?.summary_text &&
                    projectSummary.status === "current"
                  ? "已整理"
                  : projectSummary
                    ? "需整理"
                    : "待建立"}
            </span>
          </div>
          <p className="overview-summary-text">{summaryText}</p>
          <div className="overview-card-actions">
            <button
              className="button button-secondary button-small"
              onClick={onAnalyze}
              disabled={
                memoryRun?.status === "running" ||
                memoryRun?.status === "queued"
              }
            >
              <RefreshCw size={13} />{" "}
              {memoryRun?.status === "running" || memoryRun?.status === "queued"
                ? "整理中…"
                : "分析全书"}
            </button>
            {projectSummary?.summary_text &&
            projectSummary.status === "current" ? (
              <span className="memory-applied-label">
                <Check size={13} /> 已自动更新
              </span>
            ) : null}
          </div>
        </section>
        <section className="overview-stat-card">
          <span className="overview-stat-icon">
            <UserRound size={15} />
          </span>
          <strong>{characters.length}</strong>
          <span>人物条目</span>
          <small>可继续补全人物弧</small>
        </section>
        <section className="overview-stat-card">
          <span className="overview-stat-icon">
            <Network size={15} />
          </span>
          <strong>{threads.length}</strong>
          <span>剧情线</span>
          <small>在关系图里连接主线</small>
        </section>
        <section className="overview-stat-card">
          <span className="overview-stat-icon">
            <Clock3 size={15} />
          </span>
          <strong>{timeline.length}</strong>
          <span>时间节点</span>
          <small>让前后发生顺序可见</small>
        </section>
      </div>
      <section className="overview-lanes">
        <div className="overview-section-head">
          <div>
            <span className="eyebrow">剧情线</span>
            <h3>正在发生的线索</h3>
          </div>
          <span>从图谱中继续编辑</span>
        </div>
        {threads.length ? (
          threads.slice(0, 5).map((thread) => (
            <div className="overview-lane" key={thread.id}>
              <span
                className="thread-color"
                style={{ background: thread.color || "#4F756B" }}
              />
              <div>
                <strong>{thread.title}</strong>
                <p>{thread.next_beat || thread.status || "等待下一拍"}</p>
              </div>
              <span className={`thread-status thread-${thread.status}`}>
                {thread.status === "active"
                  ? "进行中"
                  : thread.status || "待定"}
              </span>
            </div>
          ))
        ) : (
          <div className="overview-empty">
            <Network size={16} /> 暂无剧情线；完成一次故事整理后会显示在这里。
          </div>
        )}
      </section>
      {projectMemory?.chapter_summaries?.length ? (
        <section className="memory-chapter-index">
          <div className="overview-section-head">
            <div>
              <span className="eyebrow">章节记忆</span>
              <h3>已整理的章节</h3>
            </div>
            <span>{projectMemory.chapter_summaries.length} 章</span>
          </div>
          <div>
            {projectMemory.chapter_summaries
              .slice()
              .sort((left, right) => {
                const leftChapter = chapters.find((item) => item.id === left.chapter_id);
                const rightChapter = chapters.find((item) => item.id === right.chapter_id);
                return (leftChapter?.number || 0) - (rightChapter?.number || 0);
              })
              .map((summary) => {
                const chapter = chapters.find((item) => item.id === summary.chapter_id);
                return (
                  <article key={summary.id}>
                    <span>{chapter ? String(chapter.number).padStart(2, "0") : "—"}</span>
                    <div>
                      <strong>{chapter?.title || "章节记忆"}</strong>
                      <p>{summary.summary_text || "本章暂无摘要内容"}</p>
                    </div>
                    <small>v{summary.memory_epoch}</small>
                  </article>
                );
              })}
          </div>
        </section>
      ) : null}
      <MemoryProposalInbox
        projectId={project.id}
        memoryEpoch={projectMemory?.memory_epoch ?? project.memory_epoch}
        onChanged={onProposalsChanged}
      />
    </div>
  );
}
