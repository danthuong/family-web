"use client";

import "@xyflow/react/dist/style.css";

import {
  BaseEdge,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  useViewport,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
  type ReactFlowProps,
} from "@xyflow/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Avatar } from "@/components/people/Avatar";
import { PersonPicker } from "@/components/people/PersonPicker";
import { ProvinceLegend, TreeBackdrop } from "@/components/tree/TreeBackdrop";
import {
  IconArrowRight,
  IconBranch,
  IconChevronDown,
  IconChevronUp,
  IconClose,
  IconFit,
  IconIncense,
  IconLink,
  IconLocate,
  IconMinus,
  IconPlus,
  IconRings,
  IconUp,
} from "@/components/site/Icons";
import { api } from "@/lib/api/client";
import { lifespan } from "@/lib/person";
import { CARD_H, CARD_W, COUPLE_GAP, LEVEL_H, layoutTree, mergeTree, type TreeData, type TreeNode } from "@/lib/treeLayout";
import { MOBILE_W, PANEL_W, clampViewport, minZoomFor, sameViewport, type Bounds, type Viewport } from "@/lib/treeFrame";

type UnitData = {
  people: TreeNode[];
  hidden: number;
  loadedChildren: number;
  collapsed: boolean;
  loading: boolean;
  selectedId: string | null;
  focusId: string | null;
  isRoot: boolean;
  inLineage: boolean;
  fresh: boolean;
  delay: number;
  direction: "down" | "up";
  onSelect: (id: string) => void;
  onExpand: (id: string) => void;
  onToggle: (id: string) => void;
};
type UnitNode = Node<UnitData, "unit">;

/** Thẻ của một người trong tấm thẻ vợ chồng. */
function PersonCell({ p, inClan, data }: { p: TreeNode; inClan: boolean; data: UnitData }) {
  const selected = data.selectedId === p.id;
  const life = lifespan(p).replace(" – ", "–"); // gọn để đủ chỗ cho "Vợ · 1824–1882"
  const role = inClan ? null : p.gender === "female" ? "Vợ" : p.gender === "male" ? "Chồng" : "Vợ/chồng";
  return (
    <button
      type="button"
      onClick={() => data.onSelect(p.id)}
      aria-pressed={selected}
      data-deceased={!p.is_living && !p.is_placeholder}
      data-placeholder={p.is_placeholder || undefined}
      style={{ width: CARD_W, height: CARD_H }}
      className="tree-person relative flex items-center gap-2.5 rounded-[13px] px-3 text-left transition-colors hover:bg-paper-dark/60"
    >
      <span className="relative shrink-0">
        {p.is_placeholder ? (
          <span aria-hidden className="flex size-[46px] items-center justify-center rounded-full border border-dashed border-ink-soft/50 text-lg font-semibold text-ink-soft">
            ?
          </span>
        ) : (
          <span className="tree-avatar block">
            <Avatar url={p.avatar_url} name={p.full_name} gender={p.gender} size={46} />
          </span>
        )}
        {inClan && p.generation ? (
          <span className="seal absolute -right-1.5 -bottom-1 size-[19px] text-[10.5px]" title={`Đời ${p.generation}`}>
            {p.generation}
          </span>
        ) : null}
      </span>
      <span className="min-w-0">
        <span className={`line-clamp-2 text-[15px] leading-[1.2] font-semibold ${p.is_placeholder ? "text-ink-soft" : "text-ink"}`}>{p.full_name}</span>
        <span className="mt-1 flex items-center gap-1 text-[12.5px] leading-none text-ink-soft tabular-nums">
          {!p.is_living && !p.is_placeholder && <IconIncense size={13} className="shrink-0 text-bronze" aria-label="Đã mất" />}
          <span className="truncate">
            {p.is_placeholder ? "Đời giữa — chờ bổ sung" : [role, life || null].filter(Boolean).join(" · ") || "Chưa rõ năm sinh"}
          </span>
        </span>
      </span>
    </button>
  );
}

