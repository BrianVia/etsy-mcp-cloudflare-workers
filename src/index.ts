import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { Hono } from "hono";
import { session } from "./client.js";
import { setEnv, type Env } from "./env.js";
import { createMcpServer } from "./mcp.js";
import { EtsySession } from "./session.js";

const app = new Hono<{ Bindings: Env }>();
const same = async (actual: string | undefined, expected: string): Promise<boolean> => {
  if (actual === undefined || !expected) return false;
  const encoder = new TextEncoder(), a = encoder.encode(actual), b = encoder.encode(expected);
  const subtle = crypto.subtle as SubtleCrypto & { timingSafeEqual(a: ArrayBufferView, b: ArrayBufferView): boolean };
  return a.byteLength === b.byteLength && subtle.timingSafeEqual(a, b);
};
const bearer = (header: string | undefined) => header?.startsWith("Bearer ") ? header.slice(7) : undefined;
const authorized = (c: { req: { header(name: string): string | undefined }; env: Env }) =>
  same(bearer(c.req.header("Authorization")), c.env.MCP_BEARER);

app.use(async (c, next) => { setEnv(c.env); await next(); });

app.get("/", (c) => c.text("etsy-mcp — MCP endpoint: /mcp"));
app.get("/health", async (c) => c.json({ ok: true, ...await session().status() }));

app.all("/mcp", async (c) => {
  if (!await authorized(c)) return c.json({ error: "Unauthorized" }, 401);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  const server = await createMcpServer();
  await server.connect(transport);
  return transport.handleRequest(c.req.raw);
});

app.post("/oauth/start", async (c) => {
  if (!await authorized(c)) return c.json({ error: "Unauthorized" }, 401);
  const redirectUri = `${new URL(c.req.url).origin}/oauth/callback`;
  return c.json({ url: await session().beginAuth(redirectUri), redirectUri, expiresInMinutes: 10 });
});

app.get("/oauth/callback", async (c) => {
  const { code, state, error, error_description } = c.req.query();
  if (error) return c.text(`Etsy declined authorization: ${error_description ?? error}`, 400);
  if (!code || !state) return c.text("Missing code or state.", 400);
  try {
    await session().completeAuth(code, state);
  } catch (failure) {
    return c.text(failure instanceof Error ? failure.message : String(failure), 400);
  }
  return c.text("Etsy connected. You can close this tab.");
});

export { EtsySession };
export default app;
