import { ClanForm } from "@/components/admin/ClanForm";
import { serverApi } from "@/lib/api/server";

export default async function ClanSettingsPage() {
  const api = await serverApi();
  const { data: clan } = await api.GET("/api/clan");
  return (
    <div className="mx-auto w-full max-w-3xl">
      <ClanForm initial={{ name: clan?.name ?? "", intro_md: clan?.intro_md ?? "", ancestral_hall_address: clan?.ancestral_hall_address ?? "" }} />
    </div>
  );
}
