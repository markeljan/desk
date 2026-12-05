import { getStorageMode, resetCollectionsForDemo } from "@/lib/db/mongo";
import { errorResponse, json } from "@/lib/ledger/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/board/reset -> { ok: true, storageMode } (clears demo state, re-seeds channels) */
export async function POST() {
  try {
    await resetCollectionsForDemo();
    return json({ ok: true as const, storageMode: await getStorageMode() });
  } catch (error) {
    return errorResponse(error);
  }
}
