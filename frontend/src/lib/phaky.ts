import type { components } from "@/lib/api/schema";

/**
 * Dựng cuốn gia phả in ra từ dữ liệu cây, theo lề lối gia phả Việt Nam:
 * phả hệ chép theo từng đời, mỗi người mang số "đời.thứ tự" (2.1, 2.2…), ghi con ai, húy, sinh, mất,
 * giỗ, mộ, vợ/chồng, rồi các con xếp anh trước em sau; nhiều vợ thì ghi rõ con bà nào.
 */

export type BookPerson = components["schemas"]["BookPerson"];
type Book = components["schemas"]["BookOut"];

export type Entry = {
  person: BookPerson;
  code: string;
  /** Vị trí trong đời, đếm từ 0. */
  depth: number;
  parent: Entry | null;
  otherParent: BookPerson | null;
  /** "Con trai trưởng", "Con gái thứ ba", "Con nuôi"… */
  relation: string;
  spouses: { person: BookPerson; label: string }[];
  children: { mother: BookPerson | null; entries: Entry[] }[];
  /** Số con chưa in vì vượt số đời đã chọn. */
  hiddenChildren: number;
};
export type Generation = { number: number; entries: Entry[] };

const NUMBERS = ["", "nhất", "hai", "ba", "tư", "năm", "sáu", "bảy", "tám", "chín", "mười"];
/** 1 → nhất, 4 → tư, 14 → mười bốn, 21 → hai mươi mốt. */
export function ordinalWord(n: number): string {
  if (n <= 10) return NUMBERS[n] ?? String(n);
  if (n >= 100) return String(n);
  const tens = Math.floor(n / 10);
  const unit = n % 10;
  const head = tens === 1 ? "mười" : `${NUMBERS[tens] === "tư" ? "bốn" : NUMBERS[tens]} mươi`;
  if (!unit) return head;
  const tail = unit === 1 ? (tens === 1 ? "một" : "mốt") : unit === 4 ? (tens === 1 ? "bốn" : "tư") : unit === 5 ? "lăm" : NUMBERS[unit];
  return `${head} ${tail}`;
}

export function buildBook(book: Book): Generation[] {
  const byId = new Map(book.persons.map((p) => [p.id, p]));
  const root = book.root_id ? byId.get(book.root_id) : undefined;
  if (!root) return [];

  const kidsOf = new Map<string, { id: string; kind: string }[]>();
  const parentsOf = new Map<string, string[]>();
  for (const e of book.parent_child) {
    kidsOf.set(e.parent_id, [...(kidsOf.get(e.parent_id) ?? []), { id: e.child_id, kind: e.kind }]);
    parentsOf.set(e.child_id, [...(parentsOf.get(e.child_id) ?? []), e.parent_id]);
  }
  const partners = new Map<string, { id: string; ordinal: number | null }[]>();
  for (const u of book.unions)
    for (const [a, b] of [
      [u.partner_a_id, u.partner_b_id],
      [u.partner_b_id, u.partner_a_id],
    ])
      partners.set(a, [...(partners.get(a) ?? []), { id: b, ordinal: u.ordinal }]);
  // Có người ghi "vợ hai" mà người kia để trống thì người để trống lấy chỗ còn trống nhỏ nhất (vợ cả).
  const spousesOf = (id: string) => {
    const list = partners.get(id) ?? [];
    const used = new Set(list.map((s) => s.ordinal));
    let free = 1;
    return list
      .map((s) => {
        if (s.ordinal) return { ...s, rank: s.ordinal };
        while (used.has(free)) free++;
        return { ...s, rank: free++ };
      })
      .sort((a, b) => a.rank - b.rank);
  };
  // Cùng thứ tự với cây trên màn hình: "con thứ mấy" trước, rồi tới năm sinh.
  const senior = (x: BookPerson, y: BookPerson) => {
    if (x.birth_order && y.birth_order && x.birth_order !== y.birth_order) return x.birth_order - y.birth_order;
    return (x.birth_y ?? 9999) - (y.birth_y ?? 9999) || (x.birth_order ?? 99) - (y.birth_order ?? 99);
  };

  const first = root.generation ?? 1;
  const seen = new Set([root.id]);
  const make = (person: BookPerson, depth: number, index: number, parent: Entry | null, relation: string): Entry => {
    const spouses = spousesOf(person.id)
      .map((s) => byId.get(s.id))
      .filter((s): s is BookPerson => Boolean(s));
    const word = person.gender === "female" ? "Chồng" : person.gender === "male" ? "Vợ" : "Vợ/chồng";
    const other = parent && (parentsOf.get(person.id) ?? []).find((id) => id !== parent.person.id);
    return {
      person,
      code: `${first + depth}.${index}`,
      depth,
      parent,
      otherParent: (other && byId.get(other)) || null,
      relation,
      spouses: spouses.map((s, i) => ({
        person: s,
        label: spouses.length === 1 ? word : `${word} ${i === 0 ? "cả" : ordinalWord(i + 1)}`,
      })),
      children: [],
      hiddenChildren: 0,
    };
  };

  const out: Generation[] = [{ number: first, entries: [make(root, 0, 1, null, "")] }];
  for (let depth = 0; ; depth++) {
    const next: Entry[] = [];
    for (const parent of out[depth].entries) {
      const kids = (kidsOf.get(parent.person.id) ?? [])
        .filter((k) => !seen.has(k.id) && byId.has(k.id))
        .map((k) => ({ person: byId.get(k.id)!, kind: k.kind }))
        .sort((a, b) => senior(a.person, b.person));
      // Biết chắc thứ tự khi ai cũng có năm sinh hoặc đã ghi "con thứ mấy".
      const sure = kids.every((k) => k.person.birth_order || k.person.birth_y);
      const groups = new Map<string, Entry[]>();
      kids.forEach((k, i) => {
        seen.add(k.person.id);
        const sex = k.person.gender === "female" ? " gái" : k.person.gender === "male" ? " trai" : "";
        const nth = k.person.birth_order ?? (sure ? i + 1 : null);
        const relation =
          k.kind === "adopted"
            ? `Con${sex} nuôi`
            : k.kind === "step"
              ? `Con${sex} riêng của vợ/chồng`
              : `Con${sex}${nth === 1 ? (kids.length > 1 ? " đầu" : "") : nth ? ` thứ ${ordinalWord(nth)}` : ""}`;
        const entry = make(k.person, depth + 1, next.length + 1, parent, relation);
        next.push(entry);
        // Chỉ một vợ/chồng thì không cần tách con theo từng người.
        const mother = parent.spouses.length > 1 ? (entry.otherParent?.id ?? "") : "";
        groups.set(mother, [...(groups.get(mother) ?? []), entry]);
      });
      parent.children = [...groups].map(([mother, entries]) => ({ mother: byId.get(mother) ?? null, entries }));
      parent.hiddenChildren = Math.max(0, parent.person.child_count - (kidsOf.get(parent.person.id)?.length ?? 0));
    }
    if (!next.length) return out;
    out.push({ number: first + depth + 1, entries: next });
  }
}