const UnitCard = memo(function UnitCard({ id, data }: NodeProps<UnitNode>) {
  const { people, hidden, loadedChildren, collapsed, loading, direction, isRoot, inLineage } = data;
  const focus = people.some((p) => p.id === data.focusId) && !people.some((p) => p.id === data.selectedId);
  const rootLabel = people[0]?.generation === 1 ? "Thủy tổ" : direction === "up" ? "Gốc" : "Gốc nhánh";
  return (
    <div
      className={`relative flex flex-col items-center ${data.fresh ? "tree-unit-enter" : ""}`}
      style={data.fresh ? { animationDelay: `${data.delay}ms` } : undefined}
    >
      <Handle type="target" position={Position.Top} className="!opacity-0" isConnectable={false} />
      {isRoot && (
        <span className="pointer-events-none absolute -top-7 flex items-center gap-2 text-xs font-semibold text-wood">
          <span className="h-px w-6 bg-bronze/60" />
          {rootLabel}
          <span className="h-px w-6 bg-bronze/60" />
        </span>
      )}
      <div
        className={`tree-card flex flex-col rounded-[14px] ${focus ? "outline-2 outline-offset-4 outline-bronze" : ""}`}
        data-root={isRoot}
        data-lineage={inLineage}
        data-placeholder={people.every((p) => p.is_placeholder) || undefined}
      >
        {people.map((p, i) => (
          <Fragment key={p.id}>
            {i > 0 && (
              <span aria-hidden className="relative flex items-center justify-center" style={{ height: COUPLE_GAP }}>
                <span className="absolute inset-x-4 top-1/2 h-px -translate-y-1/2 bg-line" />
                <span className="relative flex size-6 items-center justify-center rounded-full border border-line bg-surface text-bronze">
                  <IconRings size={14} />
                </span>
              </span>
            )}
            <PersonCell p={p} inClan={i === 0} data={data} />
          </Fragment>
        ))}
      </div>
      {direction === "down" && (hidden > 0 || loadedChildren > 0) && (
        <div className="mt-2 flex gap-1.5">
          {hidden > 0 && !collapsed && (
            <button
              type="button"
              disabled={loading}
              onClick={() => data.onExpand(id)}
              className="press flex h-7 items-center gap-1 rounded-full border border-line bg-surface px-3 text-xs font-semibold text-ink-soft shadow-[0_1px_2px_rgb(0_0_0/0.05)] hover:border-bronze hover:text-ink disabled:opacity-60"
            >
              {loading ? (
                <span className="size-3 animate-spin rounded-full border-2 border-bronze border-t-transparent" />
              ) : (
                <IconChevronDown size={14} />
              )}
              {loading ? "Đang tải" : `${hidden} con`}
            </button>
          )}
          {loadedChildren > 0 &&
            (collapsed ? (
              <button
                type="button"
                onClick={() => data.onToggle(id)}
                title="Mở nhánh"
                className="press flex h-7 items-center gap-1 rounded-full border border-line bg-surface px-3 text-xs font-semibold text-ink-soft hover:border-bronze hover:text-ink"
              >
                <IconChevronDown size={14} />
                {loadedChildren + hidden} con
              </button>
            ) : (
              <button
                type="button"
                onClick={() => data.onToggle(id)}
                title="Thu gọn nhánh"
                aria-label="Thu gọn nhánh"
                className="press flex size-7 items-center justify-center rounded-full border border-transparent text-ink-soft/70 hover:border-line hover:bg-surface hover:text-ink"
              >
                <IconChevronUp size={14} />
              </button>
            ))}
        </div>
      )}
      <Handle type="source" position={Position.Bottom} className="!opacity-0" isConnectable={false} />
      {/* Con trong cột dọc: đường nối rẽ vào cạnh trái, ngang tầm người trong họ. */}
      <Handle id="side" type="target" position={Position.Left} className="!opacity-0" isConnectable={false} style={{ top: CARD_H / 2 + 1 }} />
    </div>
  );
});

