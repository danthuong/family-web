import Link from "next/link";

import { FamilyTree } from "@/components/tree/FamilyTree";
import { Alert } from "@/components/ui/Alert";
import { serverApi } from "@/lib/api/server";
import { requireMember } from "@/lib/session";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function TreePage({ searchParams }: PageProps<"/tree">) {
  const sp = await searchParams;
  const me = await requireMember();
  const api = await serverApi();
  const requested = typeof sp.root === "string" && UUID.test(sp.root) ? sp.root : undefined;
  const direction = sp.direction === "up" ? "up" : "down";
  const focus = sp.focus === "1" && requested ? requested : null;

  // "Tìm người": bắt đầu vẽ từ ông/cụ của người đó (2 đời trên) để thấy cả họ hàng xung quanh.
  let root = requested;
  if (focus && direction === "down") {
    const { data: up } = await api.GET("/api/tree", { params: { query: { root: focus, direction: "up", depth: 2 } } });
    if (up) {
      const parentOf = (id: string) => {
        const ps = up.parent_child.filter((e) => e.child_id === id).map((e) => up.persons.find((p) => p.id === e.parent_id)!);
        return ps.find((p) => p?.in_clan) ?? ps[0];
      };
      let cur = focus;
      for (let i = 0; i < 2; i++) {
        const p = parentOf(cur);
        if (!p) break;
        cur = p.id;
      }
      root = cur;
    }
  }

  const { data, response } = await api.GET("/api/tree", {
    params: { query: { root, direction, depth: direction === "up" ? 6 : 4 } },
  });
  if (!data && response.status === 404) {
    return <Alert kind="error">Không tìm thấy người này trong cây.</Alert>;
  }
  if (!data?.root_id) {
    return (
      <div className="rounded-2xl border border-dashed border-line p-10 text-center text-ink-soft">
        <p>Cây gia phả chưa có ai.</p>
        <Link href="/people/new?type=root" className="mt-4 inline-block rounded-full bg-son px-6 py-3 font-semibold text-on-son">
          {me.role === "admin" ? "Thêm Thủy tổ" : "Đề xuất Thủy tổ"}
        </Link>
      </div>
    );
  }
  const rootPerson = data.persons.find((p) => p.id === data.root_id);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="tracking-tight text-3xl font-bold text-ink">
            {direction === "up" ? "Tổ tiên của " : "Cây gia phả"}
            {direction === "up" && rootPerson?.full_name}
          </h1>
          {direction === "down" && requested && rootPerson && (
            <p className="text-ink-soft">Nhánh từ {rootPerson.full_name}</p>
          )}
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          {(requested || direction === "up") && (
            <Link href="/tree" className="rounded-lg border border-line bg-surface px-3 py-2 hover:bg-paper-dark">
              Về Thủy tổ
            </Link>
          )}
          {me.person_id && (
            <Link href={`/tree?root=${me.person_id}&focus=1`} className="rounded-lg border border-line bg-surface px-3 py-2 hover:bg-paper-dark">
              Tôi ở đâu?
            </Link>
          )}
          <Link href={`/people${rootPerson?.generation ? `?gen=${rootPerson.generation}` : ""}`} className="rounded-lg border border-line bg-surface px-3 py-2 hover:bg-paper-dark">
            Xem dạng danh sách theo đời
          </Link>
          {direction === "down" && (
            <Link href={`/tree/print?root=${data.root_id}`} className="rounded-lg border border-line bg-surface px-3 py-2 hover:bg-paper-dark">
              In phả ký
            </Link>
          )}
        </div>
      </div>
      <FamilyTree initial={data} rootId={data.root_id} direction={direction} focusId={focus} isAdmin={me.role === "admin"} />
      <p className="text-sm text-ink-soft">
        Kéo để di chuyển, cuộn hoặc chụm hai ngón để phóng to. Bấm vào một người để xem nhanh; nút “+N con” để tải thêm nhánh, nút “−” để thu gọn.
        Thẻ viền đỏ bên trái là người trong họ, thẻ viền nét đứt là vợ/chồng; đường nối nét đứt là con nuôi/con riêng.
      </p>
    </div>
  );
}