const day = (d: number | null | undefined, m: number | null | undefined, y: number | null | undefined, lunar?: boolean, approx?: boolean) => {
  if (!y && !(d && m)) return null;
  const full = d && m ? `ngày ${d} tháng ${m}${y ? ` năm ${y}` : ""}` : m ? `tháng ${m} năm ${y}` : `${approx ? "khoảng " : ""}năm ${y}`;
  return full + (lunar && m ? " (âm lịch)" : "");
};

/** "Sinh năm 1845, mất năm 1932, hưởng thọ 88 tuổi. Giỗ ngày 10 tháng 3 âm lịch. Mộ táng tại Đồng Chùa." */
export function lifeText(p: BookPerson): string {
  const born = day(p.birth_d, p.birth_m, p.birth_y, p.birth_lunar, p.birth_approx);
  if (p.is_living) return born ? `Sinh ${born}.` : "";
  const died = day(p.death_d, p.death_m, p.death_y, p.death_lunar, p.death_approx);
  // Tuổi ta: tính cả năm sinh.
  const age = p.birth_y && p.death_y && !p.birth_approx && !p.death_approx ? p.death_y - p.birth_y + 1 : null;
  const life = [
    born && `sinh ${born}`,
    died ? `mất ${died}` : "đã mất",
    age && (age >= 60 ? `hưởng thọ ${age} tuổi` : age >= 18 ? `hưởng dương ${age} tuổi` : null),
  ]
    .filter(Boolean)
    .join(", ");
  const [gd, gm] = p.memorial_lunar?.split("/") ?? [];
  return [
    `${life[0].toUpperCase()}${life.slice(1)}.`,
    gd && `Giỗ ngày ${gd} tháng ${gm} âm lịch.`,
    p.burial_place && `Mộ táng tại ${p.burial_place}.`,
  ]
    .filter(Boolean)
    .join(" ");
}

export function nameText(p: BookPerson): string {
  return [
    p.taboo_name && `húy ${p.taboo_name}`,
    p.nickname && `thường gọi ${p.nickname}`,
    p.alt_names?.length && `tên khác ${p.alt_names.join(", ")}`,
  ]
    .filter(Boolean)
    .join("; ");
}

export const years = (p: BookPerson) =>
  p.is_living ? (p.birth_y ? `sinh ${p.birth_y}` : "") : p.birth_y || p.death_y ? `${p.birth_y ?? "?"} – ${p.death_y ?? "?"}` : "";

/** Bảng tra: xếp theo tên (chữ cuối), rồi tới họ và chữ đệm, đúng thứ tự tiếng Việt. */
export function nameIndex(gens: Generation[]) {
  const rows: { name: string; note: string; code: string }[] = [];
  for (const g of gens)
    for (const e of g.entries) {
      if (!e.person.is_placeholder) rows.push({ name: e.person.full_name, note: years(e.person), code: e.code });
      for (const s of e.spouses)
        if (!s.person.is_placeholder) rows.push({ name: s.person.full_name, note: `${s.label.split(" ")[0].toLowerCase()} của ${e.code}`, code: e.code });
    }
  const vi = new Intl.Collator("vi");
  const given = (n: string) => n.split(" ").at(-1)!;
  return rows.sort((a, b) => vi.compare(given(a.name), given(b.name)) || vi.compare(a.name, b.name) || a.code.localeCompare(b.code, "vi", { numeric: true }));
}