/** Đường gấp khúc qua các điểm, bo tròn ở mỗi góc. */
function roundedPath(pts: [number, number][], radius = 12) {
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [px, py] = pts[i - 1], [x, y] = pts[i], [nx, ny] = pts[i + 1];
    const r = Math.min(radius, Math.hypot(x - px, y - py) / 2, Math.hypot(nx - x, ny - y) / 2);
    const ax = x - Math.sign(x - px) * r, ay = y - Math.sign(y - py) * r;
    const bx = x + Math.sign(nx - x) * r, by = y + Math.sign(ny - y) * r;
    d += ` L${ax},${ay} Q${x},${y} ${bx},${by}`;
  }
  const [lx, ly] = pts[pts.length - 1];
  return `${d} L${lx},${ly}`;
}

type StackEdgeType = Edge<{ trunkX: number; bendY: number }, "stack">;
/** Nối cha mẹ với con trong cột dọc: xuống, sang đường nhánh bên trái cột, chạy dọc rồi rẽ vào thẻ con. */
function StackEdge({ sourceX, sourceY, targetX, targetY, data, style }: EdgeProps<StackEdgeType>) {
  const { trunkX, bendY } = data!;
  const path = roundedPath([
    [sourceX, sourceY],
    [sourceX, bendY],
    [trunkX, bendY],
    [trunkX, targetY],
    [targetX, targetY],
  ]);
  return <BaseEdge path={path} style={style} />;
}

const nodeTypes = { unit: UnitCard };
const edgeTypes = { stack: StackEdge };
const noop = () => {};
const MAX_ZOOM = 2;

type Row = { y: number; height: number; generation: number | null };

