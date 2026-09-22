import { env } from "./env.js";
import { API_BASE } from "./etsy.js";

type Query = Record<string, string | number | boolean | undefined>;

export const session = () => env().ETSY_SESSION.getByName("owner");

export async function etsy<T>(method: string, path: string, options: { query?: Query; body?: URLSearchParams | FormData | string } = {}): Promise<T> {
  const url = new URL(`${API_BASE}${path}`);
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined) url.searchParams.set(key, String(value));
  }
  const send = (token: string) => fetch(url, {
    method,
    body: options.body,
    headers: {
      "x-api-key": `${env().ETSY_KEYSTRING}:${env().ETSY_SHARED_SECRET}`,
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      ...(typeof options.body === "string" ? { "Content-Type": "application/json" } : {}),
    },
    signal: AbortSignal.timeout(30_000),
  });
  const s = session(), token = await s.accessToken();
  let response = await send(token);
  if (response.status === 401) response = await send(await s.accessToken(token));
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`Etsy ${method} ${url.pathname} failed: HTTP ${response.status}${text ? ` — ${text.slice(0, 300)}` : ""}`);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

export async function shopId(): Promise<string> {
  const configured = env().ETSY_SHOP_ID;
  if (configured) return configured;
  const s = session(), cached = await s.getShopId();
  if (cached) return cached;
  const me = await etsy<{ shop_id?: number | null }>("GET", "/users/me");
  if (!me.shop_id) throw new Error("The connected Etsy account has no shop.");
  await s.setShopId(String(me.shop_id));
  return String(me.shop_id);
}
