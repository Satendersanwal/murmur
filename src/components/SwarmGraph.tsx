"use client";

import { useEffect, useMemo, useState } from "react";
import ReactFlow, {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  type Edge,
  type Node,
  type ReactFlowInstance,
} from "reactflow";
import "reactflow/dist/style.css";
import { useSwarm, type AgentNode } from "@/lib/store";
import { AgentFlowNode, type FlowNodeData } from "./AgentFlowNode";

const nodeTypes = { agent: AgentFlowNode };

const COL = 270;
const ROW = 145;

/** Longest-path layering so dependencies always flow downward. */
function layout(agents: Record<string, AgentNode>): Record<string, { x: number; y: number }> {
  const depth: Record<string, number> = {};
  const get = (id: string): number => {
    if (depth[id] != null) return depth[id];
    const a = agents[id];
    if (!a) return 0;
    if (a.agentType === "planner") return (depth[id] = 0);
    if (a.agentType === "synthesizer") return (depth[id] = 0); // fixed up below
    const deps = a.dependsOn.map((d) => `agent-${d}`).filter((d) => agents[d]);
    depth[id] = deps.length ? 1 + Math.max(...deps.map(get)) : 1;
    return depth[id];
  };
  Object.keys(agents).forEach((id) => {
    if (agents[id].agentType !== "validator") get(id);
  });

  const workerDepths = Object.entries(agents)
    .filter(([, a]) => a.agentType !== "planner" && a.agentType !== "validator" && a.agentType !== "synthesizer")
    .map(([id]) => depth[id] ?? 1);
  const maxWorker = workerDepths.length ? Math.max(...workerDepths) : 1;

  Object.entries(agents).forEach(([id, a]) => {
    if (a.agentType === "synthesizer") depth[id] = maxWorker + 1;
  });

  // Bucket by depth and spread vertically, centered.
  const byDepth: Record<number, string[]> = {};
  Object.entries(agents).forEach(([id, a]) => {
    if (a.agentType === "validator") return;
    const d = depth[id] ?? 1;
    (byDepth[d] ??= []).push(id);
  });

  const pos: Record<string, { x: number; y: number }> = {};
  const maxDepth = Math.max(0, ...Object.keys(byDepth).map(Number));
  Object.entries(byDepth).forEach(([d, ids]) => {
    ids.forEach((id, i) => {
      pos[id] = { x: Number(d) * COL, y: (i - (ids.length - 1) / 2) * ROW };
    });
  });
  // Validator sits above the middle of the graph, which keeps it narrow enough to read.
  const top = Math.min(0, ...Object.values(pos).map((p) => p.y));
  pos["validator"] = { x: (maxDepth / 2) * COL, y: top - ROW * 1.25 };
  return pos;
}

const EDGE_COLOR: Record<string, string> = {
  assign: "#a78bfa",
  depends: "#64748b",
  review: "#fb7185",
  revise: "#f59e0b",
  result: "#c084fc",
  context: "#475569",
};

export function SwarmGraph() {
  const agents = useSwarm((s) => s.agents);
  const edges = useSwarm((s) => s.edges);
  const selected = useSwarm((s) => s.selected);
  const select = useSwarm((s) => s.select);

  const pos = useMemo(() => layout(agents), [agents]);

  // Glide the camera to keep every agent in view as new ones appear.
  const goal = useSwarm((s) => s.goal);
  const nodeCount = Object.keys(agents).length;
  const [flow, setFlow] = useState<ReactFlowInstance | null>(null);
  useEffect(() => {
    if (!flow || !nodeCount) return;
    const id = window.setTimeout(() => flow.fitView({ padding: 0.13, duration: 700 }), 90);
    return () => window.clearTimeout(id);
  }, [flow, nodeCount, goal]);

  const rfNodes: Node<FlowNodeData>[] = useMemo(
    () =>
      Object.values(agents).map((a) => {
        const clean = a.output.replace(/[#*`>_-]/g, " ").replace(/\s+/g, " ").trim();
        return {
          id: a.id,
          type: "agent",
          position: pos[a.id] ?? { x: 0, y: 0 },
          data: {
            agentType: a.agentType,
            title: a.title,
            status: a.status,
            score: a.score,
            preview: clean.length > 110 ? clean.slice(-110) : clean,
            selected: selected === a.id,
          },
          draggable: true,
        };
      }),
    [agents, pos, selected],
  );

  const rfEdges: Edge[] = useMemo(
    () =>
      edges
        .filter((e) => agents[e.source] && agents[e.target])
        .map((e) => {
          const liveTarget = ["thinking", "streaming", "validating", "retrying"].includes(
            agents[e.target]?.status,
          );
          const color = EDGE_COLOR[e.label] ?? "#475569";
          return {
            id: e.id,
            source: e.source,
            target: e.target,
            label: e.label,
            animated: liveTarget,
            style: {
              stroke: color,
              strokeWidth: liveTarget ? 2.4 : 1.4,
              opacity: liveTarget ? 1 : 0.7,
              filter: liveTarget ? `drop-shadow(0 0 5px ${color})` : undefined,
            },
            labelStyle: { fill: "#94a3b8", fontSize: 10 },
            labelBgStyle: { fill: "#0b0b14", fillOpacity: 0.7 },
            markerEnd: { type: MarkerType.ArrowClosed, color },
          };
        }),
    [edges, agents],
  );

  return (
    <ReactFlow
      nodes={rfNodes}
      edges={rfEdges}
      nodeTypes={nodeTypes}
      onInit={setFlow}
      onNodeClick={(_, n) => select(n.id)}
      onPaneClick={() => select(null)}
      fitView
      fitViewOptions={{ padding: 0.08 }}
      minZoom={0.2}
      maxZoom={1.5}
      proOptions={{ hideAttribution: true }}
    >
      <Background variant={BackgroundVariant.Dots} gap={22} size={1} color="#2b2b52" />
      <Controls showInteractive={false} />
    </ReactFlow>
  );
}
