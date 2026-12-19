"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useMemo,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import { useSubmitRequest } from "@/components/requests/useSubmitRequest";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { api } from "@/lib/api/client";
import type { components } from "@/lib/api/schema";
import {
  EDUCATION_LABELS,
  GENDER_LABELS,
  type EducationLevel,
  type PersonOut,
  type PersonSummary,
} from "@/lib/person";
import {
  ABROAD,
  PROVINCES,
  composePlace,
  maxDay,
  nameError,
  normalizePhone,
  parsePlace,
  titleName,
} from "@/lib/normalize";

type Candidate = components["schemas"]["CandidateOut"];
export type RelationType =
  | "root"
  | "child_of"
  | "spouse_of"
  | "parent_of"
  | "descendant_of"
  | "unattached";
type Gender = components["schemas"]["Gender"];

/** Cách mấy đời khi chọn "cháu/chắt của" (biết ông mà chưa biết cha). */
export const GAP_LABELS: Record<number, string> = {
  2: "Cháu (cách 2 đời)",
  3: "Chắt (cách 3 đời)",
  4: "Chút (cách 4 đời)",
  5: "Chít (cách 5 đời)",
  6: "Cách 6 đời",
};

type Edu = {
  level: EducationLevel;
  school: string;
  major: string;
  from_y: string;
  to_y: string;
  note: string;
};
type Desc = { label: string; content: string };

const TEXT_FIELDS = [
  "full_name",
  "nickname",
  "taboo_name",
  "birth_place",
  "hometown",
  "residence",
  "burial_place",
  "occupation",
  "phone",
  "email",
  "address",
  "bio_md",
] as const;
const NUM_FIELDS = [
  "birth_order",
  "birth_y",
  "birth_m",
  "birth_d",
  "death_y",
  "death_m",
  "death_d",
  "memorial_lunar_m",
  "memorial_lunar_d",
] as const;
const BOOL_FIELDS = [
  "birth_lunar",
  "birth_approx",
  "death_lunar",
  "death_approx",
  "is_living",
] as const;

type Values = Record<
  (typeof TEXT_FIELDS)[number] | (typeof NUM_FIELDS)[number],
  string
> &
  Record<(typeof BOOL_FIELDS)[number], boolean> & {
    gender: string;
    alt_names: string;
    education: Edu[];
    descriptions: Desc[];
  };

function initialValues(p?: Partial<PersonOut> | null): Values {
  const v = {} as Values;
  for (const f of TEXT_FIELDS) v[f] = (p?.[f] as string | null) ?? "";
  for (const f of NUM_FIELDS) v[f] = p?.[f] != null ? String(p[f]) : "";
  for (const f of BOOL_FIELDS)
    v[f] = f === "is_living" ? (p?.is_living ?? true) : Boolean(p?.[f]);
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
  v.descriptions = (p?.descriptions ?? []).map((d) => ({
    label: d.label ?? "",
    content: d.content,
  }));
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
  out.alt_names = v.alt_names
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  out.education = v.education.map((e) => ({
    level: e.level,
    school: str(e.school),
    major: str(e.major),
    from_y: num(e.from_y),
    to_y: num(e.to_y),
    note: str(e.note),
  }));
  out.descriptions = v.descriptions
    .filter((d) => d.content.trim())
    .map((d) => ({ label: str(d.label), content: d.content.trim() }));
  return out;
}

const RELATION_TITLES: Record<RelationType, string> = {
  root: "Thêm Thủy tổ (người đầu tiên của cây)",
  child_of: "Thêm con",
  spouse_of: "Thêm vợ/chồng",
  parent_of: "Thêm cha/mẹ",
  descendant_of: "Thêm cháu/chắt (chưa rõ đời ở giữa)",
  unattached: "Thêm người chưa biết nối vào đâu",
};

