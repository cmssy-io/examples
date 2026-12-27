import { createCmssyProxy } from "@cmssy/next/middleware";
import { NextResponse, type NextRequest } from "next/server";
import { cmssy } from "./cmssy.config";
const edit = cmssy && createCmssyProxy(cmssy);
export function proxy(request: NextRequest) {
  return edit ? edit(request) : NextResponse.next();
}
export const config = { matcher: ["/((?!_next/|api/|.*\\..*).*)"] };
