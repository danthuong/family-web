import "server-only";

import createClient from "openapi-fetch";
import { cookies } from "next/headers";

import { CSRF_HEADER } from "@/lib/constants";
import type { paths } from "./schema";

const BACKEND_URL = process.env.BACKEND_URL ?? "http://127.0.0.1:8000";

/** Client cho Server Component: gọi thẳng backend qua mạng nội bộ, chuyển tiếp cookie phiên. */
export async function serverApi() {
  const cookieHeader = (await cookies()).toString();
  return createClient<paths>({
    baseUrl: BACKEND_URL,
    headers: { ...CSRF_HEADER, cookie: cookieHeader },
    cache: "no-store",
  });
}
