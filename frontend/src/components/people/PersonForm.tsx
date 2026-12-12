"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";

import { useSubmitRequest } from "@/components/requests/useSubmitRequest";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { api } from "@/lib/api/client";
import type { components } from "@/lib/api/schema";
import { EDUCATION_LABELS, GENDER_LABELS, type EducationLevel, type PersonOut, type PersonSummary } from "@/lib/person";

type Candidate = components["schemas"]["CandidateOut"];
type RelationType = "root" | "child_of" | "spouse_of" | "parent_of";

type Edu = { level: EducationLevel; school: string; major: string; from_y: string; to_y: string; note: string };
type Desc = { label: string; content: string };

const TEXT_FIELDS = [
  "full_name", "nickname", "taboo_name", "birth_place", "hometown", "residence", "burial_place",
  "occupation", "phone", "email", "address", "bio_md",
] as const;
const NUM_FIELDS = [
  "birth_order", "birth_y", "birth_m", "birth_d", "death_y", "death_m", "death_d",
  "memorial_lunar_m", "memorial_lunar_d",
] as const;
const BOOL_FIELDS = ["birth_lunar", "birth_approx", "death_lunar", "death_approx", "is_living"] as const;

type Values = Record<(typeof TEXT_FIELDS)[number] | (typeof NUM_FIELDS)[number], string> &
  Record<(typeof BOOL_FIELDS)[number], boolean> & {
    gender: string;
    alt_names: string;
    education: Edu[];
    descriptions: Desc[];
  };

function initialValues(p?: PersonOut | null): Values {
  const v = {} as Values;
  for (const f of TEXT_FIELDS) v[f] = (p?.[f] as string | null) ?? "";
  for (const f of NUM_FIELDS) v[f] = p?.[f] != null ? String(p[f]) : "";
  for (const f of BOOL_FIELDS) v[f] = f === "is_living" ? (p?.is_living ?? true) : Boolean(p?.[f]);
  v.gender = p?.gender ?? "";
  v.alt_names = (p?.alt_names ?? []).join(", ");
  v.education = (p?.education ?? []).map((e) => ({
    level: e.level,
    school: e.school ?? "",
    major: e.major ?? "",
    from_y: e.from_y != null ? String(e.from_y) : "",
    to_y: e.to_y != null ? String(e.to_y) : "",
    note: e.note ?? "",
  }));
  v.descriptions = (p?.descriptions ?? []).map((d) => ({ label: d.label ?? "", content: d.content }));
  return v;
}

const num = (s: string) => (s.trim() === "" ? null : Number(s));
const str = (s: string) => (s.trim() === "" ? null : s.trim());

function toPayload(v: Values): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of TEXT_FIELDS) out[f] = str(v[f]);
  for (const f of NUM_FIELDS) out[f] = num(v[f]);
  for (const f of BOOL_FIELDS) out[f] = v[f];
  out.gender = v.gender || null;
  out.alt_names = v.alt_names.split(",").map((s) => s.trim()).filter(Boolean);
  out.education = v.education.map((e) => ({
    level: e.level,
    school: str(e.school),
    major: str(e.major),
    from_y: num(e.from_y),
    to_y: num(e.to_y),
    note: str(e.note),
  }));
  out.descriptions = v.descriptions.filter((d) => d.content.trim()).map((d) => ({ label: str(d.label), content: d.content.trim() }));
  return out;
}

const RELATION_TITLES: Record<RelationType, string> = {
  root: "Thêm Thủy tổ (người đầu tiên của cây)",
  child_of: "Thêm con",
  spouse_of: "Thêm vợ/chồng",
  parent_of: "Thêm cha/mẹ",
};

