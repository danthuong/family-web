import type { Metadata } from "next";
import { Source_Serif_4 } from "next/font/google";
import Link from "next/link";
import { notFound } from "next/navigation";
import ReactMarkdown from "react-markdown";

import { Chart } from "@/components/phaky/Chart";
import { Cover } from "@/components/phaky/Cover";
import { PrintButton } from "@/components/tree/PrintButton";
import { Alert } from "@/components/ui/Alert";
import { errorMessage } from "@/lib/api/errors";
import { serverApi } from "@/lib/api/server";
import { clanDisplayName } from "@/lib/clan";
import { EDUCATION_LABELS } from "@/lib/person";
import { buildBook, lifeText, nameIndex, nameText, ordinalWord, years, type BookPerson, type Entry } from "@/lib/phaky";
import { getClan } from "@/lib/session";

export const metadata: Metadata = { title: "In gia phả" };

const serif = Source_Serif_4({ subsets: ["vietnamese", "latin"], variable: "--font-phaky" });

const UUID = /^[0-9a-f-]{36}$/i;
const ALL = 30;
const CHOICES = [3, 5, 7, 10];

/** Cuốn gia phả để in: bìa, phả ký, phả đồ, phả hệ theo từng đời, bảng tra tên. */
export default async function TreePrintPage({ searchParams }: PageProps<"/tree/print">) {
  const sp = await searchParams;
  const root = typeof sp.root === "string" && UUID.test(sp.root) ? sp.root : undefined;
  const limit = CHOICES.find((d) => String(d) === sp.gens) ?? ALL;
  const api = await serverApi();
  const [{ data: book, error, response }, { data: clan }] = await Promise.all([
    api.GET("/api/tree/book", { params: { query: { root, generations: limit } } }),
    getClan(),
  ]);
  if (response.status === 404) notFound();

  const gens = book ? buildBook(book) : [];
  const head = gens[0]?.entries[0].person;
  const people = gens.flatMap((g) => g.entries);
  const total = people.length + new Set(people.flatMap((e) => e.spouses.map((s) => s.person.id))).size;
  const clanName = clanDisplayName(clan?.name);
  const whole = !head || head.id === clan?.founder_id;
  const [d, m, y] = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "numeric", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" })
    .format(new Date())
    .split("/");
  const index = nameIndex(gens);
  const facts: [string, string | null | undefined][] = [
    [whole ? "Thủy tổ" : "Đứng đầu nhánh", head && `${head.full_name}${years(head) ? ` (${years(head)})` : ""}`],
    ["Quê gốc", clan?.origin_place],
    ["Nhà thờ họ", clan?.ancestral_hall_address],
    ["Giỗ tổ", clan?.ancestor_memorial],
    ["Phạm vi cuốn này", gens.length ? `Từ đời ${gens[0].number} đến đời ${gens.at(-1)!.number}, ${total} người (gồm cả dâu, rể)` : null],
  ];

  return (
    <div className={`${serif.variable} phaky`}>
      <div className="flex flex-col gap-5 pb-8 print:hidden">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-4xl font-extrabold tracking-[-0.03em] sm:text-5xl">In gia phả</h1>
            <p className="mt-2 max-w-2xl text-ink-soft">
              Bấm In rồi chọn máy in, hoặc chọn “Lưu dưới dạng PDF” để gửi qua Zalo. Khổ giấy A4. Nếu mép trang có ngày giờ và địa chỉ web, hãy bỏ chọn
              “Đầu trang và chân trang” trong hộp thoại in.
            </p>
          </div>
          {gens.length > 0 && <PrintButton />}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 font-medium">Số đời:</span>
          {[...CHOICES, ALL].map((n) => (
            <Link
              key={n}
              href={`/tree/print?${new URLSearchParams({ ...(root ? { root } : {}), ...(n === ALL ? {} : { gens: String(n) }) })}`}
              aria-current={n === limit ? "page" : undefined}
              className={`rounded-full px-4 py-1.5 font-medium ${n === limit ? "bg-son text-on-son" : "border border-line hover:bg-paper-dark"}`}
            >
              {n === ALL ? "Tất cả" : n}
            </Link>
          ))}
        </div>
        {error ? <Alert kind="error">{errorMessage(error)}</Alert> : !head && <p className="text-lg text-ink-soft">Cây gia phả chưa có ai.</p>}
      </div>

      {head && (
        <article className="phaky-book">
          <Cover
            clan={clanName}
            branch={whole ? null : `Nhánh ${head.full_name}, đời thứ ${ordinalWord(gens[0].number)}`}
            origin={clan?.origin_place ?? null}
            summary={`${gens.length} đời, ${total} người`}
            date={`Lập ngày ${d} tháng ${m} năm ${y}`}
          />

          <section className="phaky-page">
            <h2>Phả ký</h2>
            {clan?.intro_md && (
              <div className="phaky-prose">
                <ReactMarkdown skipHtml>{clan.intro_md}</ReactMarkdown>
              </div>
            )}
            <dl className="phaky-facts">
              {facts.map(([label, value]) =>
                value ? (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ) : null,
              )}
            </dl>
            <h3>Cách đọc</h3>
            <ul className="phaky-notes">
              <li>Phả hệ chép theo từng đời. Mỗi người mang một số: 3.2 là người thứ hai của đời thứ ba.</li>
              <li>Con ghi theo thứ tự anh chị trước, em sau. Người có nhiều vợ hoặc chồng thì ghi rõ con với ai.</li>
              <li>Tuổi hưởng thọ, hưởng dương là tuổi ta, tính cả năm sinh. Ngày giỗ theo âm lịch.</li>
              <li>Người còn sống chỉ ghi tên và năm sinh.</li>
            </ul>
          </section>

          {gens.length > 1 && <Chart gens={gens} clan={clanName} />}

          <section className="phaky-page">
            <h2>Phả hệ</h2>
            {gens.map((g) => (
              <div key={g.number}>
                <h3 className="phaky-gen">
                  <span>Đời thứ {ordinalWord(g.number)}</span>
                  <small>{g.entries.length} người</small>
                </h3>
                {g.entries.map((e) => (
                  <PersonEntry key={e.person.id} e={e} />
                ))}
              </div>
            ))}
          </section>

          {index.length > 12 && (
            <section className="phaky-page">
              <h2>Bảng tra tên</h2>
              <p className="phaky-lead">Xếp theo tên. Số bên phải là số của người đó, hoặc của vợ hay chồng, trong phần phả hệ.</p>
              <ul className="phaky-index">
                {index.map((r, i) => (
                  <li key={i}>
                    <span>
                      {r.name} {r.note && <small>{r.note}</small>}
                    </span>
                    <b>{r.code}</b>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </article>
      )}
    </div>
  );
}

const displayName = (p: BookPerson) => (p.is_placeholder ? "Chưa rõ tên" : p.full_name);

function PersonEntry({ e }: { e: Entry }) {
  const p = e.person;
  const names = nameText(p);
  const life = lifeText(p);
  const count = e.children.reduce((n, c) => n + c.entries.length, 0);
  return (
    <div className="phaky-entry">
      <span className="phaky-code">{e.code}</span>
      <div>
        <p className="phaky-name">
          {displayName(p)}
          {names && <span>, {names}</span>}
        </p>
        {e.parent && (
          <p>
            {e.relation} của {displayName(e.parent.person)} ({e.parent.code})
            {e.otherParent && !e.otherParent.is_placeholder ? ` và ${e.otherParent.full_name}` : ""}.
          </p>
        )}
        {life && <p>{life}</p>}
        <Details p={p} />
        {e.spouses.map((s) => (
          <div key={s.person.id} className="phaky-spouse">
            <p>
              <b>{s.label}:</b> <strong>{displayName(s.person)}</strong>
              {nameText(s.person) && `, ${nameText(s.person)}`}. {lifeText(s.person)}
            </p>
            <Details p={s.person} />
          </div>
        ))}
        {count > 0 && (
          <div className="phaky-children">
            <b>{count > 1 ? `Sinh ${count} người con:` : "Sinh một người con:"}</b>
            {e.children.map((c, i) => (
              <p key={c.mother?.id ?? i}>
                {e.spouses.length > 1 && (c.mother ? `Với ${displayName(c.mother)}: ` : "Chưa rõ con với ai: ")}
                {c.entries.map((k, n) => (
                  <span key={k.code}>
                    {n > 0 && "; "}
                    <span className="phaky-ref">{k.code}</span> {displayName(k.person)}
                  </span>
                ))}
                .
              </p>
            ))}
          </div>
        )}
        {e.hiddenChildren > 0 && <p className="phaky-more">Còn {e.hiddenChildren} người con ở đời sau, chưa chép trong cuốn này.</p>}
      </div>
    </div>
  );
}

/** Quê quán, nghề nghiệp, học vấn, hành trạng (chỉ có với người đã mất). */
function Details({ p }: { p: BookPerson }) {
  const edu = (p.education ?? []).map((x) => [EDUCATION_LABELS[x.level], x.major, x.school].filter(Boolean).join(", ")).join("; ");
  const line = [p.hometown && `Quê quán: ${p.hometown}.`, p.occupation && `Nghề nghiệp: ${p.occupation}.`, edu && `Học vấn: ${edu}.`].filter(Boolean).join(" ");
  return (
    <>
      {line && <p>{line}</p>}
      {(p.descriptions ?? []).map((x, i) => (
        <p key={i}>
          {x.label ? `${x.label}: ` : ""}
          {x.content}
        </p>
      ))}
      {p.bio_md && (
        <div className="phaky-prose">
          <ReactMarkdown skipHtml>{p.bio_md}</ReactMarkdown>
        </div>
      )}
    </>
  );
}
