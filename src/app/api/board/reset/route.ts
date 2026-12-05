import { getStorageMode, resetCollectionsForDemo } from "@/lib/db/mongo";
import { errorResponse, json } from "@/lib/ledger/http";
import { withDeskAccess } from "@/lib/auth/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** POST /api/board/reset -> { ok: true, storageMode } (clears demo state, re-seeds channels) */
async function handlePOST() {
  try {
    await resetCollectionsForDemo();
    return json({ ok: true as const, storageMode: await getStorageMode() });
  } catch (error) {
    return errorResponse(error);
  }
}

export const POST = withDeskAccess(handlePOST);