export function PersonForm({
  isAdmin,
  person,
  relation,
  anchor,
  spouses = [],
}: {
  isAdmin: boolean;
  person?: PersonOut | null; // có = sửa
  relation?: RelationType;
  anchor?: PersonSummary | null;
  spouses?: PersonSummary[]; // child_of: vợ/chồng của anchor để chọn cha/mẹ còn lại
}) {
  const router = useRouter();
  const editing = Boolean(person);
  const initial = useMemo(() => initialValues(person), [person]);
  const [v, setV] = useState<Values>(initial);
  const [otherParent, setOtherParent] = useState<string>(spouses.length === 1 ? spouses[0].id : "");
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [done, setDone] = useState<string | null>(null);
  const req = useSubmitRequest(isAdmin);

  const set = <K extends keyof Values>(k: K, value: Values[K]) => {
    setV((prev) => ({ ...prev, [k]: value }));
    req.reset();
  };

  const createPayload = () => ({
    person: toPayload(v),
    relation: {
      type: relation,
      person_id: anchor?.id ?? null,
      other_parent_id: relation === "child_of" && otherParent ? otherParent : null,
    },
  });

  // Dò trùng ngay khi đang gõ (chỉ khi thêm mới).
  useEffect(() => {
    if (editing || v.full_name.trim().length < 2 || !v.gender) return;
    const t = setTimeout(async () => {
      const { data } = await api.POST("/api/requests/check", {
        body: { kind: "person_create", payload: createPayload() },
      });
      setCandidates(data?.candidates ?? []);
    }, 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chỉ dò lại khi các trường nhận dạng thay đổi
  }, [v.full_name, v.birth_y, v.gender, v.death_y, editing]);

  async function linkExisting(c: Candidate) {
    if (!anchor || !relation) return;
    const relationPayload =
      relation === "child_of"
        ? { type: "parent_child", parent_id: anchor.id, child_id: c.id }
        : relation === "parent_of"
          ? { type: "parent_child", parent_id: c.id, child_id: anchor.id }
          : { type: "union", partner_a_id: anchor.id, partner_b_id: c.id };
    const res = await req.submit("relation_create", { relation: relationPayload });
    if (res) finish(res.status, anchor.id);
  }

  function finish(status: string, personId?: string | null) {
    if (status === "approved" && personId) {
      router.push(`/people/${personId}`);
      router.refresh();
    } else {
      setDone("Đã gửi đề xuất. Ban quản trị sẽ xem xét và bạn sẽ nhận được thông báo khi có kết quả.");
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (editing && person) {
      const now = toPayload(v);
      const before = toPayload(initial);
      const changes = Object.fromEntries(
        Object.entries(now).filter(([k, val]) => JSON.stringify(val) !== JSON.stringify(before[k])),
      );
      if (Object.keys(changes).length === 0) {
        router.push(`/people/${person.id}`);
        return;
      }
      const res = await req.submit("person_update", { person_id: person.id, changes });
      if (res) finish(res.status, person.id);
    } else {
      const res = await req.submit("person_create", createPayload());
      if (res) finish(res.status, res.target_person_id);
    }
  }

  if (done) {
    return (
      <div className="flex flex-col gap-4">
        <Alert kind="success">{done}</Alert>
        <div className="flex gap-4">
          <Link href="/me/requests" className="font-medium text-son hover:underline">
            Xem các đề xuất của tôi →
          </Link>
          {anchor && (
            <Link href={`/people/${anchor.id}`} className="font-medium text-son hover:underline">
              Quay lại hồ sơ {anchor.full_name}
            </Link>
          )}
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-6">
      {!editing && relation && (
        <Alert kind="info">
          <strong>{RELATION_TITLES[relation]}</strong>
          {anchor && <> của <strong>{anchor.full_name}</strong></>}
          {relation === "child_of" && anchor?.generation ? ` — người mới sẽ ở đời ${anchor.generation + 1}.` : "."}
        </Alert>
      )}
      {!isAdmin && (
        <p className="text-ink-soft">
          Thông tin bạn gửi sẽ được ban quản trị xem xét trước khi cập nhật vào gia phả.
        </p>
      )}

      {relation === "child_of" && spouses.length > 0 && (
        <Section title="Cha/mẹ còn lại">
          <select value={otherParent} onChange={(e) => setOtherParent(e.target.value)} className={INPUT}>
            <option value="">Không rõ / không ghi</option>
            {spouses.map((s) => (
              <option key={s.id} value={s.id}>
                {s.full_name}
              </option>
            ))}
          </select>
        </Section>
      )}

      <Section title="Thông tin cơ bản">
        <Grid>
          <Input label="Họ và tên *" value={v.full_name} onChange={(x) => set("full_name", x)} required maxLength={200} />
          <Select label="Giới tính *" value={v.gender} onChange={(x) => set("gender", x)} required>
            <option value="">— Chọn —</option>
            {Object.entries(GENDER_LABELS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </Select>
          <Input label="Tên thường gọi" value={v.nickname} onChange={(x) => set("nickname", x)} maxLength={200} />
          <Input label="Tên húy" value={v.taboo_name} onChange={(x) => set("taboo_name", x)} maxLength={200} />
          <Input label="Tên khác (cách nhau dấu phẩy)" value={v.alt_names} onChange={(x) => set("alt_names", x)} />
          <Input label="Con thứ mấy" type="number" min={1} max={50} value={v.birth_order} onChange={(x) => set("birth_order", x)} />
        </Grid>
      </Section>

      {candidates.length > 0 && (
        <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-4">
          <p className="font-semibold text-amber-950">Có thể người này đã có trong gia phả:</p>
          <ul className="mt-3 flex flex-col gap-2">
            {candidates.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface px-4 py-3">
                <div>
                  <p className="font-medium">
                    {c.full_name}{" "}
                    <span className="text-sm text-ink-soft">
                      {c.birth_y ? `sinh ${c.birth_y}` : ""} {c.generation ? `· đời ${c.generation}` : ""}
                    </span>
                  </p>
                  <p className="text-sm text-ink-soft">{c.reasons.join(" · ")}</p>
                </div>
                <div className="flex gap-3">
                  <Link href={`/people/${c.id}`} target="_blank" className="text-sm text-son underline">
                    Xem hồ sơ
                  </Link>
                  {anchor && relation && relation !== "root" && (
                    <button type="button" className="text-sm font-semibold text-son underline" onClick={() => linkExisting(c)}>
                      Đúng là người này — chỉ nối quan hệ
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Section title="Ngày sinh, ngày mất">
        <Grid cols={3}>
          <Input label="Ngày sinh" type="number" min={1} max={31} value={v.birth_d} onChange={(x) => set("birth_d", x)} />
          <Input label="Tháng sinh" type="number" min={1} max={12} value={v.birth_m} onChange={(x) => set("birth_m", x)} />
          <Input label="Năm sinh" type="number" min={1} max={2200} value={v.birth_y} onChange={(x) => set("birth_y", x)} />
        </Grid>
        <div className="flex flex-wrap gap-5">
          <Check label="Ngày sinh theo âm lịch" checked={v.birth_lunar} onChange={(x) => set("birth_lunar", x)} />
          <Check label="Năm sinh ước chừng" checked={v.birth_approx} onChange={(x) => set("birth_approx", x)} />
          <Check label="Còn sống" checked={v.is_living} onChange={(x) => set("is_living", x)} />
        </div>
        {!v.is_living && (
          <>
            <Grid cols={3}>
              <Input label="Ngày mất" type="number" min={1} max={31} value={v.death_d} onChange={(x) => set("death_d", x)} />
              <Input label="Tháng mất" type="number" min={1} max={12} value={v.death_m} onChange={(x) => set("death_m", x)} />
              <Input label="Năm mất" type="number" min={1} max={2200} value={v.death_y} onChange={(x) => set("death_y", x)} />
            </Grid>
            <div className="flex flex-wrap gap-5">
              <Check label="Ngày mất theo âm lịch" checked={v.death_lunar} onChange={(x) => set("death_lunar", x)} />
              <Check label="Năm mất ước chừng" checked={v.death_approx} onChange={(x) => set("death_approx", x)} />
            </div>
            <Grid cols={3}>
              <Input label="Ngày giỗ (âm lịch)" type="number" min={1} max={30} value={v.memorial_lunar_d} onChange={(x) => set("memorial_lunar_d", x)} />
              <Input label="Tháng giỗ (âm lịch)" type="number" min={1} max={12} value={v.memorial_lunar_m} onChange={(x) => set("memorial_lunar_m", x)} />
            </Grid>
            <p className="text-sm text-ink-soft">
              Để trống ngày giỗ thì hệ thống tự tính từ ngày mất (nếu đã có ngày, tháng, năm mất).
            </p>
          </>
        )}
      </Section>

      <Section title="Nơi chốn & nghề nghiệp">
        <Grid>
          <Input label="Nơi sinh" value={v.birth_place} onChange={(x) => set("birth_place", x)} maxLength={300} />
          <Input label="Quê quán" value={v.hometown} onChange={(x) => set("hometown", x)} maxLength={300} />
          <Input label="Nơi ở hiện tại" value={v.residence} onChange={(x) => set("residence", x)} maxLength={300} />
          <Input label="Nơi an táng" value={v.burial_place} onChange={(x) => set("burial_place", x)} maxLength={300} />
          <Input label="Nghề nghiệp" value={v.occupation} onChange={(x) => set("occupation", x)} maxLength={200} />
        </Grid>
      </Section>

      <Section title="Liên lạc" hint="Chỉ thành viên đã được duyệt mới xem được.">
        <Grid>
          <Input label="Điện thoại" value={v.phone} onChange={(x) => set("phone", x)} maxLength={50} />
          <Input label="Email" type="email" value={v.email} onChange={(x) => set("email", x)} maxLength={320} />
          <Input label="Địa chỉ" value={v.address} onChange={(x) => set("address", x)} maxLength={500} />
        </Grid>
      </Section>

      <Section title="Học vấn">
        {v.education.map((e, i) => (
          <div key={i} className="grid gap-3 rounded-lg border border-line bg-paper p-3 sm:grid-cols-6">
            <Select
              label="Bậc học"
              value={e.level}
              onChange={(x) => set("education", v.education.map((it, j) => (j === i ? { ...it, level: x as EducationLevel } : it)))}
            >
              {Object.entries(EDUCATION_LABELS).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </Select>
            <div className="sm:col-span-2">
              <Input label="Trường" value={e.school} onChange={(x) => set("education", v.education.map((it, j) => (j === i ? { ...it, school: x } : it)))} />
            </div>
            <Input label="Chuyên ngành" value={e.major} onChange={(x) => set("education", v.education.map((it, j) => (j === i ? { ...it, major: x } : it)))} />
            <Input label="Từ năm" type="number" value={e.from_y} onChange={(x) => set("education", v.education.map((it, j) => (j === i ? { ...it, from_y: x } : it)))} />
            <Input label="Đến năm" type="number" value={e.to_y} onChange={(x) => set("education", v.education.map((it, j) => (j === i ? { ...it, to_y: x } : it)))} />
            <div className="sm:col-span-5">
              <Input label="Ghi chú" value={e.note} onChange={(x) => set("education", v.education.map((it, j) => (j === i ? { ...it, note: x } : it)))} />
            </div>
            <button type="button" className="self-end pb-3 text-sm text-son hover:underline" onClick={() => set("education", v.education.filter((_, j) => j !== i))}>
              Xoá dòng
            </button>
          </div>
        ))}
        <Button
          type="button"
          variant="secondary"
          onClick={() => set("education", [...v.education, { level: "bachelor", school: "", major: "", from_y: "", to_y: "", note: "" }])}
        >
          + Thêm dòng học vấn
        </Button>
      </Section>

      <Section title="Các dòng mô tả" hint="Ví dụ: Công tác — Giáo viên trường X 1980–2010; Thành tích — Huân chương Lao động.">
        {v.descriptions.map((d, i) => (
          <div key={i} className="grid gap-3 rounded-lg border border-line bg-paper p-3 sm:grid-cols-[180px_1fr_auto]">
            <Input label="Nhãn (tuỳ chọn)" value={d.label} maxLength={100} onChange={(x) => set("descriptions", v.descriptions.map((it, j) => (j === i ? { ...it, label: x } : it)))} />
            <Input label="Nội dung" value={d.content} maxLength={2000} onChange={(x) => set("descriptions", v.descriptions.map((it, j) => (j === i ? { ...it, content: x } : it)))} />
            <div className="flex items-end gap-2 pb-3">
              <button type="button" disabled={i === 0} className="text-sm disabled:opacity-30" aria-label="Lên" onClick={() => set("descriptions", swap(v.descriptions, i, i - 1))}>
                ▲
              </button>
              <button type="button" disabled={i === v.descriptions.length - 1} className="text-sm disabled:opacity-30" aria-label="Xuống" onClick={() => set("descriptions", swap(v.descriptions, i, i + 1))}>
                ▼
              </button>
              <button type="button" className="text-sm text-son hover:underline" onClick={() => set("descriptions", v.descriptions.filter((_, j) => j !== i))}>
                Xoá
              </button>
            </div>
          </div>
        ))}
        <Button type="button" variant="secondary" onClick={() => set("descriptions", [...v.descriptions, { label: "", content: "" }])}>
          + Thêm dòng mô tả
        </Button>
      </Section>

      <Section title="Tiểu sử">
        <textarea
          className={`${INPUT} min-h-40`}
          value={v.bio_md}
          maxLength={20000}
          onChange={(e) => set("bio_md", e.target.value)}
          placeholder="Viết về cuộc đời, công lao, kỷ niệm… (hỗ trợ định dạng Markdown đơn giản)"
        />
      </Section>

      {req.panel}

      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={req.pending || (req.conflict !== null && !req.ready)}>
          {req.pending ? "Đang gửi…" : isAdmin ? "Lưu" : "Gửi đề xuất"}
        </Button>
        <Button type="button" variant="ghost" onClick={() => router.back()}>
          Huỷ
        </Button>
      </div>
    </form>
  );
}

function swap<T>(arr: T[], i: number, j: number): T[] {
  const out = [...arr];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

const INPUT = "w-full rounded-lg border border-line bg-surface px-4 py-3 text-base focus:border-bronze focus:outline-none";

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-5">
      <legend className="px-2 tracking-tight text-lg font-bold text-ink">{title}</legend>
      {hint && <p className="-mt-2 text-sm text-ink-soft">{hint}</p>}
      {children}
    </fieldset>
  );
}

function Grid({ cols = 2, children }: { cols?: 2 | 3; children: ReactNode }) {
  return <div className={`grid gap-4 ${cols === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>{children}</div>;
}

function Input({
  label,
  onChange,
  ...props
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange"> & { label: string; onChange: (v: string) => void }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="font-medium">{label}</span>
      <input className={INPUT} onChange={(e) => onChange(e.target.value)} {...props} />
    </label>
  );
}

function Select({
  label,
  onChange,
  children,
  ...props
}: Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "onChange"> & { label: string; onChange: (v: string) => void }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="font-medium">{label}</span>
      <select className={INPUT} onChange={(e) => onChange(e.target.value)} {...props}>
        {children}
      </select>
    </label>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-2">
      <input type="checkbox" className="size-5 accent-son" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}
