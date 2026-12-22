"use client";

import { useState } from "react";

import { Alert } from "@/components/ui/Alert";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import type { components } from "@/lib/api/schema";

type ReactionsOut = components["schemas"]["ReactionsOut"];
type Kind = components["schemas"]["ReactionKind"];
type Reactor = components["schemas"]["ReactorOut"];

const KINDS: Record<Kind, { icon: string; label: string }> = {
  like: { icon: "👍", label: "Thích" },
  love: { icon: "❤️", label: "Thương" },
  respect: { icon: "🙏", label: "Kính trọng" },
  congrats: { icon: "🎉", label: "Chúc mừng" },
  sad: { icon: "😢", label: "Chia buồn" },
};

export function Reactions({ postId, initial }: { postId: string; initial: ReactionsOut }) {
  const [data, setData] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [people, setPeople] = useState<Reactor[] | null>(null);

  const total = Object.values(data.counts).reduce((a, b) => a + (b ?? 0), 0);
  const path = { params: { path: { post_id: postId } } };

  async function pick(kind: Kind) {
    setBusy(true);
    setError("");
    const res =
      data.mine === kind
        ? await api.DELETE("/api/posts/{post_id}/reaction", path)
        : await api.PUT("/api/posts/{post_id}/reaction", { ...path, body: { kind } });
    if (res.data) {
      setData(res.data);
      setPeople(null);
    } else {
      setError(errorMessage(res.error));
    }
    setBusy(false);
  }

  async function togglePeople() {
    if (people) return setPeople(null);
    const res = await api.GET("/api/posts/{post_id}/reactions", path);
    if (res.data) setPeople(res.data);
    else setError(errorMessage(res.error));
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Bày tỏ cảm xúc">
        {data.allowed.map((kind) => {
          const mine = data.mine === kind;
          const count = data.counts[kind] ?? 0;
          return (
            <button
              key={kind}
              type="button"
              onClick={() => pick(kind)}
              disabled={busy}
              aria-pressed={mine}
              className={`press inline-flex min-h-11 items-center gap-2 rounded-full border px-4 font-semibold transition-colors ${
                mine ? "border-son bg-son/10 text-son" : "border-line bg-surface hover:bg-paper-dark"
              }`}
            >
              <span aria-hidden className="text-xl leading-none">
                {KINDS[kind].icon}
              </span>
              {KINDS[kind].label}
              {count > 0 && <span className="tabular-nums">{count}</span>}
            </button>
          );
        })}
      </div>
      {total > 0 && (
        <button
          type="button"
          onClick={togglePeople}
          aria-expanded={people !== null}
          className="self-start text-ink-soft underline-offset-4 hover:text-ink hover:underline"
        >
          {people ? "Ẩn danh sách" : `Xem ${total} người đã bày tỏ`}
        </button>
      )}
      {people && (
        <ul className="flex flex-wrap gap-x-5 gap-y-2 rounded-2xl bg-paper-dark px-5 py-4">
          {people.map((p, i) => (
            <li key={i}>
              <span aria-hidden>{KINDS[p.kind].icon}</span>
              <span className="sr-only">{KINDS[p.kind].label}:</span> {p.name}
            </li>
          ))}
        </ul>
      )}
      {error && <Alert kind="error">{error}</Alert>}
    </div>
  );
}