/** Các dải đời nằm sau cây, đi theo khi kéo / phóng to. */
function GenerationBands({ rows, minX, maxX }: { rows: Row[]; minX: number; maxX: number }) {
  const { x, y, zoom } = useViewport();
  const pad = 4000;
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div style={{ transform: `translate(${x}px, ${y}px) scale(${zoom})`, transformOrigin: "0 0" }} className="absolute top-0 left-0">
        {rows.map((r, i) => (
          <div
            key={r.y}
            className={`absolute border-t border-line/70 ${i % 2 ? "bg-paper-dark/40" : ""}`}
            style={{ left: minX - pad, width: maxX - minX + pad * 2, top: r.y - (LEVEL_H - CARD_H) / 2 + 8, height: r.height }}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * Quầng nền mờ quanh từng thẻ: nét vẽ của cảnh nền nhạt đi ở đó để thẻ và chữ không bị rối.
 * Nằm giữa cảnh nền và cây nên không che đường nối.
 */
function CardHalos({ nodes, frame }: { nodes: UnitNode[]; frame: { w: number; h: number } }) {
  const { x, y, zoom } = useViewport();
  const margin = 80;
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div style={{ transform: `translate(${x}px, ${y}px) scale(${zoom})`, transformOrigin: "0 0" }} className="absolute top-0 left-0">
        {nodes.map((n) => {
          const rows = n.data.people.length;
          const height = rows * CARD_H + (rows - 1) * COUPLE_GAP;
          const left = n.position.x * zoom + x;
          const top = n.position.y * zoom + y;
          const visible =
            left < frame.w + margin && left + CARD_W * zoom > -margin && top < frame.h + margin && top + height * zoom > -margin;
          return visible ? (
            <div
              key={n.id}
              className="tree-halo absolute top-0 left-0"
              style={{ width: CARD_W, height, transform: `translate(${n.position.x}px, ${n.position.y}px)` }}
            />
          ) : null;
        })}
      </div>
    </div>
  );
}

/** Khung cây của React Flow. Mọi cách di chuyển (kéo, cuộn, chụm, bản đồ nhỏ) đều đi qua `limit`. */
function Canvas({
  limit,
  children,
  ...props
}: Omit<ReactFlowProps<UnitNode>, "viewport" | "onViewportChange"> & { limit: (v: Viewport) => Viewport }) {
  const [viewport, setViewport] = useState<Viewport>({ x: 0, y: 0, zoom: 1 });
  const onViewportChange = useCallback((v: Viewport) => setViewport(limit(v)), [limit]);
  return (
    <ReactFlow {...props} viewport={viewport} onViewportChange={onViewportChange}>
      {children}
    </ReactFlow>
  );
}

/** Cột "Đời" bám mép trái, luôn thấy dù kéo cây sang ngang. */
function GenerationRail({ rows }: { rows: Row[] }) {
  const { y, zoom } = useViewport();
  // Thu nhỏ nhiều thì các đời sát nhau: bỏ bớt nhãn để chữ không chồng lên nhau.
  const shown: Row[] = [];
  for (const r of rows) {
    const top = (r.y + CARD_H / 2) * zoom + y;
    const prev = shown.at(-1);
    if (!r.generation || top <= 28 || (prev && top - ((prev.y + CARD_H / 2) * zoom + y) < 48)) continue;
    shown.push(r);
  }
  return (
    <div aria-hidden className="pointer-events-none absolute inset-y-0 left-0 w-14 overflow-hidden border-r border-line/70 bg-surface sm:w-[72px]">
      {shown.map((r) => (
          <div
            key={r.y}
            className="absolute inset-x-0 flex flex-col items-center"
            style={{ top: (r.y + CARD_H / 2) * zoom + y, transform: "translateY(-50%)" }}
          >
            <span className="text-[11px] leading-none text-ink-soft">Đời</span>
            <span className="mt-1 text-2xl leading-none font-semibold text-ink tabular-nums">{r.generation}</span>
          </div>
      ))}
    </div>
  );
}

function ControlButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className="press flex size-10 items-center justify-center text-ink-soft hover:bg-paper-dark hover:text-ink"
    >
      {children}
    </button>
  );
}

function Tree({
  initial,
  rootId,
  direction,
  focusId,
  meId,
  isAdmin,
}: {
  initial: TreeData;
  rootId: string;
  direction: "down" | "up";
  focusId: string | null;
  meId: string | null;
  isAdmin: boolean;
}) {
  const router = useRouter();
  const flow = useReactFlow();
  const [data, setData] = useState<TreeData>(initial);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(focusId);
  const [error, setError] = useState<string | null>(null);
  // Thẻ đã từng hiện thì không chạy hiệu ứng xuất hiện lại (kể cả khi kéo ra/vào màn hình).
  const [seen] = useState(() => new Set<string>());
  const wrapRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [frame, setFrame] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setFrame({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Thẻ gọi hàm chọn qua ref để danh sách thẻ không phải tính lại mỗi khi bố cục đổi.
  const selectRef = useRef<(id: string) => void>(() => {});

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

  const layout = useMemo(() => layoutTree(data, rootId, direction, collapsed), [data, rootId, direction, collapsed]);

  // Đường huyết thống từ gốc tới người đang chọn (đi trên các đường nối của cây).
  const lineage = useMemo(() => {
    const units = new Set<string>();
    const edges = new Set<string>();
    const target = selectedId && layout.units.find((u) => u.id === selectedId || u.spouses.includes(selectedId));
    if (!target) return { units, edges, path: [] as string[] };
    const adj = new Map<string, string[]>();
    for (const l of layout.links) {
      (adj.get(l.from) ?? adj.set(l.from, []).get(l.from)!).push(l.to);
      (adj.get(l.to) ?? adj.set(l.to, []).get(l.to)!).push(l.from);
    }
    const prev = new Map<string, string>([[rootId, rootId]]);
    const queue = [rootId];
    while (queue.length) {
      const cur = queue.shift()!;
      if (cur === target.id) break;
      for (const n of adj.get(cur) ?? []) {
        if (!prev.has(n)) {
          prev.set(n, cur);
          queue.push(n);
        }
      }
    }
    if (!prev.has(target.id)) return { units, edges, path: [] as string[] };
    const path: string[] = [];
    let cur = target.id;
    while (true) {
      units.add(cur);
      path.unshift(cur);
      const p = prev.get(cur)!;
      if (p === cur) break;
      edges.add(`${p}>${cur}`);
      edges.add(`${cur}>${p}`);
      cur = p;
    }
    return { units, edges, path };
  }, [layout, selectedId, rootId]);

  const { nodes, edges, byId, rows, bounds } = useMemo(() => {
    const { units, links, byId } = layout;
    const nodes: UnitNode[] = units.map((u) => {
      const fresh = !seen.has(u.id);
      return {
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
          isRoot: u.id === rootId,
          inLineage: lineage.units.has(u.id),
          fresh,
          delay: Math.min(u.depth, 6) * 70,
          direction,
          onSelect: (id: string) => selectRef.current(id),
          onExpand: expand,
          onToggle: toggle,
        },
      };
    });
    const edges: Edge[] = links.map((l) => {
      const hot = lineage.edges.has(`${l.from}>${l.to}`);
      return {
        id: `${l.from}>${l.to}`,
        source: l.from,
        target: l.to,
        ...(l.stack ? { type: "stack", targetHandle: "side", data: l.stack } : { type: "smoothstep", pathOptions: { borderRadius: 12 } }),
        zIndex: hot ? 1 : 0,
        style: {
          stroke: hot ? "var(--accent)" : "var(--wood)",
          strokeOpacity: hot ? 1 : l.kind === "biological" ? 0.9 : 0.6,
          strokeWidth: hot ? 2.75 : l.kind === "biological" ? 2 : 1.5,
          strokeDasharray: l.kind === "biological" ? undefined : "5 5",
        },
      };
    });
    // Mỗi đời một dải, nhãn "Đời" ghi một lần ở đầu dải.
    const genAt = new Map<number, number | null>();
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let crownX = 0;
    for (const u of units) {
      minX = Math.min(minX, u.x);
      maxX = Math.max(maxX, u.x + u.width);
      if (u.y - 28 < minY) crownX = u.x + CARD_W / 2;
      minY = Math.min(minY, u.y - 28); // chừa nhãn "Thủy tổ" phía trên
      maxY = Math.max(maxY, u.y + u.height + 36); // và nút "N con" phía dưới
      if (!genAt.get(u.depth)) genAt.set(u.depth, byId.get(u.id)?.generation ?? null);
    }
    const rows: Row[] = layout.rows
      .filter((r) => genAt.has(r.depth))
      .map((r) => ({ y: r.y, height: r.height, generation: genAt.get(r.depth) ?? null }))
      .sort((a, b) => a.y - b.y);
    const bounds: Bounds = { minX, maxX, minY, maxY, crownX };
    return { nodes, edges, byId, rows, bounds };
  }, [layout, collapsed, loading, selectedId, focusId, rootId, lineage, direction, expand, toggle, seen]);

  useEffect(() => {
    for (const n of nodes) seen.add(n.id);
  }, [nodes, seen]);

  const { minX, maxX, minY, maxY, crownX } = bounds;
  const minZoom = useMemo(
    () => minZoomFor(frame, { minX, maxX, minY, maxY, crownX }),
    [frame, minX, maxX, minY, maxY, crownX],
  );
  const panelOpen = selectedId !== null;
  const clampTo = useCallback(
    (v: Viewport, panel: boolean) => clampViewport(v, frame, { minX, maxX, minY, maxY, crownX }, minZoom, panel),
    [frame, minX, maxX, minY, maxY, crownX, minZoom],
  );
  // Đang trượt bằng nút bấm thì để yên cho tới đích (đích đã nằm trong giới hạn), nếu chặn giữa chừng sẽ khựng.
  const gliding = useRef(0);
  const opened = useRef(false);
  const limit = useCallback((v: Viewport) => (gliding.current ? v : clampTo(v, panelOpen)), [clampTo, panelOpen]);
  const glide = useCallback(
    async (v: Viewport, panel: boolean, duration: number) => {
      gliding.current += 1;
      await flow.setViewport(clampTo(v, panel), { duration });
      gliding.current -= 1;
    },
    [flow, clampTo],
  );

  // Mở/thu nhánh, đổi cỡ khung, đóng bảng thông tin: nếu cây đang nằm ngoài giới hạn mới thì đưa về.
  useEffect(() => {
    if (!opened.current) return;
    const now = flow.getViewport();
    if (!sameViewport(now, clampTo(now, panelOpen))) void glide(now, panelOpen, 400);
  }, [flow, clampTo, glide, panelOpen]);

  // "Vừa màn hình": cả cây, gốc nằm ngay dưới dấu Hải Phòng.
  const fitTree = () => void glide({ x: 0, y: 0, zoom: minZoom }, panelOpen, 500);

  /** Phóng to/thu nhỏ quanh một điểm trong khung (mặc định: giữa khung). */
  const zoomBy = (factor: number, at = { x: frame.w / 2, y: frame.h / 2 }) => {
    const v = flow.getViewport();
    const zoom = Math.min(MAX_ZOOM, Math.max(minZoom, v.zoom * factor));
    const k = zoom / v.zoom;
    void glide({ x: at.x - (at.x - v.x) * k, y: at.y - (at.y - v.y) * k, zoom }, panelOpen, 250);
  };

  /** Đưa một người vào giữa khung; nơi gọi luôn mở kèm bảng thông tin của người đó. */
  const centerOn = useCallback(
    (personId: string, zoom = 1) => {
      const n = nodes.find((x) => x.id === personId || x.data.people.some((p) => p.id === personId));
      if (!n) return false;
      // Bảng thông tin che bên phải (điện thoại: che nửa dưới) → đặt thẻ vào giữa phần còn lại.
      const mobile = frame.w < MOBILE_W;
      const cx = (mobile ? frame.w : frame.w - PANEL_W) / 2;
      const cy = mobile ? frame.h * 0.24 : frame.h / 2;
      // Vợ/chồng nằm dưới người trong họ trong cùng thẻ → canh đúng người được tìm.
      const row = Math.max(0, n.data.people.findIndex((p) => p.id === personId));
      const px = n.position.x + CARD_W / 2;
      const py = n.position.y + row * (CARD_H + COUPLE_GAP) + CARD_H / 2;
      void glide({ x: cx - px * zoom, y: cy - py * zoom, zoom }, true, 600);
      return true;
    },
    [nodes, frame, glide],
  );

  // Lần mở đầu: tới người cần tìm, hoặc đặt gốc ở giữa phía trên với cỡ chữ đọc được
  // (thu nhỏ cả cây cho vừa màn hình thì tên quá bé với người lớn tuổi).
  useEffect(() => {
    if (opened.current || !frame.w) return;
    opened.current = true;
    setReady(true);
    if (focusId && centerOn(focusId)) return;
    const root = nodes.find((n) => n.id === rootId);
    if (!root) return;
    const mobile = frame.w < MOBILE_W;
    const zoom = mobile ? 0.7 : 0.9;
    // Màn hình hẹp: ô tìm kiếm chiếm hết bề ngang phía trên → đặt gốc xuống dưới ô đó.
    const top = direction === "down" ? (mobile ? 104 : 56) : frame.h - CARD_H * zoom - 72;
    void glide({ x: frame.w / 2 - (root.position.x + CARD_W / 2) * zoom, y: top - root.position.y * zoom, zoom }, false, 0);
  }, [frame, focusId, centerOn, nodes, rootId, direction, glide]);

  // Bấm chọn một người: nếu thẻ nằm dưới bảng thông tin (bên phải) thì trượt cây sang trái cho thấy.
  const select = useCallback(
    (personId: string) => {
      setSelectedId(personId);
      const n = nodes.find((x) => x.data.people.some((p) => p.id === personId));
      if (!n || frame.w < MOBILE_W) return;
      const v = flow.getViewport();
      const over = (n.position.x + CARD_W) * v.zoom + v.x - (frame.w - PANEL_W);
      if (over > 0) void glide({ ...v, x: v.x - over - 24 }, true, 500);
    },
    [nodes, flow, frame, glide],
  );

  useEffect(() => {
    selectRef.current = select;
  }, [select]);

  const overview = clampTo({ x: 0, y: 0, zoom: minZoom }, false);
  const selected = selectedId ? byId.get(selectedId) : null;
  const meInTree = Boolean(meId && nodes.some((n) => n.data.people.some((p) => p.id === meId)));
  const lineagePeople = lineage.path.map((id) => byId.get(id)).filter((p): p is TreeNode => Boolean(p));

  return (
    <div ref={wrapRef} className="giapha-tree relative h-[calc(100dvh-13rem)] min-h-[520px] overflow-hidden rounded-[20px] border border-line">
      <GenerationBands rows={rows} minX={minX} maxX={maxX} />
      <TreeBackdrop minZoom={minZoom} crownX={overview.x + crownX * overview.zoom} />
      <CardHalos nodes={nodes} frame={frame} />
      <Canvas
        limit={limit}
        className={`transition-opacity duration-300 ${ready ? "opacity-100" : "opacity-0"}`}
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        // React Flow tắt sự kiện chuột trên node không chọn/kéo được; có onNodeClick thì nút bên trong thẻ mới bấm được.
        onNodeClick={noop}
        onPaneClick={() => setSelectedId(null)}
        minZoom={minZoom}
        maxZoom={MAX_ZOOM}
        zoomOnDoubleClick={false}
        onDoubleClick={(e) => {
          if (!(e.target as Element).classList.contains("react-flow__pane")) return;
          const box = e.currentTarget.getBoundingClientRect();
          zoomBy(e.shiftKey ? 0.5 : 2, { x: e.clientX - box.left, y: e.clientY - box.top });
        }}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable={false}
        onlyRenderVisibleElements
        proOptions={{ hideAttribution: true }}
      >
        {!selected && (
          <MiniMap
            pannable
            zoomable
            nodeColor={(n) => ((n.data as UnitData).inLineage ? "var(--accent)" : "var(--bronze)")}
            nodeBorderRadius={8}
            nodeStrokeWidth={0}
            bgColor="var(--surface)"
            maskColor="color-mix(in srgb, var(--ink) 14%, transparent)"
            style={{ width: 168, height: 104 }}
            className="!hidden md:!block"
          />
        )}
      </Canvas>

      <GenerationRail rows={rows} />
      {/* Hàng dài gần 500px: khung hẹp hơn thì đè lên ô tìm và thẻ gốc nên bỏ. */}
      {!selected && frame.w >= 1080 && <ProvinceLegend minZoom={minZoom} />}

      {/* Điều khiển */}
      <div className="absolute bottom-3 left-16 flex flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-soft sm:left-[84px]">
        <ControlButton label="Phóng to" onClick={() => zoomBy(1.25)}>
          <IconPlus size={18} />
        </ControlButton>
        <span className="h-px bg-line" />
        <ControlButton label="Thu nhỏ" onClick={() => zoomBy(0.8)}>
          <IconMinus size={18} />
        </ControlButton>
        <span className="h-px bg-line" />
        <ControlButton
          label="Vừa màn hình"
          onClick={fitTree}
        >
          <IconFit size={18} />
        </ControlButton>
        {meInTree && meId && (
          <>
            <span className="h-px bg-line" />
            <ControlButton
              label="Tới chỗ tôi"
              onClick={() => {
                setSelectedId(meId);
                centerOn(meId);
              }}
            >
              <IconLocate size={18} />
            </ControlButton>
          </>
        )}
      </div>

      {error && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 animate-[pop-in_300ms_var(--ease-out)] rounded-full bg-son px-4 py-2 text-sm text-on-son">
          {error}
        </div>
      )}

      {selected && (
        <aside
          key={selected.id}
          className="absolute inset-x-3 bottom-3 max-h-[62%] animate-[slide-in-up_380ms_var(--ease-out)] overflow-y-auto rounded-2xl border border-line bg-surface p-5 shadow-soft sm:inset-x-auto sm:top-3 sm:right-3 sm:bottom-3 sm:max-h-none sm:w-[320px] sm:animate-[slide-in-right_380ms_var(--ease-out)]"
        >
          <div className="flex items-start gap-3.5">
            <span className="relative shrink-0">
              <Avatar url={selected.avatar_url} name={selected.full_name} gender={selected.gender} size={60} />
              {selected.in_clan && selected.generation ? (
                <span className="seal absolute -right-1 -bottom-1 size-6 text-xs">{selected.generation}</span>
              ) : null}
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              <p className="text-xl leading-tight font-bold tracking-tight text-ink">{selected.full_name}</p>
              <p className="mt-1 flex items-center gap-1.5 text-sm text-ink-soft tabular-nums">
                {!selected.is_living && <IconIncense size={14} className="text-bronze" />}
                {[selected.generation ? `Đời ${selected.generation}` : null, lifespan(selected) || null].filter(Boolean).join(" · ")}
              </p>
              {selected.child_count > 0 && <p className="text-sm text-ink-soft">{selected.child_count} người con</p>}
            </div>
            <button
              type="button"
              aria-label="Đóng"
              className="press -mt-1 -mr-1 flex size-8 items-center justify-center rounded-full text-ink-soft hover:bg-paper-dark hover:text-ink"
              onClick={() => setSelectedId(null)}
            >
              <IconClose size={18} />
            </button>
          </div>

          {selected.is_placeholder && (
            <p className="mt-4 text-sm text-ink-soft">
              Người chưa rõ tên, tạo ra để giữ đúng số đời. Ai biết đây là ai thì bổ sung giúp.
            </p>
          )}
          <Link
            href={selected.is_placeholder ? `/people/${selected.id}/edit` : `/people/${selected.id}`}
            className="press mt-5 flex h-11 items-center justify-center gap-2 rounded-full bg-son font-semibold text-on-son hover:bg-son-dark"
          >
            {selected.is_placeholder ? "Bổ sung thông tin" : "Xem hồ sơ"} <IconArrowRight size={16} />
          </Link>

          {lineagePeople.length > 1 && (
            <div className="mt-6">
              <p className="text-sm font-semibold text-ink">Đường từ {lineagePeople[0].generation === 1 ? "Thủy tổ" : "gốc"}</p>
              <ol className="mt-3 flex flex-col">
                {lineagePeople.map((p, i) => (
                  <li key={p.id} className="relative flex items-center gap-3 pb-3 last:pb-0">
                    {i < lineagePeople.length - 1 && <span className="absolute top-5 bottom-0 left-[9px] w-0.5 bg-son/35" />}
                    <span className={`relative z-[1] flex size-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold tabular-nums ${i === lineagePeople.length - 1 ? "bg-son text-on-son" : "border border-son/40 bg-surface text-son"}`}>
                      {p.generation ?? ""}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(p.id);
                        centerOn(p.id, 0.9);
                      }}
                      className="truncate text-left text-sm text-ink-soft transition-colors hover:text-ink"
                    >
                      {p.full_name}
                    </button>
                  </li>
                ))}
              </ol>
            </div>
          )}

          <nav className="mt-6 flex flex-col border-t border-line pt-3 text-[15px]">
            {selected.id !== rootId && (
              <PanelLink href={`/tree?root=${selected.id}`} icon={<IconBranch size={18} />}>
                Xem cây từ người này
              </PanelLink>
            )}
            <PanelLink href={`/tree?root=${selected.id}&direction=up`} icon={<IconUp size={18} />}>
              Xem tổ tiên
            </PanelLink>
            {meId && meId !== selected.id && (
              <PanelLink href={`/relationship?a=${meId}&b=${selected.id}`} icon={<IconLink size={18} />}>
                Quan hệ với tôi
              </PanelLink>
            )}
            <PanelLink href={`/people/new?type=child_of&person=${selected.id}`} icon={<IconPlus size={18} />}>
              {isAdmin ? "Thêm con" : "Đề xuất thêm con"}
            </PanelLink>
          </nav>
        </aside>
      )}

      <div className="absolute top-3 left-[68px] w-[min(20rem,calc(100%-5rem))] sm:left-[84px] [&_label]:sr-only">
        <PersonPicker label="Tìm trong cây" value={null} onChange={(p) => p && router.push(`/tree?root=${p.id}&focus=1`)} placeholder="Tìm người trong cây" />
      </div>
    </div>
  );
}

function PanelLink({ href, icon, children }: { href: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <Link href={href} className="group flex h-11 items-center gap-3 rounded-lg px-2 -mx-2 text-ink transition-colors hover:bg-paper-dark">
      <span className="text-ink-soft transition-colors group-hover:text-son">{icon}</span>
      {children}
    </Link>
  );
}

export function FamilyTree(props: {
  initial: TreeData;
  rootId: string;
  direction: "down" | "up";
  focusId: string | null;
  meId?: string | null;
  isAdmin: boolean;
}) {
  return (
    <ReactFlowProvider>
      <Tree key={`${props.rootId}:${props.direction}:${props.focusId}`} {...props} meId={props.meId ?? null} />
    </ReactFlowProvider>
  );
}
