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

export type Unit = {
  id: string; // người chính (người trong dòng)
  spouses: string[];
  x: number; // toạ độ góc trái của nhóm
  y: number;
  width: number; // chiều rộng của riêng nhóm (người + vợ/chồng)
  hidden: number; // số con chưa tải (chỉ ở chế độ "down")
  loadedChildren: number;
};
export type Link = { from: string; to: string; kind: string }; // from = đơn vị phía trên (cha mẹ)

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
  const queue = [rootId];
  inTree.add(rootId);
  while (queue.length) {
    const id = queue.shift()!;
    const list: string[] = [];
    if (!collapsed.has(id)) {
      for (const k of next(id)) {
        if (inTree.has(k)) continue;
        inTree.add(k);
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

  // 2) Đo chiều rộng mỗi nhánh (lặp sau-thứ-tự, không đệ quy để tránh tràn stack với cây sâu).
  const own = new Map<string, number>();
  const span = new Map<string, number>();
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
  for (const id of order) {
    const sp = spousesOf(id).length;
    const w = CARD_W * (1 + sp) + COUPLE_GAP * sp;
    own.set(id, w);
    const ks = kids.get(id) ?? [];
    const childSpan = ks.reduce((sum, k) => sum + span.get(k)!, 0) + SIBLING_GAP * Math.max(0, ks.length - 1);
    span.set(id, Math.max(w, childSpan));
  }

  // 3) Đặt vị trí từ trên xuống.
  const units: Unit[] = [];
  const links: Link[] = [];
  const place: [string, number, number][] = [[rootId, 0, 0]];
  while (place.length) {
    const [id, left, depth] = place.pop()!;
    const s = span.get(id)!;
    const w = own.get(id)!;
    const ks = kids.get(id) ?? [];
    const loaded = (childrenOf.get(id) ?? []).length;
    units.push({
      id,
      spouses: spousesOf(id),
      x: left + (s - w) / 2,
      y: (direction === "down" ? depth : -depth) * LEVEL_H,
      width: w,
      hidden: direction === "down" ? Math.max(0, (byId.get(id)?.child_count ?? 0) - loaded) : 0,
      loadedChildren: direction === "down" ? loaded : (parentsOf.get(id) ?? []).length,
    });
    const childSpan = ks.reduce((sum, k) => sum + span.get(k)!, 0) + SIBLING_GAP * Math.max(0, ks.length - 1);
    let cursor = left + (s - childSpan) / 2;
    for (const k of ks) {
      place.push([k, cursor, depth + 1]);
      if (direction === "down") links.push({ from: id, to: k, kind: edgeKind.get(`${id}>${k}`) ?? "biological" });
      else links.push({ from: k, to: id, kind: edgeKind.get(`${k}>${id}`) ?? "biological" });
      cursor += span.get(k)! + SIBLING_GAP;
    }
  }
  return { units, links, byId };
}
