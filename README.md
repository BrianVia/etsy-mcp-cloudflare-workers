# etsy-mcp-cloudflare-workers

A remote [Model Context Protocol](https://modelcontextprotocol.io/) server for one Etsy shop (DevApparelShop), hosted on Cloudflare Workers. It covers the whole Etsy Open API v3. It has 14 named tools for daily shop work. Three generic tools reach the other operations, adapted from [N-Graves/etsy-mcp-server](https://github.com/N-Graves/etsy-mcp-server) (MIT).

One Worker serves a bearer-protected, stateless `/mcp` endpoint. A Durable Object owns the OAuth tokens. Etsy rotates the refresh token on every refresh, so the Durable Object, not the secret, holds the live pair.

## Printify boundary

Printify is the source of truth for the POD catalog, print files, variants, prices, and fulfillment. Two guards are in code, and one is an instruction to agents.

- `etsy_call` refuses `deleteListing`. Deleting a listing needs an explicit ask from Brian, done in Etsy's shop manager.
- Tracking goes only through `create_receipt_shipment`. It skips a tracking code the receipt already has, and its description tells agents that Printify pushes tracking for its own orders.
- The server instructions tell agents not to create listings or change variants or prices unless Brian asks. A Printify re-publish can overwrite Etsy-side title, description, or tag edits.

## Tools

Named tools return slimmed JSON. Money comes back as `"25.99 USD"` and times as ISO 8601.

| Tool | Etsy call | Scope |
|---|---|---|
| `get_shop` | `getShop` | none |
| `update_shop` | `updateShop` (title, announcement, sale message) | `shops_w` |
| `list_shop_sections` | `getShopSections` | none |
| `create_shop_section` | `createShopSection` | `shops_w` |
| `rename_shop_section` | `updateShopSection` | `shops_w` |
| `list_receipts` | `getShopReceipts` with paid, shipped, canceled, and date filters | `transactions_r` |
| `get_receipt` | `getShopReceipt`, including line items and shipments | `transactions_r` |
| `create_receipt_shipment` | `createReceiptShipment`, skipping duplicate tracking codes | `transactions_w` |
| `list_listings` | `getListingsByShop` | `listings_r` |
| `get_listing` | `getListing` with images and, optionally, variant inventory | `listings_r` |
| `update_listing` | `updateListing` (title, description, tags, section) | `listings_w` |
| `upload_listing_image` | `uploadListingImage` from an https URL | `listings_w` |
| `delete_listing_image` | `deleteListingImage` | `listings_w` |
| `list_shipping_profiles` | `getShopShippingProfiles` | `shops_r` |
| `etsy_list_operations` | Searches the catalogue of all 105 operations | none |
| `etsy_call` | Runs any catalogued operation by id and returns Etsy's raw JSON | per operation |
| `etsy_check_scopes` | Shows the scopes an operation needs and, via `tokenScopes`, what the token holds | none |

`etsy_call` fills `shop_id` automatically. It rejects query parameters the spec does not list, and it encodes bodies as form or JSON, whichever the spec says. It refuses `deleteListing`, sends `createReceiptShipment` and `uploadListingImage` to their named tools, and does not support file or video uploads.

The OAuth grant requests `shops_r shops_w listings_r listings_w listings_d transactions_r transactions_w address_r email_r profile_r`. `listings_d` is granted but no tool can use it.

The Open API has no endpoints for ads, analytics, coupons, or conversations.

### Refreshing the catalogue

`vendor/etsy-openapi.json` is Etsy's published spec. `src/operations.ts` is generated from it.

```sh
curl -o vendor/etsy-openapi.json https://www.etsy.com/openapi/generated/oas/3.0.0.json
npm run generate && npm run check
```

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
for name in ETSY_KEYSTRING ETSY_SHARED_SECRET ETSY_ACCESS_TOKEN ETSY_REFRESH_TOKEN MCP_BEARER; do npx wrangler secret put $name --config $C; done
npx wrangler secret put ETSY_SHOP_ID --config $C   # optional: 37761560; otherwise resolved from /users/me
WRANGLER_CONFIG=$C npm run deploy
```

The custom-domain route creates its DNS record on first deploy. `ETSY_ACCESS_TOKEN` is optional. The Worker uses it until Etsy rejects it, then refreshes.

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

## Credits

- The operation catalogue, generator approach, and `etsy_call` / `etsy_check_scopes` design come from [N-Graves/etsy-mcp-server](https://github.com/N-Graves/etsy-mcp-server) (MIT), which also supplies the vendored spec.
- Named-tool coverage was cross-checked against [aserper/etsy-mcp](https://github.com/aserper/etsy-mcp) (MIT).

## License

MIT. See [LICENSE](LICENSE).
