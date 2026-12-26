import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import {
  addEdge,
  Background,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  ArrowRight,
  Check,
  Link2,
  Network,
  PencilLine,
  Plus,
  Sparkles,
  Table2,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { saveStoryGraph } from "./api";
import type {
  AgentTarget,
  AssistantProposalStatus,
  AssistantProposalUpdatePatch,
  EntityViewMode,
  SourceRef,
  StoryGraph,
  StoryGraphEdge,
  StoryGraphNode,
} from "./types";

type AgentDraftPatch = AssistantProposalUpdatePatch & {
  label?: string;
};

type StoryStudioProps = { onNotice?: (tone: "success" | "warning" | "error" | "info", message: string) => void };
type GraphData = {
  label: string;
  subtitle?: string;
  type: StoryGraphNode["type"];
  image_url?: string;
  status?: string;
  ref_id?: string | null;
  character_id?: string | null;
  chapter_id?: string | null;
  plot_thread_id?: string | null;
  source_refs?: SourceRef[];
  version?: number;
  agentDraft?: boolean;
  proposalId?: string;
  draftPatches?: AgentDraftPatch[];
  draftStatus?: AssistantProposalStatus;
  agentEndpointDraft?: boolean;
  [key: string]: unknown;
};
type FlowNode = Node<GraphData>;
type FlowEdgeData = {
  kind?: string;
  relation_type?: string;
  fullLabel?: string;
  status?: StoryGraphEdge["status"];
  directed?: boolean;
  weight?: number;
  source_refs?: SourceRef[];
  version?: number;
  agentDraft?: boolean;
  proposalId?: string;
  draftPatches?: AgentDraftPatch[];
  draftStatus?: AssistantProposalStatus;
};
type FlowEdge = Edge<FlowEdgeData>;

function fullFlowEdgeLabel(edge: Pick<FlowEdge, "label" | "data">) {
  if (typeof edge.data?.fullLabel === "string") return edge.data.fullLabel;
  return typeof edge.label === "string" ? edge.label : "";
}

function compactGraphEdgeLabel(value: unknown) {
  const label = String(value || "").trim();
  return label.length > 14 ? `${label.slice(0, 13)}…` : label;
}

function GraphNode({ data }: NodeProps<FlowNode>) {
  return (
    <div
      className={`story-flow-node node-${data.type} ${data.agentDraft ? "is-agent-draft" : ""} ${data.draftStatus === "building" ? "is-agent-building" : ""} ${data.agentEndpointDraft ? "is-agent-endpoint-draft" : ""}`}
    >
      <Handle type="target" position={Position.Left} />
      <div className="story-flow-node-icon">
        {data.image_url ? (
          <img src={data.image_url} alt="" />
        ) : data.type === "character" ? (
          <UserRound size={14} />
        ) : data.type === "thread" ? (
          <Network size={14} />
        ) : (
          <PencilLine size={14} />
        )}
      </div>
      <div>
        <strong>{data.label}</strong>
        {data.subtitle && <small>{data.subtitle}</small>}
      </div>
      {data.status && <em>{data.status}</em>}
      {data.agentDraft && data.proposalId && (
        <small className="agent-draft-batch-hint">
          {data.draftStatus === "building" ? "正在生成" : "正在自动保存"}
        </small>
      )}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

const graphNodeTypes = {
  character: GraphNode,
  thread: GraphNode,
  event: GraphNode,
};

function GraphRelationTable({
  edges,
  nodes,
  onPatch,
  onDelete,
  onAdd,
}: {
  edges: FlowEdge[];
  nodes: FlowNode[];
  onPatch: (id: string, patch: Partial<FlowEdge>) => void;
  onDelete: (id: string) => void;
  onAdd: (
    source: string,
    target: string,
    kind: string,
    label: string,
    directed: boolean,
    status: StoryGraphEdge["status"],
  ) => void;
}) {
  const [source, setSource] = useState(nodes[0]?.id || "");
  const [target, setTarget] = useState(nodes[1]?.id || nodes[0]?.id || "");
  const [kind, setKind] = useState("related");
  const [label, setLabel] = useState("");
  const [directed, setDirected] = useState(true);
  const [status, setStatus] = useState<StoryGraphEdge["status"]>("active");
  const nodeLabel = (id: string) =>
    nodes.find((node) => node.id === id)?.data.label || "未命名节点";
  return (
    <section
      className="relation-table-shell"
      aria-labelledby="relation-table-title"
    >
      <div className="relation-table-head">
        <div>
          <span className="eyebrow">关系索引</span>
          <h3 id="relation-table-title">关系表</h3>
          <p>表格与关系图共享同一份数据，键盘也能完整编辑。</p>
        </div>
        <span className="relation-table-count">{edges.length} 条连线</span>
      </div>
      <div className="relation-table-wrap">
        <table className="relation-table">
          <caption className="visually-hidden">人物和情节关系</caption>
          <thead>
            <tr>
              <th scope="col">来源</th>
              <th scope="col">目标</th>
              <th scope="col">类型</th>
              <th scope="col">标签</th>
              <th scope="col">方向</th>
              <th scope="col">状态</th>
              <th scope="col">
                <span className="visually-hidden">操作</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {edges.map((edge) => (
              <tr key={edge.id}>
                <td>
                  <select
                    aria-label="关系来源"
                    value={edge.source}
                    onChange={(event) =>
                      onPatch(edge.id, { source: event.target.value })
                    }
                  >
                    {nodes.map((node) => (
                      <option value={node.id} key={node.id}>
                        {nodeLabel(node.id)}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <select
                    aria-label="关系目标"
                    value={edge.target}
                    onChange={(event) =>
                      onPatch(edge.id, { target: event.target.value })
                    }
                  >
                    {nodes.map((node) => (
                      <option value={node.id} key={node.id}>
                        {nodeLabel(node.id)}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <input
                    aria-label="关系类型"
                    value={String(edge.data?.kind || "related")}
                    onChange={(event) =>
                      onPatch(edge.id, {
                        data: { ...edge.data, kind: event.target.value },
                      })
                    }
                  />
                </td>
                <td>
                  <input
                    aria-label="关系标签"
                    value={fullFlowEdgeLabel(edge)}
                    onChange={(event) =>
                      onPatch(edge.id, { label: event.target.value })
                    }
                    placeholder="可选"
                  />
                </td>
                <td>
                  <select
                    aria-label="关系方向"
                    value={edge.markerEnd ? "directed" : "undirected"}
                    onChange={(event) =>
                      onPatch(edge.id, {
                        markerEnd:
                          event.target.value === "directed"
                            ? { type: MarkerType.ArrowClosed }
                            : undefined,
                      })
                    }
                  >
                    <option value="directed">有向</option>
                    <option value="undirected">无向</option>
                  </select>
                </td>
                <td>
                  <select
                    aria-label="关系状态"
                    value={String(edge.data?.status || "pending")}
                    onChange={(event) =>
                      onPatch(edge.id, {
                        data: {
                          ...edge.data,
                          status: event.target
                            .value as StoryGraphEdge["status"],
                        },
                      })
                    }
                  >
                    <option value="pending">草稿</option>
                    <option value="active">已生效</option>
                    <option value="needs_review">需整理</option>
                    <option value="confirmed">已确认</option>
                    <option value="draft">草稿</option>
                  </select>
                </td>
                <td>
                  <button
                    className="quiet-icon"
                    type="button"
                    onClick={() => onDelete(edge.id)}
                    aria-label={`删除${nodeLabel(edge.source)}与${nodeLabel(edge.target)}的关系`}
                  >
                    <Trash2 size={14} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {edges.some((edge) => edge.data?.agentDraft) && (
          <div className="story-graph-agent-drafts" aria-label="Agent 图谱草稿">
            {edges
              .filter((edge) => edge.data?.agentDraft)
              .map((edge) => (
                <AgentGraphEdgeDraft key={edge.id} edge={edge} nodes={nodes} />
              ))}
          </div>
        )}
        {edges.length === 0 && (
          <div className="relation-table-empty">
            <Link2 size={17} /> 还没有关系；从下方添加第一条。
          </div>
        )}
      </div>
      <form
        className="relation-add-row"
        onSubmit={(event) => {
          event.preventDefault();
          if (!source || !target || source === target) return;
          onAdd(
            source,
            target,
            kind.trim() || "related",
            label.trim(),
            directed,
            status,
          );
          setLabel("");
        }}
      >
        <strong>新增关系</strong>
        <select
          aria-label="新关系来源"
          value={source}
          onChange={(event) => setSource(event.target.value)}
        >
          {nodes.map((node) => (
            <option value={node.id} key={node.id}>
              {nodeLabel(node.id)}
            </option>
          ))}
        </select>
        <ArrowRight size={14} aria-hidden="true" />
        <select
          aria-label="新关系目标"
          value={target}
          onChange={(event) => setTarget(event.target.value)}
        >
          {nodes.map((node) => (
            <option value={node.id} key={node.id}>
              {nodeLabel(node.id)}
            </option>
          ))}
        </select>
        <input
          aria-label="新关系类型"
          value={kind}
          onChange={(event) => setKind(event.target.value)}
          placeholder="类型"
        />
        <input
          aria-label="新关系标签"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          placeholder="标签"
        />
        <select
          aria-label="新关系方向"
          value={directed ? "directed" : "undirected"}
          onChange={(event) => setDirected(event.target.value === "directed")}
        >
          <option value="directed">有向</option>
          <option value="undirected">无向</option>
        </select>
        <select
          aria-label="新关系状态"
          value={status}
          onChange={(event) =>
            setStatus(event.target.value as StoryGraphEdge["status"])
          }
        >
          <option value="pending">草稿</option>
          <option value="active">已生效</option>
          <option value="needs_review">需整理</option>
        </select>
        <button
          className="button button-secondary button-small"
          type="submit"
          disabled={nodes.length < 2 || source === target}
        >
          <Plus size={13} /> 添加
        </button>
      </form>
    </section>
  );
}

function AgentGraphEdgeDraft({
  edge,
  nodes,
}: {
  edge: FlowEdge;
  nodes: FlowNode[];
}) {
  const source =
    nodes.find((node) => node.id === edge.source)?.data.label || "起点";
  const target =
    nodes.find((node) => node.id === edge.target)?.data.label || "终点";
  return (
    <article className="story-graph-agent-draft">
      <div>
        <span className="eyebrow"><Sparkles size={11} /> Agent 图谱草稿</span>
        <strong>
          {source} <ArrowRight size={12} aria-hidden="true" /> {target}
        </strong>
        <small>
          {edge.data?.draftStatus === "building"
            ? "正在连接人物与情节…"
            : `${fullFlowEdgeLabel(edge) || "建议关系"} · 虚线预览`}
        </small>
      </div>
      {edge.data?.proposalId && (
        <span className="agent-draft-batch-hint">
          {edge.data.draftStatus === "building" ? "连线生成中" : "连线正在自动保存"}
        </span>
      )}
    </article>
  );
}

export default function StoryGraphView({
  projectId,
  chapterId,
  chapterTitle,
  graph,
  onNotice,
  onTargetChange,
}: {
  projectId: string;
  chapterId: string;
  chapterTitle: string;
  graph: StoryGraph;
  onNotice?: StoryStudioProps["onNotice"];
  onTargetChange?: (target: AgentTarget) => void;
}) {
  const queryClient = useQueryClient();
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<FlowEdge>([]);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [edgeLabel, setEdgeLabel] = useState("");
  const [dirty, setDirty] = useState(false);
  const [saveTick, setSaveTick] = useState(0);
  const [saveErrorAtVersion, setSaveErrorAtVersion] = useState(-1);
  const graphChangeVersionRef = useRef(0);
  const [graphViewMode, setGraphViewMode] = useState<EntityViewMode>(() =>
    typeof window !== "undefined" && window.innerWidth < 760
      ? "table"
      : "graph",
  );
  const [deletedEdgeIds, setDeletedEdgeIds] = useState<string[]>([]);
  // StoryStudio merges durable nodes with derived fallback nodes before this
  // view renders. Keep the canvas bound to that merged snapshot so a project
  // with no persisted nodes still shows its derived story map.
  const sourceGraph = graph;
  const markGraphDirty = useCallback(() => {
    graphChangeVersionRef.current += 1;
    setDirty(true);
    setSaveErrorAtVersion(-1);
    setSaveTick(graphChangeVersionRef.current);
  }, []);
  useEffect(() => {
    const nextNodes: FlowNode[] = sourceGraph.nodes.map((node) => ({
        id: node.id,
        type: node.type,
        position: node.position,
        data: {
          ...(node.data || {}),
          label: node.label,
          subtitle: node.subtitle,
          type: node.type,
          image_url: node.image_url,
          status: node.status,
          ref_id: node.ref_id ?? null,
          character_id: node.character_id ?? null,
          chapter_id: node.chapter_id ?? null,
          plot_thread_id: node.plot_thread_id ?? null,
          source_refs: node.source_refs || [],
          version: node.version,
        },
      }));
    const nextEdges: FlowEdge[] = sourceGraph.edges.map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        label: compactGraphEdgeLabel(edge.label),
        type: "smoothstep",
        labelShowBg: true,
        labelBgPadding: [7, 4],
        labelBgBorderRadius: 2,
        markerEnd:
          edge.direction === "directed"
            ? { type: MarkerType.ArrowClosed }
            : undefined,
        className: edge.data?.agentDraft ? "agent-draft-edge" : undefined,
        animated: Boolean(edge.data?.agentDraft),
        data: {
          ...(edge.data || {}),
          fullLabel: edge.label,
          kind: edge.kind,
          relation_type: edge.relation_type || edge.kind,
          status: edge.status,
          directed: edge.directed ?? edge.direction === "directed",
          weight: edge.weight,
          source_refs: edge.source_refs || [],
          version: edge.version,
        },
    }));
    // React Flow discards handle bounds when a replacement node has no
    // measurement. A streamed edge alone won't trigger a new ResizeObserver
    // notification for its unchanged endpoints.
    setNodes((previous) => {
      const byId = new Map(previous.map((node) => [node.id, node]));
      return nextNodes.map((node) => {
        const old = byId.get(node.id);
        return old?.type === node.type && old?.measured
          ? { ...node, measured: old.measured }
          : node;
      });
    });
    // Keep edges mounted through every streamed patch. React Flow updates the
    // handle coordinates after node measurement; removing or hiding the edge
    // here causes visible flashes and can starve during rapid patch bursts.
    setEdges(nextEdges);
  }, [sourceGraph, setEdges, setNodes]);
  useEffect(() => {
    graphChangeVersionRef.current = 0;
    setSaveTick(0);
    setSaveErrorAtVersion(-1);
    setDirty(false);
    setDeletedEdgeIds([]);
  }, [chapterId]);
  const selectedEdge = edges.find((edge) => edge.id === selectedEdgeId);
  const persistedEdgeIds = useMemo(
    () =>
      new Set(
        sourceGraph.edges
          .filter((edge) => !edge.data?.agentDraft)
          .map((edge) => edge.id),
      ),
    [sourceGraph.edges],
  );
  useEffect(
    () => setEdgeLabel(selectedEdge ? fullFlowEdgeLabel(selectedEdge) : ""),
    [selectedEdge],
  );
  const saveMutation = useMutation({
    mutationFn: async ({ changeVersion }: { changeVersion: number }) => ({
      saved: await saveStoryGraph(
        projectId,
        chapterId,
        {
          nodes: nodes
            .filter((node) => !node.data.agentDraft)
            .map((node) => ({
              id: node.id,
              type: node.type as StoryGraphNode["type"],
              label: String(node.data.label || "未命名节点"),
              subtitle:
                typeof node.data.subtitle === "string"
                  ? node.data.subtitle
                  : undefined,
              image_url:
                typeof node.data.image_url === "string"
                  ? node.data.image_url
                  : undefined,
              status:
                typeof node.data.status === "string"
                  ? node.data.status
                  : undefined,
              position: node.position,
              data: node.data,
              scope_chapter_id: chapterId,
              ref_id:
                typeof node.data.ref_id === "string"
                  ? node.data.ref_id
                  : undefined,
              character_id:
                typeof node.data.character_id === "string"
                  ? node.data.character_id
                  : undefined,
              chapter_id:
                typeof node.data.chapter_id === "string"
                  ? node.data.chapter_id
                  : undefined,
              plot_thread_id:
                typeof node.data.plot_thread_id === "string"
                  ? node.data.plot_thread_id
                  : undefined,
              source_refs: node.data.source_refs,
              version: node.data.version,
            })),
          edges: edges
            .filter((edge) => !edge.data?.agentDraft)
            .map((edge) => ({
              id: edge.id,
              source: edge.source,
              target: edge.target,
              label: fullFlowEdgeLabel(edge) || undefined,
              kind: String(edge.data?.kind || "relationship"),
              relation_type: String(
                edge.data?.kind || edge.data?.relation_type || "related",
              ),
              direction: edge.markerEnd ? "directed" : "undirected",
              directed: Boolean(edge.markerEnd),
              weight: edge.data?.weight,
              source_refs: edge.data?.source_refs,
              data: edge.data,
              scope_chapter_id: chapterId,
              status:
                (edge.data?.status as StoryGraphEdge["status"]) || "active",
              version: edge.data?.version,
            })),
          version: graph.version,
          layout_version: graph.layout_version,
        },
        { deletedEdgeIds, expectedLayoutVersion: graph.layout_version },
      ),
      changeVersion,
    }),
    onSuccess: ({ saved, changeVersion }) => {
      queryClient.setQueryData(["story-graph", projectId, chapterId], saved);
      if (graphChangeVersionRef.current === changeVersion) {
        setDirty(false);
        setDeletedEdgeIds([]);
      }
    },
    onError: (_error, variables) => {
      setSaveErrorAtVersion(variables.changeVersion);
      notifyFallback(
        onNotice,
        "warning",
        "图谱自动保存失败；本地编辑仍保留，继续修改后会再次保存。",
      );
    },
  });
  useEffect(() => {
    if (
      !dirty ||
      saveMutation.isPending ||
      saveErrorAtVersion === graphChangeVersionRef.current
    ) {
      return undefined;
    }
    const timer = window.setTimeout(
      () => saveMutation.mutate({ changeVersion: graphChangeVersionRef.current }),
      700,
    );
    return () => window.clearTimeout(timer);
  }, [dirty, saveErrorAtVersion, saveMutation.isPending, saveTick]);
  const connect = useCallback(
    (connection: Connection) => {
      if (
        !connection.source ||
        !connection.target ||
        connection.source === connection.target
      )
        return;
      setEdges((current) =>
        addEdge(
          {
            ...connection,
            id: `edge-${Date.now()}`,
            type: "smoothstep",
            label: "新关系",
            markerEnd: { type: MarkerType.ArrowClosed },
            data: {
              kind: "relationship",
              status: "active",
              fullLabel: "新关系",
            },
          },
          current,
        ),
      );
      markGraphDirty();
    },
    [markGraphDirty, setEdges],
  );
  const updateSelectedEdge = () => {
    if (!selectedEdgeId) return;
    setEdges((current) =>
      current.map((edge) =>
        edge.id === selectedEdgeId
          ? {
              ...edge,
              label: compactGraphEdgeLabel(edgeLabel.trim() || "关系"),
              data: {
                ...edge.data,
                fullLabel: edgeLabel.trim() || "关系",
                status: "active",
              },
            }
          : edge,
      ),
    );
    markGraphDirty();
  };
  const patchEdge = (id: string, patch: Partial<FlowEdge>) => {
    setEdges((current) =>
      current.map((edge) => {
        if (edge.id !== id) return edge;
        if (typeof patch.label !== "string") return { ...edge, ...patch };
        return {
          ...edge,
          ...patch,
          label: compactGraphEdgeLabel(patch.label),
          data: { ...edge.data, ...patch.data, fullLabel: patch.label },
        };
      }),
    );
    markGraphDirty();
  };
  const addRelation = (
    source: string,
    target: string,
    kind: string,
    label: string,
    directed: boolean,
    status: StoryGraphEdge["status"],
  ) => {
    setEdges((current) => [
      ...current,
      {
        id: `edge-${Date.now()}`,
        source,
        target,
        label: compactGraphEdgeLabel(label || kind),
        type: "smoothstep",
        markerEnd: directed ? { type: MarkerType.ArrowClosed } : undefined,
        data: {
          kind,
          fullLabel: label || kind,
          status: status === "pending" ? "active" : status,
        },
      },
    ]);
    markGraphDirty();
  };
  const removeEdge = (id: string) => {
    if (edges.find((edge) => edge.id === id)?.data?.agentDraft) return;
    setEdges((current) => current.filter((edge) => edge.id !== id));
    if (persistedEdgeIds.has(id))
      setDeletedEdgeIds((current) =>
        current.includes(id) ? current : [...current, id],
      );
    if (selectedEdgeId === id) setSelectedEdgeId(null);
    markGraphDirty();
  };
  const removeSelectedEdge = () => {
    if (!selectedEdgeId) return;
    removeEdge(selectedEdgeId);
  };
  return (
    <div className="story-graph-shell">
      <div className="story-graph-toolbar">
        <div>
          <span className="eyebrow">故事图谱</span>
          <h2>把人物和情节线牵在一起</h2>
          <small className="story-graph-chapter-scope">当前章节 · {chapterTitle}</small>
        </div>
        <div className="story-graph-actions">
          <div className="view-switch" role="group" aria-label="图谱观察方式">
            <button
              className={graphViewMode === "graph" ? "is-active" : ""}
              onClick={() => setGraphViewMode("graph")}
            >
              <Network size={13} /> 关系图
            </button>
            <button
              className={graphViewMode === "table" ? "is-active" : ""}
              onClick={() => setGraphViewMode("table")}
            >
              <Table2 size={13} /> 关系表
            </button>
          </div>
          <span className={dirty || saveMutation.isPending ? "graph-dirty" : "graph-saved"}>
            {saveMutation.isPending
              ? "自动保存中…"
              : dirty
                ? "等待自动保存"
                : "已自动保存"}
          </span>
        </div>
      </div>
      {graphViewMode === "table" ? (
        <GraphRelationTable
          edges={edges}
          nodes={nodes}
          onPatch={patchEdge}
          onDelete={removeEdge}
          onAdd={addRelation}
        />
      ) : (
        <div className="story-graph-canvas">
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={graphNodeTypes}
            onNodesChange={(changes) => {
              onNodesChange(changes);
              if (
                changes.some(
                  (change) =>
                    change.type === "position" ||
                    change.type === "remove" ||
                    change.type === "add",
                )
              )
                markGraphDirty();
            }}
            onEdgesChange={(changes) => {
              changes
                .filter((change) => change.type === "remove")
                .forEach((change) => removeEdge(change.id));
              onEdgesChange(changes);
              if (changes.some((change) => change.type !== "select"))
                markGraphDirty();
            }}
            onConnect={connect}
            onNodeClick={(_, node) =>
              onTargetChange?.(graphNodeTarget(node, chapterId))
            }
            onEdgeClick={(_, edge) => {
              setSelectedEdgeId(edge.id);
              onTargetChange?.({
                type: "relationship",
                id: edge.id,
                chapter_id: chapterId,
              });
            }}
            onPaneClick={() =>
              onTargetChange?.({
                type: "chapter",
                id: chapterId,
                chapter_id: chapterId,
              })
            }
            fitView
            minZoom={0.25}
            maxZoom={1.7}
            aria-label="可编辑故事关系图"
          >
            <Background color="rgba(74,84,78,.13)" gap={28} size={1} />
            <Controls showInteractive={false} />
            <MiniMap
              ariaLabel="当前章节图谱缩略图"
              pannable
              zoomable
              maskColor="rgba(79, 117, 107, .12)"
              bgColor="#F7F5EC"
              nodeStrokeColor="#FCFBF5"
              nodeBorderRadius={2}
              style={{ width: 148, height: 96 }}
              nodeColor={(node) =>
                node.type === "character"
                  ? "#A9463B"
                  : node.type === "thread"
                    ? "#4F756B"
                    : "#927A4D"
              }
            />
          </ReactFlow>
          <span className="story-graph-minimap-label" aria-hidden="true">
            章节缩略图
          </span>
          {nodes.length === 0 && (
            <span className="story-graph-minimap-empty" aria-hidden="true">
              本章暂无节点
            </span>
          )}
          {edges.some((edge) => edge.data?.agentDraft) && (
            <div className="story-graph-agent-drafts" aria-label="Agent 图谱草稿">
              {edges
                .filter((edge) => edge.data?.agentDraft)
                .map((edge) => (
                  <AgentGraphEdgeDraft key={edge.id} edge={edge} nodes={nodes} />
                ))}
            </div>
          )}
          {selectedEdge && (
            <aside className="story-edge-inspector">
              <div>
                <span className="eyebrow">关系详情</span>
                <button
                  className="quiet-icon"
                  onClick={() => setSelectedEdgeId(null)}
                  aria-label="关闭关系编辑"
                >
                  <X size={14} />
                </button>
              </div>
              <label className="field">
                <span>关系标签</span>
                <input
                  value={edgeLabel}
                  onChange={(event) => setEdgeLabel(event.target.value)}
                  placeholder="例如：互相试探"
                />
              </label>
              <p>
                标签更新后会自动保存；之后可在关系表里继续补充来源和说明。
              </p>
              <div>
                <button
                  className="button button-secondary button-small"
                  onClick={updateSelectedEdge}
                >
                  <Check size={13} /> 更新标签
                </button>
                <button
                  className="text-button text-danger"
                  onClick={removeSelectedEdge}
                >
                  <Trash2 size={13} /> 删除连线
                </button>
              </div>
            </aside>
          )}
        </div>
      )}
      <div className="story-graph-help">
        <span>
          <Link2 size={13} /> 从节点边缘拖出连线
        </span>
        <span>
          <Table2 size={13} /> 关系表可编辑完整字段
        </span>
        <span>
          <Sparkles size={13} /> 虚线表示 Agent 正在生成
        </span>
      </div>
    </div>
  );
}


function graphNodeTarget(
  node: FlowNode,
  chapterId: string,
): AgentTarget {
  const data = node.data;
  if (data.type === "character") {
    return {
      type: "character",
      id: data.character_id || data.ref_id || node.id,
      chapter_id: chapterId,
    };
  }
  if (data.type === "thread") {
    return {
      type: "thread",
      id: data.plot_thread_id || data.ref_id || node.id,
      chapter_id: chapterId,
    };
  }
  if (data.chapter_id) {
    return { type: "chapter", id: data.chapter_id };
  }
  return { type: "chapter", id: chapterId, chapter_id: chapterId };
}


function notifyFallback(onNotice: StoryStudioProps["onNotice"], tone: "success" | "warning" | "error" | "info", message: string) { onNotice?.(tone, message); }
