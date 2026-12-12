"use client";

import createClient from "openapi-fetch";

import { CSRF_HEADER } from "@/lib/constants";
import type { paths } from "./schema";

/** Client cho trình duyệt: gọi /api/* cùng domain (Next.js rewrite sang backend). */
export const api = createClient<paths>({
  baseUrl: "",
  credentials: "same-origin",
  headers: CSRF_HEADER,
});
