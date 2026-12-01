import { NextRequest, NextResponse } from "next/server";
import { getRunner } from "@/lib/catalog";
import { customerFromRequest, customerUid, sameOriginPost } from "@/lib/customer-auth";
import { getWish, setWish } from "@/lib/customer-data";

export const dynamic = "force-dynamic";

// «Обране» авторизованого покупця: GET — отримати список, POST — зберегти список цілком.
export async function GET(req: NextRequest) {
  const email = customerFromRequest(req);
  if (!email) return NextResponse.json({ auth: false }, { headers: { "cache-control": "no-store" } });
  try {
    return NextResponse.json({ auth: true, uid: customerUid(email), ids: await getWish(getRunner(), email) }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("account wishlist GET:", e);
    return NextResponse.json({ error: "unavailable" }, { status: 503 });
  }
}

export async function POST(req: NextRequest) {
  if (!sameOriginPost(req)) return new NextResponse("Forbidden", { status: 403 });
  const email = customerFromRequest(req);
  if (!email) return NextResponse.json({ auth: false }, { status: 401 });
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
  try {
    const ids = await setWish(getRunner(), email, (body as { ids?: unknown })?.ids);
    return NextResponse.json({ ok: true, ids });
  } catch (e) {
    console.error("account wishlist POST:", e);
    return NextResponse.json({ error: "unavailable" }, { status: 503 });
  }
}
