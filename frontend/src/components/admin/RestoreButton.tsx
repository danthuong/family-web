"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";

export function RestoreButton({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        variant="secondary"
        disabled={pending}
        onClick={async () => {
          if (!confirm(`Khôi phục hồ sơ ${name}?`)) return;
          setPending(true);
          const { data, error } = await api.POST("/api/admin/people/{person_id}/restore", { params: { path: { person_id: id } } });
          setPending(false);
          if (!data) setError(errorMessage(error));
          else router.push(`/people/${id}`);
        }}
      >
        Khôi phục
      </Button>
      {error && <p className="text-sm text-son">{error}</p>}
    </div>
  );
}
