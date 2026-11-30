import { runtime } from "../../../../lib/server/storage";
import { env } from "cloudflare:workers";
import { handleApi } from "../../../../lib/server/api";
import type { Runtime } from "../../../../lib/server/access";
export const dynamic = "force-dynamic";
export const GET = (request: Request) => handleApi(request, runtime(env as Runtime));
export const POST = GET;
