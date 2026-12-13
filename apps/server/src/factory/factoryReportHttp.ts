import { FACTORY_REPORT_ROUTE, FactoryReport } from "@t3tools/contracts";
import * as ByteSize from "effect/ByteSize";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { HttpIncomingMessage, HttpRouter, HttpServerResponse } from "effect/http";

import { admitLinkSession, refusal, withLinkExpiry } from "../peer/linkThreadHttp.ts";
import * as FactoryPlaces from "./FactoryPlaces.ts";

const MAX_BODY = ByteSize.mebibytes(1);
const decodeReport = Schema.decodeUnknownEffect(FactoryReport);

/** Takes what a linked computer says runs on it. A link of any access level may say so. */
export const layer = HttpRouter.add(
  "POST",
  FACTORY_REPORT_ROUTE,
  Effect.gen(function* () {
    const admitted = yield* admitLinkSession;
    if (HttpServerResponse.isHttpServerResponse(admitted)) return admitted;
    const { request, session } = admitted;
    const report = yield* request.json.pipe(
      Effect.provideService(HttpIncomingMessage.MaxBodySize, MAX_BODY),
      Effect.flatMap(decodeReport),
      Effect.option,
    );
    if (report._tag === "None") return refusal(400, "invalid_report");
    const places = yield* FactoryPlaces.FactoryPlaces;
    return yield* places.report(session.sessionId, report.value).pipe(
      Effect.as(withLinkExpiry(HttpServerResponse.empty({ status: 204 }), session.linkExpiresAt)),
      Effect.catchTags({
        FactoryReportRefused: ({ reason }) => Effect.succeed(refusal(409, reason)),
        FactoryConflictError: () => Effect.succeed(refusal(503, "factory_busy")),
        FactoryInvalidError: () => Effect.succeed(refusal(503, "factory_files_invalid")),
        FactoryWriteError: (error) =>
          Effect.logWarning("Could not add a computer to the factory", { cause: error }).pipe(
            Effect.as(refusal(503, "factory_files_unwritable")),
          ),
      }),
    );
  }),
);
