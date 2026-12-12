import { ClanForm } from "@/components/admin/ClanForm";
import { serverApi } from "@/lib/api/server";

export default async function ClanSettingsPage() {
  const api = await serverApi();
  const { data: clan } = await api.GET("/api/clan");
  return (
    <div className="mx-auto w-full max-w-3xl">
      <ClanForm
        initial={{
          name: clan?.name ?? "",
          tagline: clan?.tagline ?? "",
          intro_md: clan?.intro_md ?? "",
          ancestral_hall_address: clan?.ancestral_hall_address ?? "",
          origin_place: clan?.origin_place ?? "",
          ancestor_memorial: clan?.ancestor_memorial ?? "",
          contact_name: clan?.contact_name ?? "",
          contact_phone: clan?.contact_phone ?? "",
        }}
      />
    </div>
  );
}
