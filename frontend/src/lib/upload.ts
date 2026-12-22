"use client";

import { api } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { CSRF_HEADER } from "@/lib/constants";
import { IDEMPOTENCY_HEADER, newIdempotencyKey } from "@/lib/idempotency";
import { MAX_UPLOAD_BYTES, type MediaOut } from "@/lib/media";

const RESIZE_PX = 2560;
/** Chờ máy chủ xử lý ảnh: bình thường 1–2 giây; quá thời gian này thì báo lỗi. */
const PROCESS_TIMEOUT_MS = 180_000;

/**
 * Thu nhỏ ảnh ngay trên máy (ảnh điện thoại 10–20MB → ~1MB), đổi HEIC/PNG lớn sang JPEG.
 * Máy chủ vẫn kiểm tra và mã hoá lại lần nữa, nên đây chỉ là để tải lên nhanh hơn.
 */
async function shrink(file: File): Promise<Blob> {
  if (file.type === "application/pdf" || file.type === "image/gif") return file;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return file; // trình duyệt không đọc được (vd. HEIC trên Chrome) → gửi nguyên, máy chủ sẽ báo
  }
  const scale = Math.min(1, RESIZE_PX / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && file.size < 2 * 1024 * 1024 && file.type !== "image/heic") {
    bitmap.close();
    return file;
  }
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.9));
  return blob ?? file;
}

export class UploadError extends Error {}

/** Mất mạng thoáng qua thì trả null để hỏi lại; gọi finalize nhiều lần cũng chỉ xử lý một lần. */
function askProcessed(id: string, started: boolean) {
  const params = { path: { media_id: id } };
  return started
    ? api.GET("/api/media/{media_id}/upload", { params }).catch(() => null)
    : api.POST("/api/media/{media_id}/finalize", { params }).catch(() => null);
}

/** Báo máy chủ đã gửi xong, rồi hỏi định kỳ tới khi ảnh được kiểm tra và mã hoá lại. */
async function waitProcessed(id: string): Promise<MediaOut> {
  const deadline = Date.now() + PROCESS_TIMEOUT_MS;
  let delay = 400;
  let started = false;
  while (Date.now() < deadline) {
    const res = await askProcessed(id, started);
    if (res && !res.data && res.response.status < 500) {
      throw new UploadError(errorMessage(res.error, "Không tải lên được."));
    }
    if (res?.data) {
      const { state, media, error } = res.data;
      if (state === "ready" && media) return media;
      if (state === "failed") throw new UploadError(error ?? "File không hợp lệ.");
      started = state === "processing";
    }
    await new Promise((r) => setTimeout(r, delay));
    delay = Math.min(delay * 1.4, 3000);
  }
  throw new UploadError("Máy chủ đang bận, chưa xử lý xong file. Hãy thử lại sau ít phút.");
}

/** Tải một file lên: xin URL → PUT thẳng vào kho → chờ máy chủ xử lý. */
export async function uploadFile(file: File, onStage?: (s: "resize" | "upload" | "process") => void): Promise<MediaOut> {
  onStage?.("resize");
  const blob = await shrink(file);
  const type = blob.type || file.type;
  if (blob.size > MAX_UPLOAD_BYTES) throw new UploadError("File quá lớn (tối đa 15MB).");

  const start = await api.POST("/api/media/uploads", {
    body: { filename: file.name, content_type: type, size: blob.size },
    headers: { [IDEMPOTENCY_HEADER]: newIdempotencyKey() },
  });
  if (!start.data) throw new UploadError(errorMessage(start.error, "Không tải lên được."));

  onStage?.("upload");
  const target = start.data.upload_url;
  // Kho local khi dev nằm cùng domain → cần header chống CSRF; R2 thì không gửi header lạ.
  const headers = { ...start.data.headers, ...(target.startsWith("/") ? CSRF_HEADER : {}) };
  const put = await fetch(target, { method: "PUT", body: blob, headers, credentials: "omit" }).catch(() => null);
  if (!put?.ok) throw new UploadError("Mạng chập chờn, chưa gửi được file. Hãy thử lại.");

  onStage?.("process");
  return waitProcessed(start.data.id);
}
