import { ingestSeedConnector } from "@/lib/connectors/seed-connectors";
import { ingestYouWire } from "@/lib/connectors/you-wire";
import { ConnectorRequestSchema, readJson, routeError } from "@/lib/pipeline/http";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const input = ConnectorRequestSchema.parse(await readJson(request));
    const { connector } = input;
    const result = connector === "you_news" ? await ingestYouWire(input) : await ingestSeedConnector({ ...input, connector });
    return Response.json(result);
  } catch (error) {
    return routeError(error, "The connector could not ingest a data drop.");
  }
}
