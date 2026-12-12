"use client";

import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/Button";
import { api } from "@/lib/api/client";

export function MarkAllRead() {
  const router = useRouter();
  return (
    <Button
      variant="secondary"
      onClick={async () => {
        await api.POST("/api/notifications/read-all");
        router.refresh();
      }}
    >
      Đánh dấu đã đọc hết
    </Button>
  );
}
