# etsy-mcp-cloudflare-workers

A remote [Model Context Protocol](https://modelcontextprotocol.io/) server for one Etsy shop (DevApparelShop), hosted on Cloudflare Workers. It reads orders, listings, inventory, and shipping profiles, and edits listing SEO, listing images, shop sections, and shop meta through the Etsy Open API v3.

One Worker serves a bearer-protected, stateless `/mcp` endpoint. A Durable Object owns the OAuth tokens. Etsy rotates the refresh token on every refresh, so the Durable Object, not the secret, holds the live pair.

## Printify boundary

Printify is the source of truth for the POD catalog, print files, variants, prices, and fulfillment. This server has no tools that ship orders, add tracking, change inventory or prices, or delete listings. A Printify re-publish can overwrite Etsy-side title, description, or tag edits.

## Tools

| Tool | Etsy call | Scope |
|---|---|---|
| `get_shop` | `getShop` | none |
| `update_shop` | `updateShop` (title, announcement, sale message) | `shops_w` |
| `list_shop_sections` | `getShopSections` | none |
| `create_shop_section` | `createShopSection` | `shops_w` |
| `rename_shop_section` | `updateShopSection` | `shops_w` |
| `list_receipts` | `getShopReceipts` with paid, shipped, canceled, and date filters | `transactions_r` |
| `get_receipt` | `getShopReceipt`, including line items and shipments | `transactions_r` |
| `list_listings` | `getListingsByShop` | `listings_r` |
| `get_listing` | `getListing` with images and, optionally, variant inventory | `listings_r` |
| `update_listing` | `updateListing` (title, description, tags, section) | `listings_w` |
| `upload_listing_image` | `uploadListingImage` from an https URL | `listings_w` |
| `delete_listing_image` | `deleteListingImage` | `listings_w` |
| `list_shipping_profiles` | `getShopShippingProfiles` | `shops_r` |

The OAuth grant requests `shops_r shops_w listings_r listings_w listings_d transactions_r transactions_w address_r email_r profile_r`. No tool uses `listings_d` or `transactions_w`. Deleting listings needs an explicit ask from Brian, and Printify pushes tracking.

Out of scope because the Open API has no endpoints for them: ads, analytics, coupons, and conversations.

## Setup

```sh
npm install
npx wrangler login
cp wrangler.jsonc wrangler.local.jsonc   # set the route to etsy.brianvia.com
```

Register this redirect URI on the Etsy app: `https://etsy.brianvia.com/oauth/callback`.

Set the secrets, then deploy:

```sh
C=wrangler.local.jsonc
for name in ETSY_KEYSTRING ETSY_SHARED_SECRET ETSY_REFRESH_TOKEN MCP_BEARER; do npx wrangler secret put $name --config $C; done
npx wrangler secret put ETSY_SHOP_ID --config $C   # optional: 37761560; otherwise resolved from /users/me
WRANGLER_CONFIG=$C npm run deploy
```

The custom-domain route creates its DNS record on first deploy. `ETSY_ACCESS_TOKEN` is not needed. The Worker mints a fresh one from the refresh token on first use.

## Connecting Etsy

You can connect Etsy in either of two ways.

1. **Secret seed.** Put a refresh token in `ETSY_REFRESH_TOKEN`. On first use the Durable Object refreshes it and stores the rotated pair. Setting a different `ETSY_REFRESH_TOKEN` later re-seeds it.
2. **Worker-owned OAuth.** Run the command below and open the returned `url` within 10 minutes. Etsy redirects to `/oauth/callback`, and the Worker exchanges the code with PKCE and stores the tokens.

   ```sh
   curl -s -X POST https://etsy.brianvia.com/oauth/start -H "Authorization: Bearer $MCP_BEARER"
   ```

Refresh tokens expire after 90 days without use. If a tool returns `Etsy token request failed`, reconnect with either method.

## Endpoints

- `GET /health` is public. It returns `{"ok":true,"connected":...,"expiresAt":...,"shopId":...}` and makes no Etsy request.
- `POST /mcp` requires `Authorization: Bearer <MCP_BEARER>`. It speaks stateless Streamable HTTP and answers with SSE framing.
- `POST /oauth/start` requires the bearer and returns an Etsy authorize URL.
- `GET /oauth/callback` receives Etsy's redirect. It accepts each state once, within 10 minutes.

```sh
curl -s https://etsy.brianvia.com/mcp -X POST \
  -H 'Authorization: Bearer <MCP_BEARER>' \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

## Local development

```sh
cp .dev.vars.example .dev.vars
npm run check
npx wrangler dev
```

## License

MIT. See [LICENSE](LICENSE).
