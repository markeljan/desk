import {
  BoardChannelSlugSchema,
  DEFAULT_HUMAN_PM,
  type BoardGetResponse,
  type BoardPostRequest,
  type BoardPostResponse,
} from "@/lib/contracts";
import {
  BoardValidationError,
  claimTask,
  completeTask,
  listChannelsAndMessages,
  postBoardMessage,
} from "@/lib/board/service";
import { getStorageMode } from "@/lib/db/mongo";
import { errorResponse, json, readJsonBody } from "@/lib/ledger/http";
import { withDeskAccess } from "@/lib/auth/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/board[?channel=desk-equities] -> BoardGetResponse */
async function handleGET(request: Request) {
  try {
    const channel = new URL(request.url).searchParams.get("channel");
    let channelSlug: BoardGetResponse["channels"][number]["slug"] | undefined;
    if (channel) {
      const parsed = BoardChannelSlugSchema.safeParse(channel);
      if (!parsed.success) {
        throw new BoardValidationError(
          `Unknown channel "${channel}". Expected one of: ${BoardChannelSlugSchema.options.join(", ")}`
        );
      }
      channelSlug = parsed.data;
    }
    const body: BoardGetResponse = await listChannelsAndMessages(channelSlug);
    return json(body);
  } catch (error) {
    return errorResponse(error);
  }
}

/** POST /api/board  { action: "post" | "claim" | "complete", ... } -> BoardPostResponse */
async function handlePOST(request: Request) {
  try {
    const raw = (await readJsonBody(request)) as BoardPostRequest | null;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new BoardValidationError("Request body must be a JSON object");
    }
    const action = raw.action ?? "post";
    const actor = raw.author ?? DEFAULT_HUMAN_PM;

    switch (action) {
      case "post": {
        const message = await postBoardMessage({
          channelSlug: raw.channelSlug,
          parentId: raw.parentId ?? null,
          author: actor,
          body: raw.body ?? "",
          citations: raw.citations ?? [],
          attachedSignalId: raw.attachedSignalId,
          attachedTicketId: raw.attachedTicketId,
        });
        const body: BoardPostResponse = { message, storageMode: await getStorageMode() };
        return json(body, 201);
      }
      case "claim":
      case "complete": {
        if (!raw.messageId) throw new BoardValidationError(`messageId is required for action "${action}"`);
        const message =
          action === "claim" ? await claimTask(raw.messageId, actor) : await completeTask(raw.messageId, actor);
        const body: BoardPostResponse = { message, storageMode: await getStorageMode() };
        return json(body);
      }
      default:
        throw new BoardValidationError(`Unknown action "${String(action)}". Expected post | claim | complete`);
    }
  } catch (error) {
    return errorResponse(error);
  }
}

export const GET = withDeskAccess(handleGET);
export const POST = withDeskAccess(handlePOST);
