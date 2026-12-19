import Link from "next/link";

import { IconIncense, IconRings } from "@/components/site/Icons";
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

  const [{ data, response }, { data: loose }] = await Promise.all([
    api.GET("/api/tree", { params: { query: { root, direction, depth: direction === "up" ? 6 : 4 } } }),
    api.GET("/api/people/unattached"),
  ]);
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

  const count = data.persons.length;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-4xl font-extrabold tracking-[-0.03em] text-ink sm:text-5xl">
            {direction === "up" ? `Tổ tiên của ${rootPerson?.full_name ?? ""}` : "Cây gia phả"}
          </h1>
          <p className="mt-2 text-ink-soft">
            {direction === "down" && requested && rootPerson ? `Nhánh từ ${rootPerson.full_name} · ` : ""}
            {count} người đang hiển thị
          </p>
        </div>
        <nav aria-label="Công cụ cây" className="flex max-w-full items-center gap-1 overflow-x-auto rounded-full border border-line bg-surface p-1 text-sm font-medium [scrollbar-width:none]">
          {(requested || direction === "up") && <ToolLink href="/tree">Về Thủy tổ</ToolLink>}
          {me.person_id && <ToolLink href={`/tree?root=${me.person_id}&focus=1`}>Tôi ở đâu?</ToolLink>}
          <ToolLink href={`/people${rootPerson?.generation ? `?gen=${rootPerson.generation}` : ""}`}>Danh sách theo đời</ToolLink>
          {direction === "down" && <ToolLink href={`/tree/print?root=${data.root_id}`}>In phả ký</ToolLink>}
          {loose && loose.length > 0 && <ToolLink href="/people/unattached">Nhánh chờ nối ({loose.length})</ToolLink>}
          <ToolLink href="/people/new">+ Thêm người</ToolLink>
        </nav>
      </div>
      <FamilyTree
        initial={data}
        rootId={data.root_id}
        direction={direction}
        focusId={focus}
        meId={me.person_id ?? null}
        isAdmin={me.role === "admin"}
      />
      <ul className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-ink-soft">
        <li className="flex items-center gap-2">
          <span className="seal size-[18px] text-[10px]">5</span> Người trong họ, số là đời
        </li>
        <li className="flex items-center gap-2">
          <IconRings size={16} className="text-bronze" /> Vợ/chồng chung một thẻ
        </li>
        <li className="flex items-center gap-2">
          <IconIncense size={16} className="text-bronze" /> Đã mất
        </li>
        <li className="flex items-center gap-2">
          <span className="w-6 border-t-2 border-dashed border-wood/60" /> Con nuôi, con riêng
        </li>
        <li className="flex items-center gap-2">
          <span className="w-6 border-t-[3px] border-son" /> Đường từ gốc tới người đang chọn
        </li>
      </ul>
    </div>
  );
}

function ToolLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="press shrink-0 rounded-full px-4 py-2 whitespace-nowrap text-ink transition-colors hover:bg-paper-dark">
      {children}
    </Link>
  );
}
