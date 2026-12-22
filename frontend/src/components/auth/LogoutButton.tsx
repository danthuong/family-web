"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/Button";
import { logout as signOut } from "@/lib/push";

export function LogoutButton({ variant = "ghost" }: { variant?: "ghost" | "secondary" }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function logout() {
    setPending(true);
    await signOut();
    router.replace("/login");
    router.refresh();
  }

  return (
    <Button variant={variant} onClick={logout} disabled={pending}>
      Đăng xuất
    </Button>
  );
}
