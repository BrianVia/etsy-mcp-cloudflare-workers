import type { EtsySession } from "./session.js";

export interface Env {
  ETSY_KEYSTRING: string;
  ETSY_SHARED_SECRET: string;
  ETSY_ACCESS_TOKEN?: string;
  ETSY_REFRESH_TOKEN?: string;
  ETSY_SHOP_ID?: string;
  MCP_BEARER: string;
  ETSY_SESSION: DurableObjectNamespace<EtsySession>;
}

let current: Env;
export const setEnv = (value: Env) => { current = value; };
export const env = () => current;
