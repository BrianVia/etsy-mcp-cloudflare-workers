import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env.js";
import { authorizeUrl, base64url, parseTokenResponse, TOKEN_URL, type TokenGrant } from "./etsy.js";

/** `seed` is the ETSY_REFRESH_TOKEN secret these tokens descend from, so setting a new secret re-seeds. */
type Tokens = { access: string; refresh: string; expiresAt: number; seed: string | null };
type PendingAuth = { verifier: string; redirectUri: string; expiresAt: number };

/** Owns the Etsy OAuth tokens. Etsy rotates the refresh token on every refresh, so storage here is the source of truth. */
export class EtsySession extends DurableObject<Env> {
  private inflight?: Promise<string>;

  /** Returns a live access token. Pass the token Etsy just rejected to force a refresh past it. */
  async accessToken(rejected?: string): Promise<string> {
    const tokens = await this.tokens();
    if (tokens.access && tokens.access !== rejected && tokens.expiresAt - Date.now() > 60_000) return tokens.access;
    if (!this.inflight) this.inflight = this.refresh(tokens).finally(() => { this.inflight = undefined; });
    return this.inflight;
  }

  async status(): Promise<{ connected: boolean; expiresAt: string | null; shopId: string | null }> {
    const [tokens, shopId] = await Promise.all([this.tokens().catch(() => null), this.getShopId()]);
    return {
      connected: tokens !== null,
      expiresAt: tokens && Number.isFinite(tokens.expiresAt) && tokens.expiresAt > 0 ? new Date(tokens.expiresAt).toISOString() : null,
      shopId,
    };
  }

  async getShopId(): Promise<string | null> {
    return (await this.ctx.storage.get<string>("shopId")) ?? null;
  }

  async setShopId(shopId: string): Promise<void> {
    await this.ctx.storage.put("shopId", shopId);
  }

  async beginAuth(redirectUri: string): Promise<string> {
    const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
    const state = base64url(crypto.getRandomValues(new Uint8Array(16)));
    const challenge = base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
    await this.ctx.storage.put<PendingAuth>(`auth:${state}`, { verifier, redirectUri, expiresAt: Date.now() + 10 * 60_000 });
    return authorizeUrl(this.env.ETSY_KEYSTRING, redirectUri, state, challenge);
  }

  async completeAuth(code: string, state: string): Promise<void> {
    const key = `auth:${state}`, pending = await this.ctx.storage.get<PendingAuth>(key);
    await this.ctx.storage.delete(key);
    if (!pending || pending.expiresAt < Date.now()) throw new Error("Unknown or expired OAuth state. Start again with POST /oauth/start.");
    const grant = await this.grant({
      grant_type: "authorization_code", code, code_verifier: pending.verifier, redirect_uri: pending.redirectUri,
    });
    await this.save(grant, this.env.ETSY_REFRESH_TOKEN || null);
    await this.ctx.storage.delete("shopId");
  }

  private async tokens(): Promise<Tokens> {
    const stored = await this.ctx.storage.get<Tokens>("tokens");
    const seed = this.env.ETSY_REFRESH_TOKEN || null;
    // A seeded access token has no known expiry; trust it until Etsy returns 401, then refresh.
    if (seed && stored?.seed !== seed) return { access: this.env.ETSY_ACCESS_TOKEN ?? "", refresh: seed, expiresAt: Infinity, seed };
    if (!stored) throw new Error("Etsy is not connected. Set the ETSY_REFRESH_TOKEN secret or run POST /oauth/start.");
    return stored;
  }

  private async refresh(tokens: Tokens): Promise<string> {
    const grant = await this.grant({ grant_type: "refresh_token", refresh_token: tokens.refresh });
    return (await this.save(grant, tokens.seed)).access;
  }

  private async grant(params: Record<string, string>): Promise<TokenGrant> {
    const response = await fetch(TOKEN_URL, {
      method: "POST",
      body: new URLSearchParams({ client_id: this.env.ETSY_KEYSTRING, ...params }),
      signal: AbortSignal.timeout(15_000),
    });
    return parseTokenResponse(response.status, await response.json().catch(() => null));
  }

  private async save(grant: TokenGrant, seed: string | null): Promise<Tokens> {
    const tokens = { access: grant.access, refresh: grant.refresh, expiresAt: Date.now() + grant.expiresIn * 1000, seed };
    await this.ctx.storage.put("tokens", tokens);
    return tokens;
  }
}
