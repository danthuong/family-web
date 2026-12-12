"use client";

import "@xyflow/react/dist/style.css";

import {
  Background,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, memo, useCallback, useEffect, useMemo, useState } from "react";

import { Avatar } from "@/components/people/Avatar";
import { PersonPicker } from "@/components/people/PersonPicker";
import { api } from "@/lib/api/client";
import { lifespan } from "@/lib/person";
import { CARD_H, CARD_W, COUPLE_GAP, layoutTree, mergeTree, type TreeData, type TreeNode } from "@/lib/treeLayout";

type UnitData = {
  people: TreeNode[];
  hidden: number;
  loadedChildren: number;
  collapsed: boolean;
  loading: boolean;
  selectedId: string | null;
  focusId: string | null;
  direction: "down" | "up";
  onSelect: (id: string) => void;
  onExpand: (id: string) => void;
  onToggle: (id: string) => void;
};
type UnitNode = Node<UnitData, "unit">;

const UnitCard = memo(function UnitCard({ id, data }: NodeProps<UnitNode>) {
  const { people, hidden, loadedChildren, collapsed, loading, direction } = data;
  return (
    <div className="flex flex-col items-center">
      <Handle type="target" position={Position.Top} className="!opacity-0" isConnectable={false} />
      <div className="flex items-center">
        {people.map((p, i) => {
          const selected = data.selectedId === p.id;
          const focus = data.focusId === p.id;
          const inClan = i === 0;
          return (
            <Fragment key={p.id}>
              {i > 0 && (
                <span aria-hidden className="relative flex items-center justify-center" style={{ width: COUPLE_GAP }}>
                  <span className="absolute inset-x-0 h-0.5 bg-bronze/70" />
                  <span className="relative text-[13px] leading-none text-son">♥</span>
                </span>
              )}
              <button
                type="button"
                onClick={() => data.onSelect(p.id)}
                style={{ width: CARD_W, height: CARD_H }}
                title={inClan ? undefined : "Vợ/chồng"}
                className={`relative flex items-center gap-2.5 overflow-hidden rounded-xl border pr-2.5 pl-3.5 text-left shadow-[0_1px_3px_rgba(43,33,24,0.10)] transition hover:-translate-y-px hover:shadow-[0_4px_12px_rgba(43,33,24,0.14)] ${
                  p.is_living ? "bg-white" : "bg-[#f6f0e4]"
                } ${
                  selected
                    ? "border-son ring-2 ring-son/60"
                    : focus
                      ? "border-bronze ring-2 ring-bronze/60"
                      : inClan
                        ? "border-line"
                        : "border-dashed border-bronze/70"
                }`}
              >
                <span aria-hidden className={`absolute inset-y-0 left-0 w-1 ${inClan ? "bg-son" : "bg-bronze/50"}`} />
                <Avatar url={p.avatar_url} name={p.full_name} gender={p.gender} size={42} />
                <span className="min-w-0">
                  <span className={`line-clamp-2 text-[15px] leading-tight font-semibold ${p.is_living ? "text-ink" : "text-ink-soft"}`}>
                    {p.full_name}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-ink-soft">
                    {[p.generation ? `Đời ${p.generation}` : null, lifespan(p) || null].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </button>
            </Fragment>
          );
        })}
      </div>
      {direction === "down" && (hidden > 0 || loadedChildren > 0) && (
        <div className="mt-1.5 flex gap-1.5">
          {hidden > 0 && !collapsed && (
            <button
              type="button"
              disabled={loading}
              onClick={() => data.onExpand(id)}
              className="rounded-full bg-son px-3 py-0.5 text-xs font-semibold text-white hover:bg-son-dark disabled:opacity-60"
            >
              {loading ? "Đang tải…" : `+${hidden} con`}
            </button>
          )}
          {loadedChildren > 0 &&
            (collapsed ? (
              <button
                type="button"
                onClick={() => data.onToggle(id)}
                title="Mở nhánh"
                className="rounded-full border border-bronze bg-white px-2.5 py-0.5 text-xs font-semibold text-wood hover:bg-paper-dark"
              >
                +{loadedChildren + hidden}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => data.onToggle(id)}
                title="Thu gọn nhánh"
                aria-label="Thu gọn nhánh"
                className="flex size-5 items-center justify-center rounded-full border border-line bg-white text-sm leading-none text-ink-soft opacity-80 hover:border-bronze hover:text-ink hover:opacity-100"
              >
                −
              </button>
            ))}
        </div>
      )}
      <Handle type="source" position={Position.Bottom} className="!opacity-0" isConnectable={false} />
    </div>
  );
});

const nodeTypes = { unit: UnitCard };
const noop = () => {};

