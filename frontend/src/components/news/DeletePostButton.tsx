"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";

export function DeletePostButton({ id, title }: { id: string; title: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="flex flex-col items-start gap-1">
      <button
        type="button"
        className="press rounded-full border border-line px-5 py-2.5 font-semibold text-danger hover:bg-paper-dark"
        onClick={async () => {
          if (!confirm(`Xoá bản tin “${title}”?`)) return;
          const { error } = await api.DELETE("/api/admin/posts/{post_id}", { params: { path: { post_id: id } } });
          if (error) return setError(errorMessage(error));
          router.push("/news");
          router.refresh();
        }}
      >
        Xoá
      </button>
      {error && <span className="text-sm text-danger">{error}</span>}
    </span>
  );
}
