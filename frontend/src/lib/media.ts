import type { components } from "@/lib/api/schema";

export type MediaOut = components["schemas"]["MediaOut"];

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
export const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif";
export const ANY_ACCEPT = `${IMAGE_ACCEPT},application/pdf`;

export function thumbUrl(id: string) {
  return `/api/media/${id}/thumb`;
}
export function fileUrl(id: string, download = false) {
  return `/api/media/${id}/file${download ? "?download=true" : ""}`;
}

export function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}
