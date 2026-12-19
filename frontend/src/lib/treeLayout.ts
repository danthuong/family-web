import type { components } from "@/lib/api/schema";

export type TreeNode = components["schemas"]["TreeNode"];
export type TreeEdge = components["schemas"]["TreeEdge"];
export type TreeUnion = components["schemas"]["TreeUnion"];
export type TreeData = { persons: TreeNode[]; parent_child: TreeEdge[]; unions: TreeUnion[] };

export const CARD_W = 200;
export const CARD_H = 84;
export const COUPLE_GAP = 28;
const SIBLING_GAP = 40;
export const LEVEL_H = 170;
export const STACK_X = 28; // cột dọc: đường nhánh chạy cách mép trái cột 28px rồi rẽ vào thẻ
const TRUNK_PAD = 2 * STACK_X; // chỗ cho đường nhánh bên trái cột
const STACK_GAP = 16; // khoảng giữa hai thẻ trong cột
const CONTROLS_H = 36; // chỗ cho nút "N con" / thu gọn dưới thẻ
const ROW_GAP = LEVEL_H - CARD_H; // khoảng giữa hai đời (nút + đường nối)

export type Unit = {
  id: string; // người chính (người trong dòng)
  spouses: string[]; // vợ/chồng xếp dọc bên dưới
  x: number; // toạ độ góc trái của thẻ
  y: number;
  width: number;
  height: number;
  hidden: number; // số con chưa tải (chỉ ở chế độ "down")
  loadedChildren: number;
  depth: number; // số đời tính từ gốc đang xem
};
// from = đơn vị phía trên (cha mẹ). stack: con nằm trong cột dọc — đường nối xuống tới bendY, sang trunkX,
// chạy dọc rồi rẽ vào cạnh trái thẻ con.
export type Link = { from: string; to: string; kind: string; stack?: { trunkX: number; bendY: number } };
export type Row = { depth: number; y: number; height: number };
type Slot = { kind: "single"; id: string } | { kind: "column"; ids: string[] };

/** Gộp thêm một cửa sổ dữ liệu vào dữ liệu hiện có (không trùng). */
export function mergeTree(a: TreeData, b: TreeData): TreeData {
  const persons = new Map(a.persons.map((p) => [p.id, p]));
  for (const p of b.persons) persons.set(p.id, p);
  const edgeKey = (e: TreeEdge) => `${e.parent_id}>${e.child_id}`;
  const edges = new Map(a.parent_child.map((e) => [edgeKey(e), e]));
  for (const e of b.parent_child) edges.set(edgeKey(e), e);
  const unions = new Map(a.unions.map((u) => [u.id, u]));
  for (const u of b.unions) unions.set(u.id, u);
  return { persons: [...persons.values()], parent_child: [...edges.values()], unions: [...unions.values()] };
}

/**
 * Bố cục cây gọn: mỗi đơn vị (người + vợ/chồng) nằm giữa phía trên các con.
 * - down: hậu duệ từ `rootId` xuống dưới.
 * - up: tổ tiên của `rootId`, vẽ ngược lên trên.
 * Đơn giản, O(n), đủ nhanh cho vài nghìn thẻ đang hiển thị.
 */
