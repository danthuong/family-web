"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";

type Action = "approve" | "reject" | "suspend";

const LABELS: Record<Action, { button: string; confirm: string; notePlaceholder: string }> = {
  approve: {
    button: "Duyệt",
    confirm: "Xác nhận duyệt",
    notePlaceholder: "Ghi chú cho các admin khác (tuỳ chọn), ví dụ: đã gọi điện xác minh",
  },
  reject: {
    button: "Từ chối",
    confirm: "Xác nhận từ chối",
    notePlaceholder: "Lý do (sẽ gửi kèm email cho người đăng ký)",
  },
  suspend: {
    button: "Khoá tài khoản",
    confirm: "Xác nhận khoá",
    notePlaceholder: "Lý do khoá (chỉ admin thấy)",
  },
};

export function UserActions({
  userId,
  actions,
  approveLabel,
}: {
  userId: string;
  actions: Action[];
  approveLabel?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState<Action | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(action: Action) {
    setPending(true);
    setError(null);
    const path = `/api/admin/users/{user_id}/${action}` as const;
    const { error } = await api.POST(path, {
      params: { path: { user_id: userId } },
      body: { note: note.trim() || null },
    });
    setPending(false);
    if (error) {
      setError(errorMessage(error));
      return;
    }
    setOpen(null);
    setNote("");
    router.refresh();
  }

  if (open) {
    const l = LABELS[open];
    return (
      <div className="flex w-full flex-col gap-3 rounded-lg border border-line bg-paper p-3">
        {error && <Alert kind="error">{error}</Alert>}
        <textarea
          className="min-h-20 w-full rounded-lg border border-line bg-surface px-3 py-2"
          placeholder={l.notePlaceholder}
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <div className="flex gap-2">
          <Button variant={open === "approve" ? "primary" : "secondary"} disabled={pending} onClick={() => submit(open)}>
            {pending ? "Đang xử lý…" : l.confirm}
          </Button>
          <Button variant="ghost" disabled={pending} onClick={() => setOpen(null)}>
            Huỷ
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      {actions.map((a) => (
        <Button key={a} variant={a === "approve" ? "primary" : "secondary"} onClick={() => setOpen(a)}>
          {a === "approve" && approveLabel ? approveLabel : LABELS[a].button}
        </Button>
      ))}
    </div>
  );
}
