import { runtime as storageRuntime } from "../lib/server/storage";
import { queries } from "../lib/server/queries";
import handler from "vinext/server/fetch-handler";
import { maintain } from "../lib/server/director";
import type { Runtime } from "../lib/server/access";
import { runWithConnectorBinding } from "../lib/connector-context";
import type { ConnectorBinding } from "../lib/connector-contract.mjs";

const worker = {
  async scheduled(
    event: ScheduledController,
    env: Cloudflare.Env,
    ctx: ExecutionContext,
  ) {
    const runtime = storageRuntime(env as Runtime);
    if (!runtime?.DB) return;
    const time = event.scheduledTime;
    ctx.waitUntil(
      maintain(runtime, time).then(() =>
        runtime.DB.prepare(queries.recordHeartbeat)
          .bind(time, time + 259200000)
          .run(),
      ),
    );
  },
  fetch(
    request: Request,
    env: Cloudflare.Env,
    ctx: ExecutionContext<{ CONNECTORS?: ConnectorBinding }>,
  ) {
    let binding = ctx.props?.CONNECTORS;
    // Local preview emulates the same request-scoped capability. This branch and
    // the auxiliary service binding are absent from production builds.
    if (import.meta.env.DEV && !binding && env.CONNECTORS) {
      const preview = env.CONNECTORS;
      const expiresAt = Date.now() + 60_000;
      binding = {
        async getContext() {
          if (Date.now() >= expiresAt)
            return { status: "request_context_expired" };
          return preview.getContext?.() ?? { status: "binding_unavailable" };
        },
        async invoke(connectorId, actionName, args) {
          if (Date.now() >= expiresAt) {
            return {
              status: "request_context_expired",
              message: "This request has expired. Please try again.",
            };
          }
          return preview.invoke(connectorId, actionName, args);
        },
      };
    }
    return runWithConnectorBinding(binding, () =>
      handler.fetch(request, env, ctx),
    );
  },
};

export default worker;
