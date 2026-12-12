"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { api } from "@/lib/api/client";

export function LogoutButton({ variant = "ghost" }: { variant?: "ghost" | "secondary" }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function logout() {
    setPending(true);
    await api.POST("/api/auth/logout");
    router.replace("/login");
    router.refresh();
  }

  return (
    <Button variant={variant} onClick={logout} disabled={pending}>
      Đăng xuất
    </Button>
  );
}