export function PersonForm({
  isAdmin,
  person,
  relation,
  anchor,
  spouses = [],
  canLinkMe = false,
  resubmit,
}: {
  isAdmin: boolean;
  person?: PersonOut | null; // có = sửa
  relation?: RelationType;
  anchor?: PersonSummary | null;
  spouses?: PersonSummary[]; // child_of: vợ/chồng của anchor để chọn cha/mẹ còn lại
  canLinkMe?: boolean; // tài khoản chưa gắn hồ sơ nào → cho chọn "Đây là tôi"
  // Sửa & gửi lại đề xuất bị từ chối: giá trị cũ + quan hệ cũ.
  resubmit?: {
    id: string;
    person: Record<string, unknown>;
    relation?: {
      gap?: number | null;
      placeholder_gender?: string | null;
      other_parent_id?: string | null;
    };
    linkMe?: boolean;
    note?: string | null;
  } | null;
}) {
  const router = useRouter();
  const editing = Boolean(person);
  const initial = useMemo(() => initialValues(person), [person]);
  const [v, setV] = useState<Values>(() => {
    if (resubmit)
      return initialValues({
        ...(person ?? {}),
        ...(resubmit.person as Partial<PersonOut>),
      });
    return person?.is_placeholder ? { ...initial, full_name: "" } : initial;
  });
  const fillingPlaceholder = Boolean(person?.is_placeholder);
  const [otherParent, setOtherParent] = useState<string>(
    resubmit?.relation?.other_parent_id ??
      (spouses.length === 1 ? spouses[0].id : ""),
  );
  const [gap, setGap] = useState<number>(resubmit?.relation?.gap ?? 2);
  const [gapGender, setGapGender] = useState<Gender>(
    (resubmit?.relation?.placeholder_gender as Gender) ?? "male",
  );
  const [linkMe, setLinkMe] = useState<boolean>(Boolean(resubmit?.linkMe));
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [done, setDone] = useState<string | null>(null);
  const req = useSubmitRequest(isAdmin, resubmit?.id);

  const set = <K extends keyof Values>(k: K, value: Values[K]) => {
    setV((prev) => ({ ...prev, [k]: value }));
    req.reset();
  };

  const createPayload = () => ({
    person: toPayload(v),
    relation: {
      type: relation,
      person_id: relation === "unattached" ? null : (anchor?.id ?? null),
      other_parent_id:
        relation === "child_of" && otherParent ? otherParent : null,
      ...(relation === "descendant_of"
        ? { gap, placeholder_gender: gapGender }
        : {}),
    },
    ...(canLinkMe && linkMe ? { link_me: true } : {}),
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
  }, [v.full_name, v.birth_y, v.gender, v.death_y, editing, gap, gapGender]);

  // Điền tên cho người chưa rõ tên: dò xem người đó đã có sẵn ở chỗ khác trong cây chưa.
  useEffect(() => {
    if (!fillingPlaceholder || !person || v.full_name.trim().length < 2) return;
    const t = setTimeout(async () => {
      const changes: Record<string, unknown> = {
        full_name: v.full_name.trim(),
      };
      if (v.gender) changes.gender = v.gender;
      if (v.birth_y) changes.birth_y = Number(v.birth_y);
      const { data } = await api.POST("/api/requests/check", {
        body: {
          kind: "person_update",
          payload: { person_id: person.id, changes },
        },
      });
      setCandidates(data?.candidates ?? []);
    }, 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chỉ dò lại khi các trường nhận dạng thay đổi
  }, [v.full_name, v.birth_y, v.gender, fillingPlaceholder]);

  // Người chưa rõ tên chính là người đã có → gộp, giữ hồ sơ có sẵn.
  async function mergeInto(c: Candidate) {
    if (!person) return;
    const res = await req.submit("person_merge", {
      keep_id: c.id,
      remove_id: person.id,
      reason: `Người chưa rõ tên chính là ${c.full_name} đã có trong cây.`,
    });
    if (res) finish(res.status, c.id);
  }

  async function linkExisting(c: Candidate) {
    if (!anchor || !relation) return;
    const relationPayload =
      relation === "child_of"
        ? { type: "parent_child", parent_id: anchor.id, child_id: c.id }
        : relation === "parent_of"
          ? { type: "parent_child", parent_id: c.id, child_id: anchor.id }
          : { type: "union", partner_a_id: anchor.id, partner_b_id: c.id };
    const res = await req.submit("relation_create", {
      relation: relationPayload,
    });
    if (res) finish(res.status, anchor.id);
  }

  // Người "Chưa rõ tên" chính là người đang nhập → điền thông tin vào hồ sơ đó (không tạo mới).
  async function fillPlaceholder(c: Candidate) {
    const changes = Object.fromEntries(
      Object.entries(toPayload(v)).filter(
        ([, val]) => val !== null && !(Array.isArray(val) && val.length === 0),
      ),
    );
    const res = await req.submit("person_update", { person_id: c.id, changes });
    if (res) finish(res.status, c.id);
  }

  // Cháu/chắt mới là anh chị em ruột với con của một người chưa rõ tên đã có → gắn làm con người đó.
  async function attachToPlaceholder(c: Candidate) {
    const res = await req.submit("person_create", {
      ...createPayload(),
      relation: { type: "child_of", person_id: c.id },
    });
    if (res) finish(res.status, res.target_person_id);
  }

  function finish(status: string, personId?: string | null) {
    if (status === "approved" && personId) {
      router.push(`/people/${personId}`);
      router.refresh();
    } else {
      setDone(
        "Đã gửi đề xuất. Ban quản trị sẽ xem xét và bạn sẽ nhận được thông báo khi có kết quả.",
      );
    }
  }

  // Lỗi nhập phát hiện ngay trên trình duyệt (backend vẫn kiểm tra lại).
  const inputErrors = [
    nameError(v.full_name) && `Họ và tên: ${nameError(v.full_name)}`,
    nameError(v.taboo_name) && `Tên húy: ${nameError(v.taboo_name)}`,
    ...v.alt_names
      .split(",")
      .map((n) => nameError(n) && `Tên khác "${n.trim()}": ${nameError(n)}`),
    normalizePhone(v.phone).error &&
      `Điện thoại: ${normalizePhone(v.phone).error}`,
  ].filter(Boolean) as string[];
  const [showErrors, setShowErrors] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (inputErrors.length) {
      setShowErrors(true);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (editing && person) {
      const now = toPayload(v);
      const before = toPayload(initial);
      const changes = Object.fromEntries(
        Object.entries(now).filter(
          ([k, val]) => JSON.stringify(val) !== JSON.stringify(before[k]),
        ),
      );
      if (Object.keys(changes).length === 0) {
        router.push(`/people/${person.id}`);
        return;
      }
      const res = await req.submit("person_update", {
        person_id: person.id,
        changes,
      });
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
          <Link
            href="/me/requests"
            className="font-medium text-son hover:underline"
          >
            Xem các đề xuất của tôi →
          </Link>
          {anchor && (
            <Link
              href={`/people/${anchor.id}`}
              className="font-medium text-son hover:underline"
            >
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
          {anchor && relation !== "unattached" && (
            <>
              {" "}
              của <strong>{anchor.full_name}</strong>
            </>
          )}
          {relation === "child_of" && anchor?.generation
            ? ` — người mới sẽ ở đời ${anchor.generation + 1}.`
            : "."}
          {relation === "descendant_of" && anchor?.generation
            ? ` Người mới sẽ ở đời ${anchor.generation + gap}; ${gap - 1} đời ở giữa được ghi là “Chưa rõ tên” để ai biết thì bổ sung sau.`
            : ""}
          {relation === "unattached" &&
            " Người này sẽ nằm trong “Nhánh chờ nối” cho tới khi ban quản trị biết nối vào đâu. Nếu biết ông/bà, cụ… hãy chọn “cháu/chắt của” thay vì cách này."}
        </Alert>
      )}
      {showErrors && inputErrors.length > 0 && (
        <Alert kind="error">
          <p className="font-semibold">Cần sửa trước khi gửi:</p>
          <ul className="mt-1 list-disc pl-5">
            {inputErrors.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
        </Alert>
      )}
      {!isAdmin && (
        <p className="text-ink-soft">
          Thông tin bạn gửi sẽ được ban quản trị xem xét trước khi cập nhật vào
          gia phả.
        </p>
      )}

      {!editing && relation === "descendant_of" && (
        <Section
          title="Cách mấy đời"
          hint={anchor ? `So với ${anchor.full_name}.` : undefined}
        >
          <Grid>
            <Select
              label="Người mới là"
              value={String(gap)}
              onChange={(x) => {
                setGap(Number(x));
                req.reset();
              }}
            >
              {Object.entries(GAP_LABELS).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </Select>
            <Select
              label="Đời ở giữa (cha/mẹ của người mới) là"
              value={gapGender}
              onChange={(x) => {
                setGapGender(x as Gender);
                req.reset();
              }}
            >
              <option value="male">Con trai — người mới là cháu nội</option>
              <option value="female">Con gái — người mới là cháu ngoại</option>
              <option value="unknown">Chưa rõ</option>
            </Select>
          </Grid>
        </Section>
      )}

      {relation === "child_of" && spouses.length > 0 && (
        <Section title="Cha/mẹ còn lại">
          <select
            value={otherParent}
            onChange={(e) => setOtherParent(e.target.value)}
            className={INPUT}
          >
            <option value="">Không rõ / không ghi</option>
            {spouses.map((s) => (
              <option key={s.id} value={s.id}>
                {s.full_name}
              </option>
            ))}
          </select>
        </Section>
      )}

      <Section id="co-ban" title="Thông tin cơ bản">
        <Grid>
          <div>
            <Input
              label="Họ và tên *"
              value={v.full_name}
              onChange={(x) => set("full_name", x)}
              required
              maxLength={200}
              autoComplete="off"
            />
            <NameHint value={v.full_name} />
          </div>
          <Select
            label="Giới tính *"
            value={v.gender}
            onChange={(x) => set("gender", x)}
            required
          >
            <option value="">— Chọn —</option>
            {Object.entries(GENDER_LABELS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </Select>
          <Input
            label="Tên thường gọi"
            value={v.nickname}
            onChange={(x) => set("nickname", x)}
            maxLength={200}
          />
          <div>
            <Input
              label="Tên húy"
              value={v.taboo_name}
              onChange={(x) => set("taboo_name", x)}
              maxLength={200}
            />
            <NameHint value={v.taboo_name} />
          </div>
          <Input
            label="Tên khác (cách nhau dấu phẩy)"
            value={v.alt_names}
            onChange={(x) => set("alt_names", x)}
          />
          <Select
            label="Con thứ mấy"
            value={v.birth_order}
            onChange={(x) => set("birth_order", x)}
          >
            <option value="">Chưa rõ</option>
            {Array.from({ length: 20 }, (_, i) => (
              <option key={i + 1} value={i + 1}>
                Con thứ {i + 1}
              </option>
            ))}
          </Select>
        </Grid>
      </Section>

      {candidates.length > 0 && (
        <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-4">
          <p className="font-semibold text-amber-950">
            {fillingPlaceholder
              ? "Người này có thể đã có trong cây — nếu đúng, gộp hai hồ sơ thay vì điền tên:"
              : candidates.some((c) => c.placeholder)
                ? "Có người “Chưa rõ tên” có thể chính là người này:"
                : "Có thể người này đã có trong gia phả:"}
          </p>
          <ul className="mt-3 flex flex-col gap-2">
            {candidates.map((c) => (
              <li
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface px-4 py-3"
              >
                <div>
                  <p className="font-medium">
                    {c.full_name}{" "}
                    <span className="text-sm text-ink-soft">
                      {c.birth_y ? `sinh ${c.birth_y}` : ""}{" "}
                      {c.generation ? `· đời ${c.generation}` : ""}
                    </span>
                  </p>
                  <p className="text-sm text-ink-soft">
                    {c.placeholder && c.context
                      ? c.context
                      : c.reasons.join(" · ")}
                  </p>
                </div>
                <div className="flex gap-3">
                  <Link
                    href={`/people/${c.id}`}
                    target="_blank"
                    className="text-sm text-son underline"
                  >
                    Xem hồ sơ
                  </Link>
                  {fillingPlaceholder ? (
                    <button
                      type="button"
                      className="text-sm font-semibold text-son underline"
                      onClick={() => mergeInto(c)}
                    >
                      Đúng là người này — gộp hai hồ sơ
                    </button>
                  ) : c.placeholder && relation === "descendant_of" ? (
                    <button
                      type="button"
                      className="text-sm font-semibold text-son underline"
                      onClick={() => attachToPlaceholder(c)}
                    >
                      Cùng cha/mẹ — gắn làm con người này
                    </button>
                  ) : c.placeholder ? (
                    <button
                      type="button"
                      className="text-sm font-semibold text-son underline"
                      onClick={() => fillPlaceholder(c)}
                    >
                      Đúng là người này — điền thông tin vào
                    </button>
                  ) : (
                    anchor &&
                    relation &&
                    !["root", "unattached", "descendant_of"].includes(
                      relation,
                    ) && (
                      <button
                        type="button"
                        className="text-sm font-semibold text-son underline"
                        onClick={() => linkExisting(c)}
                      >
                        Đúng là người này — chỉ nối quan hệ
                      </button>
                    )
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Section id="ngay-thang" title="Ngày sinh, ngày mất">
        <Grid cols={3}>
          <DayMonthYear
            labels={["Ngày sinh", "Tháng sinh", "Năm sinh"]}
            d={v.birth_d}
            m={v.birth_m}
            y={v.birth_y}
            lunar={v.birth_lunar}
            onChange={(k, x) => set(`birth_${k}`, x)}
          />
        </Grid>
        <div className="flex flex-wrap gap-5">
          <Check
            label="Ngày sinh theo âm lịch"
            checked={v.birth_lunar}
            onChange={(x) => set("birth_lunar", x)}
          />
          <Check
            label="Năm sinh ước chừng"
            checked={v.birth_approx}
            onChange={(x) => set("birth_approx", x)}
          />
          <Check
            label="Còn sống"
            checked={v.is_living}
            onChange={(x) => set("is_living", x)}
          />
        </div>
        {!v.is_living && (
          <>
            <Grid cols={3}>
              <DayMonthYear
                labels={["Ngày mất", "Tháng mất", "Năm mất"]}
                d={v.death_d}
                m={v.death_m}
                y={v.death_y}
                lunar={v.death_lunar}
                minYear={Number(v.birth_y) || undefined}
                onChange={(k, x) => set(`death_${k}`, x)}
              />
            </Grid>
            <div className="flex flex-wrap gap-5">
              <Check
                label="Ngày mất theo âm lịch"
                checked={v.death_lunar}
                onChange={(x) => set("death_lunar", x)}
              />
              <Check
                label="Năm mất ước chừng"
                checked={v.death_approx}
                onChange={(x) => set("death_approx", x)}
              />
            </div>
            <Grid cols={3}>
              <NumberSelect
                label="Ngày giỗ (âm lịch)"
                value={v.memorial_lunar_d}
                max={30}
                prefix="Mùng "
                onChange={(x) => set("memorial_lunar_d", x)}
              />
              <NumberSelect
                label="Tháng giỗ (âm lịch)"
                value={v.memorial_lunar_m}
                max={12}
                prefix="Tháng "
                onChange={(x) => set("memorial_lunar_m", x)}
              />
            </Grid>
            <p className="text-sm text-ink-soft">
              Để trống ngày giỗ thì hệ thống tự tính từ ngày mất (nếu đã có
              ngày, tháng, năm mất).
            </p>
          </>
        )}
      </Section>

      <Section id="noi-chon" title="Nơi chốn & nghề nghiệp">
        <Grid>
          <PlaceInput
            label="Nơi sinh"
            value={v.birth_place}
            onChange={(x) => set("birth_place", x)}
          />
          <PlaceInput
            label="Quê quán"
            value={v.hometown}
            onChange={(x) => set("hometown", x)}
          />
          <PlaceInput
            label="Nơi ở hiện tại"
            value={v.residence}
            onChange={(x) => set("residence", x)}
          />
          <PlaceInput
            label="Nơi an táng"
            value={v.burial_place}
            onChange={(x) => set("burial_place", x)}
          />
          <SuggestInput
            field="occupation"
            label="Nghề nghiệp"
            value={v.occupation}
            onChange={(x) => set("occupation", x)}
            maxLength={200}
          />
        </Grid>
      </Section>

      <Section
        id="lien-lac"
        title="Liên lạc"
        hint="Chỉ thành viên đã được duyệt mới xem được."
      >
        <Grid>
          <div>
            <Input
              label="Điện thoại"
              type="tel"
              inputMode="tel"
              value={v.phone}
              onChange={(x) => set("phone", x)}
              maxLength={50}
              placeholder="0912 345 678"
            />
            <PhoneHint value={v.phone} />
          </div>
          <Input
            label="Email"
            type="email"
            value={v.email}
            onChange={(x) => set("email", x)}
            maxLength={320}
          />
          <Input
            label="Địa chỉ"
            value={v.address}
            onChange={(x) => set("address", x)}
            maxLength={500}
          />
        </Grid>
      </Section>

      <Section id="hoc-van" title="Học vấn">
        {v.education.map((e, i) => (
          <div
            key={i}
            className="grid gap-3 rounded-lg border border-line bg-paper p-3 sm:grid-cols-12 sm:items-end"
          >
            <div className="sm:col-span-3">
              <Select
                label="Bậc học"
                value={e.level}
                onChange={(x) =>
                  set(
                    "education",
                    v.education.map((it, j) =>
                      j === i ? { ...it, level: x as EducationLevel } : it,
                    ),
                  )
                }
              >
                {Object.entries(EDUCATION_LABELS).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </Select>
            </div>
            <div className="sm:col-span-5">
              <SuggestInput
                field="school"
                label="Trường"
                value={e.school}
                onChange={(x) =>
                  set(
                    "education",
                    v.education.map((it, j) =>
                      j === i ? { ...it, school: x } : it,
                    ),
                  )
                }
              />
            </div>
            <div className="sm:col-span-4">
              <SuggestInput
                field="major"
                label="Chuyên ngành"
                value={e.major}
                onChange={(x) =>
                  set(
                    "education",
                    v.education.map((it, j) =>
                      j === i ? { ...it, major: x } : it,
                    ),
                  )
                }
              />
            </div>
            <div className="sm:col-span-2">
              <Input
                label="Từ năm"
                type="number"
                value={e.from_y}
                onChange={(x) =>
                  set(
                    "education",
                    v.education.map((it, j) =>
                      j === i ? { ...it, from_y: x } : it,
                    ),
                  )
                }
              />
            </div>
            <div className="sm:col-span-2">
              <Input
                label="Đến năm"
                type="number"
                value={e.to_y}
                onChange={(x) =>
                  set(
                    "education",
                    v.education.map((it, j) =>
                      j === i ? { ...it, to_y: x } : it,
                    ),
                  )
                }
              />
            </div>
            <div className="sm:col-span-6">
              <Input
                label="Ghi chú"
                value={e.note}
                onChange={(x) =>
                  set(
                    "education",
                    v.education.map((it, j) =>
                      j === i ? { ...it, note: x } : it,
                    ),
                  )
                }
              />
            </div>
            <button
              type="button"
              className="h-12 justify-self-start text-sm text-son hover:underline sm:col-span-2 sm:justify-self-end"
              onClick={() =>
                set(
                  "education",
                  v.education.filter((_, j) => j !== i),
                )
              }
            >
              Xoá dòng
            </button>
          </div>
        ))}
        <Button
          type="button"
          variant="secondary"
          onClick={() =>
            set("education", [
              ...v.education,
              {
                level: "bachelor",
                school: "",
                major: "",
                from_y: "",
                to_y: "",
                note: "",
              },
            ])
          }
        >
          + Thêm dòng học vấn
        </Button>
      </Section>

      <Section
        id="mo-ta"
        title="Các dòng mô tả"
        hint="Ví dụ: Công tác — Giáo viên trường X 1980–2010; Thành tích — Huân chương Lao động."
      >
        {v.descriptions.map((d, i) => (
          <div
            key={i}
            className="grid gap-3 rounded-lg border border-line bg-paper p-3 sm:grid-cols-[180px_1fr_auto]"
          >
            <Input
              label="Nhãn (tuỳ chọn)"
              value={d.label}
              maxLength={100}
              onChange={(x) =>
                set(
                  "descriptions",
                  v.descriptions.map((it, j) =>
                    j === i ? { ...it, label: x } : it,
                  ),
                )
              }
            />
            <Input
              label="Nội dung"
              value={d.content}
              maxLength={2000}
              onChange={(x) =>
                set(
                  "descriptions",
                  v.descriptions.map((it, j) =>
                    j === i ? { ...it, content: x } : it,
                  ),
                )
              }
            />
            <div className="flex items-end gap-2 pb-3">
              <button
                type="button"
                disabled={i === 0}
                className="text-sm disabled:opacity-30"
                aria-label="Lên"
                onClick={() =>
                  set("descriptions", swap(v.descriptions, i, i - 1))
                }
              >
                ▲
              </button>
              <button
                type="button"
                disabled={i === v.descriptions.length - 1}
                className="text-sm disabled:opacity-30"
                aria-label="Xuống"
                onClick={() =>
                  set("descriptions", swap(v.descriptions, i, i + 1))
                }
              >
                ▼
              </button>
              <button
                type="button"
                className="text-sm text-son hover:underline"
                onClick={() =>
                  set(
                    "descriptions",
                    v.descriptions.filter((_, j) => j !== i),
                  )
                }
              >
                Xoá
              </button>
            </div>
          </div>
        ))}
        <Button
          type="button"
          variant="secondary"
          onClick={() =>
            set("descriptions", [...v.descriptions, { label: "", content: "" }])
          }
        >
          + Thêm dòng mô tả
        </Button>
      </Section>

      <Section id="tieu-su" title="Tiểu sử">
        <textarea
          className={`${INPUT} min-h-40`}
          value={v.bio_md}
          maxLength={20000}
          onChange={(e) => set("bio_md", e.target.value)}
          placeholder="Viết về cuộc đời, công lao, kỷ niệm… (hỗ trợ định dạng Markdown đơn giản)"
        />
      </Section>

      {!editing && canLinkMe && (
        <div className="rounded-xl border border-line bg-paper p-4">
          <Check
            label="Đây là tôi — duyệt xong thì gắn hồ sơ này vào tài khoản của tôi"
            checked={linkMe}
            onChange={setLinkMe}
          />
        </div>
      )}

      {req.panel}

      <div className="flex flex-wrap gap-3">
        <Button
          type="submit"
          disabled={req.pending || (req.conflict !== null && !req.ready)}
        >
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

const INPUT =
  "w-full rounded-lg border border-line bg-surface px-4 py-3 text-base focus:border-bronze focus:outline-none";

function Section({
  title,
  hint,
  id,
  children,
}: {
  title: string;
  hint?: string;
  id?: string;
  children: ReactNode;
}) {
  return (
    <fieldset
      id={id}
      className="flex scroll-mt-24 flex-col gap-4 rounded-2xl border border-line bg-surface p-5"
    >
      <legend className="px-2 tracking-tight text-lg font-bold text-ink">
        {title}
      </legend>
      {hint && <p className="-mt-2 text-sm text-ink-soft">{hint}</p>}
      {children}
    </fieldset>
  );
}

function Grid({ cols = 2, children }: { cols?: 2 | 3; children: ReactNode }) {
  return (
    <div
      className={`grid gap-4 ${cols === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}
    >
      {children}
    </div>
  );
}

function Input({
  label,
  onChange,
  ...props
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange"> & {
  label: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="font-medium">{label}</span>
      <input
        className={INPUT}
        onChange={(e) => onChange(e.target.value)}
        {...props}
      />
    </label>
  );
}

function Select({
  label,
  onChange,
  children,
  ...props
}: Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "onChange"> & {
  label: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="font-medium">{label}</span>
      <select
        className={INPUT}
        onChange={(e) => onChange(e.target.value)}
        {...props}
      >
        {children}
      </select>
    </label>
  );
}

function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2">
      <input
        type="checkbox"
        className="size-5 accent-son"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}

/** Dưới ô tên: báo lỗi, hoặc cho biết tên sẽ được lưu thế nào nếu khác cách gõ. */
function NameHint({ value }: { value: string }) {
  const err = nameError(value);
  if (err) return <p className="mt-1 text-sm text-danger">{err}</p>;
  const out = titleName(value);
  if (!out || out === value) return null;
  return (
    <p className="mt-1 text-sm text-ink-soft">
      Sẽ lưu là: <strong className="text-ink">{out}</strong>
    </p>
  );
}

function PhoneHint({ value }: { value: string }) {
  const r = normalizePhone(value);
  if (r.error) return <p className="mt-1 text-sm text-danger">{r.error}</p>;
  if (!r.value || r.value === value) return null;
  return (
    <p className="mt-1 text-sm text-ink-soft">
      Sẽ lưu là: <strong className="text-ink">{r.value}</strong>
    </p>
  );
}

function NumberSelect({
  label,
  value,
  max,
  prefix = "",
  onChange,
}: {
  label: string;
  value: string;
  max: number;
  prefix?: string;
  onChange: (v: string) => void;
}) {
  return (
    <Select label={label} value={value} onChange={onChange}>
      <option value="">Chưa rõ</option>
      {Array.from({ length: max }, (_, i) => (
        <option key={i + 1} value={i + 1}>
          {prefix}
          {i + 1}
        </option>
      ))}
    </Select>
  );
}

/** Ngày và tháng là ô chọn (số ngày theo tháng, âm lịch tối đa 30); năm là ô số không vượt năm nay. */
function DayMonthYear({
  labels,
  d,
  m,
  y,
  lunar,
  minYear,
  onChange,
}: {
  labels: [string, string, string];
  d: string;
  m: string;
  y: string;
  lunar: boolean;
  minYear?: number;
  onChange: (k: "d" | "m" | "y", v: string) => void;
}) {
  const days = maxDay(Number(m) || null, Number(y) || null, lunar);
  const thisYear = new Date().getFullYear();
  return (
    <>
      <NumberSelect
        label={labels[0]}
        value={Number(d) > days ? "" : d}
        max={days}
        onChange={(x) => onChange("d", x)}
      />
      <NumberSelect
        label={labels[1]}
        value={m}
        max={12}
        prefix="Tháng "
        onChange={(x) => onChange("m", x)}
      />
      <Input
        label={labels[2]}
        type="number"
        inputMode="numeric"
        min={minYear ?? 1000}
        max={thisYear}
        value={y}
        onChange={(x) => onChange("y", x)}
        placeholder="Ví dụ 1950"
      />
    </>
  );
}

/** Nơi chốn: chọn tỉnh/thành (34 tỉnh mới, nước ngoài, hoặc tên cũ/khác) + ô chi tiết xã, thôn. */
function PlaceInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const parsed = parsePlace(value);
  const [other, setOther] = useState(() => Boolean(value) && !parsed.province);
  const province = other ? "__other" : parsed.province;
  return (
    <div className="flex flex-col gap-1.5">
      <span className="font-medium">{label}</span>
      <div className="grid gap-2 sm:grid-cols-[minmax(0,11rem)_1fr]">
        <select
          className={INPUT}
          aria-label={`${label}: tỉnh/thành`}
          value={province}
          onChange={(e) => {
            const p = e.target.value;
            setOther(p === "__other");
            onChange(
              p === "__other"
                ? parsed.detail
                : composePlace({ province: p, detail: parsed.detail }),
            );
          }}
        >
          <option value="">Tỉnh/thành</option>
          {PROVINCES.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
          <option value={ABROAD}>{ABROAD}</option>
          <option value="__other">Tên cũ / khác…</option>
        </select>
        <input
          className={INPUT}
          aria-label={`${label}: chi tiết`}
          value={parsed.detail}
          maxLength={250}
          placeholder={
            other
              ? "Ví dụ: Tỉnh Hải Dương (cũ)"
              : province === ABROAD
                ? "Thành phố, quốc gia"
                : "Xã/phường, thôn/xóm"
          }
          onChange={(e) =>
            onChange(
              other
                ? e.target.value
                : composePlace({
                    province: parsed.province,
                    detail: e.target.value,
                  }),
            )
          }
        />
      </div>
    </div>
  );
}

const suggestCache = new Map<string, Promise<string[]>>();

/** Ô gõ tự do có gợi ý từ các giá trị đã có trong gia phả. */
function SuggestInput({
  field,
  ...props
}: {
  field: "occupation" | "school" | "major";
  label: string;
  value: string;
  onChange: (v: string) => void;
  maxLength?: number;
}) {
  const [items, setItems] = useState<string[]>([]);
  const id = `suggest-${field}`;
  useEffect(() => {
    let alive = true;
    if (!suggestCache.has(field)) {
      suggestCache.set(
        field,
        api
          .GET("/api/people/suggestions", { params: { query: { field } } })
          .then((r) => r.data ?? []),
      );
    }
    suggestCache.get(field)!.then((x) => alive && setItems(x));
    return () => {
      alive = false;
    };
  }, [field]);
  return (
    <>
      <Input {...props} list={id} autoComplete="off" />
      <datalist id={id}>
        {items.map((x) => (
          <option key={x} value={x} />
        ))}
      </datalist>
    </>
  );
}
