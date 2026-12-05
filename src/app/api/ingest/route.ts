import { IngestRequestSchema, type IngestFormat, type IngestRequest } from "@/lib/contracts/ingest";
import { getCollections } from "@/lib/db/mongo";
import { readJson, routeError } from "@/lib/pipeline/http";
import { ingestDrop } from "@/lib/pipeline/ingest-service";
import { DropParseError } from "@/lib/pipeline/parsers";
import { withDeskAccess } from "@/lib/auth/access";

export const runtime = "nodejs";

async function handleGET() {
  try {
    const { data_drops, mode: storageMode } = await getCollections();
    const drops = await data_drops.find({}, { sort: { createdAt: -1, dropId: 1 } });
    return Response.json({ drops, total: drops.length, storageMode });
  } catch (error) {
    return routeError(error, "Data drops are unavailable.");
  }
}

function fileFormat(file: File): IngestFormat {
  const suffix = file.name.split(".").pop()?.toLowerCase();
  if (suffix === "fix" || file.type === "application/fix") return "fix";
  if (suffix === "csv" || file.type === "text/csv") return "csv";
  if (suffix === "json" || file.type === "application/json") return "json";
  if (suffix === "md" || suffix === "markdown" || file.type === "text/markdown") return "markdown";
  return "text";
}

async function readUpload(request: Request): Promise<IngestRequest> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new DropParseError("The upload must contain a valid multipart form.");
  }
  const file = form.get("file");
  if (!file || typeof file === "string") throw new DropParseError("A file field is required.");
  const actor = form.get("submittedBy");
  let submittedBy: unknown = {
    actorId: "system:file-upload",
    displayName: "Desk File Upload",
    kind: "system",
    role: "data_ingestor",
  };
  if (actor !== null) {
    if (typeof actor !== "string") throw new DropParseError("submittedBy must be a JSON actor.");
    try {
      submittedBy = JSON.parse(actor);
    } catch {
      throw new DropParseError("submittedBy must be a JSON actor.");
    }
  }
  return IngestRequestSchema.parse({
    sourceType: form.get("sourceType") ?? "file_upload",
    sourceName: form.get("sourceName") ?? file.name,
    format: fileFormat(file),
    rawPayload: await file.text(),
    submittedBy,
  });
}

async function handlePOST(request: Request) {
  try {
    const contentType = request.headers.get("Content-Type")?.toLowerCase() ?? "";
    const ingest = contentType.startsWith("multipart/form-data")
      ? await readUpload(request)
      : IngestRequestSchema.parse(await readJson(request));
    return Response.json(await ingestDrop(ingest), { status: 201 });
  } catch (error) {
    return routeError(error, "The data drop could not be ingested.");
  }
}

export const GET = withDeskAccess(handleGET);
export const POST = withDeskAccess(handlePOST);
