// Зміни текстів службових сторінок з адмінки. Форма надсилає поле op: save | reset
import { NextRequest, NextResponse } from "next/server";
import { apiAdminOk } from "@/lib/admin-auth";
import { getRunner } from "@/lib/catalog";
import { cleanText, findDefault, purgeInfoCache, resetOverride, saveOverride } from "@/lib/site-pages";

export const dynamic = "force-dynamic";

const go = (req: NextRequest, path: string, q: string) => NextResponse.redirect(new URL(`${path}?${q}`, req.url), 303);

export async function POST(req: NextRequest) {
  if (!apiAdminOk(req)) return new NextResponse("Forbidden", { status: 403 });
  const f = await req.formData();
  const op = String(f.get("op") ?? "");
  const slug = String(f.get("slug") ?? "");
  const page = findDefault(slug);
  if (!page || (op !== "save" && op !== "reset")) return new NextResponse("Bad request", { status: 400 });
  const back = `/admin/pages/${slug}`;

  try {
    const run = getRunner();
    if (op === "save") {
      const c = cleanText(f.get("content"));
      if (!c.ok) return go(req, back, `err=${encodeURIComponent(c.error)}`);
      await saveOverride(run, slug, page.title, c.text);
    } else {
      await resetOverride(run, slug);
    }
    await purgeInfoCache(slug, new URL(req.url).origin);
    return go(req, back, `ok=${op === "save" ? "saved" : "reset"}`);
  } catch (e) {
    console.error("admin pages:", e);
    return go(req, back, `err=${encodeURIComponent("Не вдалося зберегти. Спробуйте ще раз.")}`);
  }
}