export function layoutTree(data: TreeData, rootId: string, direction: "down" | "up", collapsed: Set<string>) {
  const byId = new Map(data.persons.map((p) => [p.id, p]));
  // Anh/chị bên trái, em bên phải — cùng quy tắc với cách tính xưng hô ở backend
  // (kinship.senior): "con thứ mấy" trước, rồi năm sinh. Chưa rõ thì giữ thứ tự cũ.
  const senior = (a: string, b: string) => {
    const x = byId.get(a), y = byId.get(b);
    if (x?.birth_order && y?.birth_order && x.birth_order !== y.birth_order) return x.birth_order - y.birth_order;
    if (x?.birth_y && y?.birth_y && x.birth_y !== y.birth_y) return x.birth_y - y.birth_y;
    return (x?.birth_order ?? 99) - (y?.birth_order ?? 99) || (x?.birth_y ?? 9999) - (y?.birth_y ?? 9999);
  };
  const childrenOf = new Map<string, string[]>();
  const parentsOf = new Map<string, string[]>();
  for (const e of data.parent_child) {
    if (!byId.has(e.parent_id) || !byId.has(e.child_id)) continue;
    (childrenOf.get(e.parent_id) ?? childrenOf.set(e.parent_id, []).get(e.parent_id)!).push(e.child_id);
    (parentsOf.get(e.child_id) ?? parentsOf.set(e.child_id, []).get(e.child_id)!).push(e.parent_id);
  }
  for (const list of childrenOf.values()) list.sort(senior);
  const edgeKind = new Map(data.parent_child.map((e) => [`${e.parent_id}>${e.child_id}`, e.kind]));

  const partners = new Map<string, { id: string; ordinal: number }[]>();
  for (const u of data.unions) {
    for (const [a, b] of [[u.partner_a_id, u.partner_b_id], [u.partner_b_id, u.partner_a_id]]) {
      (partners.get(a) ?? partners.set(a, []).get(a)!).push({ id: b, ordinal: u.ordinal ?? 99 });
    }
  }

  const next = (id: string) => (direction === "down" ? (childrenOf.get(id) ?? []) : (parentsOf.get(id) ?? []));

  // 1) Xác định các đơn vị trong cây (BFS, chống vòng lặp / người xuất hiện 2 lần).
  const inTree = new Set<string>();
  const kids = new Map<string, string[]>();
  const depthOf = new Map<string, number>([[rootId, 0]]);
  const queue = [rootId];
  inTree.add(rootId);
  while (queue.length) {
    const id = queue.shift()!;
    const list: string[] = [];
    if (!collapsed.has(id)) {
      for (const k of next(id)) {
        if (inTree.has(k)) continue;
        inTree.add(k);
        depthOf.set(k, depthOf.get(id)! + 1);
        list.push(k);
        queue.push(k);
      }
    }
    kids.set(id, list);
  }
  const spousesOf = (id: string) =>
    direction === "down"
      ? (partners.get(id) ?? [])
          .filter((s) => !inTree.has(s.id) && byId.has(s.id))
          .sort((a, b) => a.ordinal - b.ordinal)
          .map((s) => s.id)
      : [];

  // 2) Đo (lặp sau-thứ-tự, không đệ quy để tránh tràn stack với cây sâu).
  const order: string[] = [];
  const stack: [string, boolean][] = [[rootId, false]];
  while (stack.length) {
    const [id, done] = stack.pop()!;
    if (done) {
      order.push(id);
      continue;
    }
    stack.push([id, true]);
    for (const k of kids.get(id) ?? []) stack.push([k, false]);
  }
  const loadedOf = (id: string) => (childrenOf.get(id) ?? []).length;
  const hiddenOf = (id: string) => (direction === "down" ? Math.max(0, (byId.get(id)?.child_count ?? 0) - loadedOf(id)) : 0);
  const hasControls = (id: string) => direction === "down" && (hiddenOf(id) > 0 || loadedOf(id) > 0);
  // Thẻ vợ chồng xếp dọc: rộng bằng một người, cao theo số người.
  const ownH = (id: string) => {
    const sp = spousesOf(id).length;
    return CARD_H * (1 + sp) + COUPLE_GAP * sp;
  };
  // Con chưa có con cháu đang hiện (lá) liền nhau → gộp thành một cột dọc, anh/chị trên, em dưới.
  // Con có con cháu vẫn xếp ngang như cũ.
  const isLeaf = (id: string) => (kids.get(id) ?? []).length === 0;
  const slotsOf = (id: string): Slot[] => {
    const ks = kids.get(id) ?? [];
    if (direction !== "down") return ks.map((k) => ({ kind: "single", id: k }));
    const out: Slot[] = [];
    let run: string[] = [];
    const flush = () => {
      if (run.length >= 2) out.push({ kind: "column", ids: run });
      else for (const k of run) out.push({ kind: "single", id: k });
      run = [];
    };
    for (const k of ks) {
      if (isLeaf(k)) run.push(k);
      else {
        flush();
        out.push({ kind: "single", id: k });
      }
    }
    flush();
    return out;
  };
  const gapAfter = (id: string) => (hasControls(id) ? CONTROLS_H : 0) + STACK_GAP;
  const columnH = (ids: string[]) => ids.reduce((h, k) => h + ownH(k) + gapAfter(k), 0) - STACK_GAP;
  const span = new Map<string, number>();
  const slots = new Map<string, Slot[]>();
  const slotW = (sl: Slot) => (sl.kind === "single" ? span.get(sl.id)! : TRUNK_PAD + CARD_W);
  const slotsW = (sls: Slot[]) => sls.reduce((sum, sl) => sum + slotW(sl), 0) + SIBLING_GAP * Math.max(0, sls.length - 1);
  const rowContent = new Map<number, number>(); // chiều cao phần thẻ lớn nhất của từng đời
  const grow = (d: number, h: number) => rowContent.set(d, Math.max(rowContent.get(d) ?? CARD_H, h));
  for (const id of order) {
    const sls = slotsOf(id);
    slots.set(id, sls);
    span.set(id, Math.max(CARD_W, slotsW(sls)));
    const d = depthOf.get(id)!;
    grow(d, ownH(id));
    for (const sl of sls) if (sl.kind === "column") grow(d + 1, columnH(sl.ids) - (hasControls(sl.ids.at(-1)!) ? CONTROLS_H : 0));
  }
  // Toạ độ dọc từng đời: đời có thẻ vợ chồng hoặc cột dọc thì cao hơn, đời sau lùi xuống theo.
  const maxDepth = Math.max(...depthOf.values());
  const rows: Row[] = [];
  let yCursor = 0;
  for (let d = 0; d <= maxDepth; d++) {
    const h = (rowContent.get(d) ?? CARD_H) + ROW_GAP;
    rows.push({ depth: d, y: direction === "down" ? yCursor : -d * LEVEL_H, height: direction === "down" ? h : LEVEL_H });
    yCursor += h;
  }

  // 3) Đặt vị trí từ trên xuống.
  const units: Unit[] = [];
  const links: Link[] = [];
  const linkKind = (parent: string, child: string) => edgeKind.get(`${parent}>${child}`) ?? "biological";
  const unitOf = (id: string, x: number, y: number): Unit => ({
    id,
    spouses: spousesOf(id),
    x,
    y,
    width: CARD_W,
    height: ownH(id),
    hidden: hiddenOf(id),
    loadedChildren: direction === "down" ? loadedOf(id) : (parentsOf.get(id) ?? []).length,
    depth: depthOf.get(id)!,
  });
  const place: [string, number][] = [[rootId, 0]];
  while (place.length) {
    const [id, left] = place.pop()!;
    const s = span.get(id)!;
    const depth = depthOf.get(id)!;
    units.push(unitOf(id, left + (s - CARD_W) / 2, rows[depth].y));
    const sls = slots.get(id) ?? [];
    let cursor = left + (s - slotsW(sls)) / 2;
    for (const sl of sls) {
      if (sl.kind === "single") {
        const k = sl.id;
        place.push([k, cursor]);
        if (direction === "down") links.push({ from: id, to: k, kind: linkKind(id, k) });
        else links.push({ from: k, to: id, kind: linkKind(k, id) });
      } else {
        let y = rows[depth + 1].y;
        const parentBottom = rows[depth].y + ownH(id) + CONTROLS_H;
        const stackInfo = { trunkX: cursor + STACK_X, bendY: (parentBottom + y) / 2 };
        for (const k of sl.ids) {
          units.push(unitOf(k, cursor + TRUNK_PAD, y));
          links.push({ from: id, to: k, kind: linkKind(id, k), stack: stackInfo });
          y += ownH(k) + gapAfter(k);
        }
      }
      cursor += slotW(sl) + SIBLING_GAP;
    }
  }
  return { units, links, byId, rows };
}