function Tree({
  initial,
  rootId,
  direction,
  focusId,
  isAdmin,
}: {
  initial: TreeData;
  rootId: string;
  direction: "down" | "up";
  focusId: string | null;
  isAdmin: boolean;
}) {
  const router = useRouter();
  const flow = useReactFlow();
  const [data, setData] = useState<TreeData>(initial);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(focusId);
  const [error, setError] = useState<string | null>(null);

  const expand = useCallback(async (id: string) => {
    setLoading(id);
    setError(null);
    const { data: more } = await api.GET("/api/tree", { params: { query: { root: id, direction: "down", depth: 3 } } });
    setLoading(null);
    if (!more) {
      setError("Không tải được nhánh này. Vui lòng thử lại.");
      return;
    }
    setData((d) => mergeTree(d, more));
  }, []);

  const toggle = useCallback((id: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const { nodes, edges, byId } = useMemo(() => {
    const { units, links, byId } = layoutTree(data, rootId, direction, collapsed);
    const nodes: UnitNode[] = units.map((u) => ({
      id: u.id,
      type: "unit",
      position: { x: u.x, y: u.y },
      draggable: false,
      connectable: false,
      data: {
        people: [u.id, ...u.spouses].map((pid) => byId.get(pid)!).filter(Boolean),
        hidden: u.hidden,
        loadedChildren: u.loadedChildren,
        collapsed: collapsed.has(u.id),
        loading: loading === u.id,
        selectedId,
        focusId,
        direction,
        onSelect: setSelectedId,
        onExpand: expand,
        onToggle: toggle,
      },
    }));
    const edges: Edge[] = links.map((l) => ({
      id: `${l.from}>${l.to}`,
      source: l.from,
      target: l.to,
      type: "smoothstep",
      pathOptions: { borderRadius: 14 },
      style: { stroke: "var(--color-wood)", strokeOpacity: 0.7, strokeWidth: 2, strokeDasharray: l.kind === "biological" ? undefined : "6 4" },
    }));
    return { nodes, edges, byId };
  }, [data, rootId, direction, collapsed, loading, selectedId, focusId, expand, toggle]);

  // Đưa người cần tìm vào giữa màn hình sau lần vẽ đầu.
  useEffect(() => {
    if (!focusId) return;
    const n = nodes.find((x) => x.id === focusId || x.data.people.some((p) => p.id === focusId));
    if (n) {
      const t = setTimeout(() => flow.setCenter(n.position.x + CARD_W / 2, n.position.y + CARD_H / 2, { zoom: 1, duration: 400 }), 50);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chỉ chạy một lần khi mở
  }, []);

  const selected = selectedId ? byId.get(selectedId) : null;

  return (
    <div className="giapha-tree relative h-[calc(100dvh-14rem)] min-h-[480px] overflow-hidden rounded-2xl border border-line bg-paper">
      <ReactFlow
        // Luôn dùng tông sáng của trang, không theo chế độ tối của hệ điều hành.
        className="light"
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView={!focusId}
        fitViewOptions={{ maxZoom: 1, minZoom: 0.5, padding: 0.15 }}
        // React Flow tắt sự kiện chuột trên node không chọn/kéo được; có onNodeClick thì nút bên trong thẻ mới bấm được.
        onNodeClick={noop}
        minZoom={0.05}
        maxZoom={2}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        onlyRenderVisibleElements
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={22} size={1.6} color="#d9cbb3" />
        <Controls showInteractive={false} />
        <MiniMap
          pannable
          zoomable
          nodeColor="#c9ad80"
          nodeBorderRadius={6}
          maskColor="rgba(251, 247, 239, 0.65)"
          className="!hidden sm:!block"
        />
      </ReactFlow>

      {error && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 rounded-lg bg-son px-4 py-2 text-sm text-white">{error}</div>
      )}

      {selected && (
        <aside className="absolute right-3 bottom-3 w-72 sm:top-3 sm:bottom-auto rounded-xl border border-line bg-white p-4 shadow-lg">
          <div className="flex items-start gap-3">
            <Avatar url={selected.avatar_url} name={selected.full_name} gender={selected.gender} size={52} />
            <div className="min-w-0 flex-1">
              <p className="font-serif text-lg leading-tight font-semibold text-son">{selected.full_name}</p>
              <p className="text-sm text-ink-soft">
                {[selected.generation ? `Đời ${selected.generation}` : null, lifespan(selected) || null].filter(Boolean).join(" · ")}
              </p>
              {selected.child_count > 0 && <p className="text-sm text-ink-soft">{selected.child_count} con</p>}
            </div>
            <button type="button" aria-label="Đóng" className="text-ink-soft hover:text-son" onClick={() => setSelectedId(null)}>
              ✕
            </button>
          </div>
          <div className="mt-3 flex flex-col gap-1.5 text-sm">
            <Link href={`/people/${selected.id}`} className="font-semibold text-son hover:underline">
              Xem hồ sơ →
            </Link>
            {selected.id !== rootId && (
              <Link href={`/tree?root=${selected.id}`} className="hover:underline">
                Xem cây từ người này
              </Link>
            )}
            <Link href={`/tree?root=${selected.id}&direction=up`} className="hover:underline">
              Xem tổ tiên
            </Link>
            <Link href={`/people/new?type=child_of&person=${selected.id}`} className="hover:underline">
              {isAdmin ? "Thêm con" : "Đề xuất thêm con"}
            </Link>
          </div>
        </aside>
      )}

      <div className="absolute top-3 left-3 w-[min(22rem,calc(100%-1.5rem))] [&_label]:sr-only">
        <PersonPicker label="Tìm trong cây" value={null} onChange={(p) => p && router.push(`/tree?root=${p.id}&focus=1`)} placeholder="Tìm người và nhảy tới…" />
      </div>
    </div>
  );
}

export function FamilyTree(props: {
  initial: TreeData;
  rootId: string;
  direction: "down" | "up";
  focusId: string | null;
  isAdmin: boolean;
}) {
  return (
    <ReactFlowProvider>
      <Tree key={`${props.rootId}:${props.direction}:${props.focusId}`} {...props} />
    </ReactFlowProvider>
  );
}
