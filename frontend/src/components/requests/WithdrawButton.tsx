"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";

export function WithdrawButton({ id }: { id: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <Button
        variant="secondary"
        disabled={pending}
        onClick={async () => {
          if (!confirm("Rút lại đề xuất này?")) return;
          setPending(true);
          const { error } = await api.POST("/api/requests/{request_id}/withdraw", { params: { path: { request_id: id } } });
          setPending(false);
          if (error) setError(errorMessage(error));
          else router.refresh();
        }}
      >
        Rút lại đề xuất
      </Button>
      {error && <p className="text-sm text-son">{error}</p>}
    </div>
  );
}
