# Etsy agent briefing

The DevApparelShop Etsy shop (shop_id `37761560`) is available over MCP at `https://etsy.brianvia.com/mcp`.
It reads orders, listings, inventory, and shipping profiles. It edits listing SEO, listing images, shop sections, and shop meta.

## Printify boundary

- Printify (shop `5205467`) owns the POD catalog, print files, variants, prices, and fulfillment. It is not the Etsy shop id.
- This MCP never ships orders, adds tracking, changes inventory or prices, or deletes listings.
- A Printify re-publish can overwrite Etsy-side title, description, or tag edits. Check before bulk SEO work.
- Ads ROAS stays in the CSVs Brian pastes. The Open API has no ads, analytics, coupon, or conversation endpoints.

## Auth

Static bearer. The bearer is not in this file. Get it from:

- Claude Code on via-halo: the `etsy` MCP server, once registered at user scope.
- Other agents on via-halo: `node -e 'process.stdout.write(require(process.env.HOME+"/.config/etsy-mcp/setup-secrets.json").MCP_BEARER)'`
- Anywhere else: ask Brian for `MCP_BEARER`. Never paste it into chat, logs, or Notion.

Header: `Authorization: Bearer <MCP_BEARER>`. A missing or wrong bearer returns 401.
`GET https://etsy.brianvia.com/health` needs no auth and shows whether Etsy is connected.

## Tools (13)

| Tool | Args | Use |
|---|---|---|
| `get_shop` | none | Name, URL, counts, reviews, vacation state. |
| `update_shop` | `title?`, `announcement?`, `sale_message?` | Shop meta. |
| `list_shop_sections` | none | Section ids, titles, listing counts. |
| `create_shop_section` | `title` | New section, max 24 characters. |
| `rename_shop_section` | `shop_section_id`, `title` | Rename a section. |
| `list_receipts` | `limit?`, `offset?`, `was_paid?`, `was_shipped?`, `was_canceled?`, `created_after?`, `created_before?` | Orders, newest first. |
| `get_receipt` | `receipt_id` | One order with line items and shipments. |
| `list_listings` | `state?`, `limit?`, `offset?` | Listings with price, quantity, tags, views. |
| `get_listing` | `listing_id`, `include_inventory?` | Full listing with images and optional variants. |
| `update_listing` | `listing_id`, `title?`, `description?`, `tags?`, `shop_section_id?` | SEO edit. `tags` replaces the whole list. |
| `upload_listing_image` | `listing_id`, `image_url`, `rank?`, `alt_text?`, `overwrite?` | Add a JPEG, PNG, or GIF from an https URL. |
| `delete_listing_image` | `listing_id`, `listing_image_id` | Remove one image. |
| `list_shipping_profiles` | none | Origins, processing days, per-destination costs. |

## Gotchas

- Tags: at most 13, each at most 20 characters, only letters, numbers, spaces, `-`, `'`, `™`, `©`, `®`. The server rejects bad tags before calling Etsy.
- Money comes back as strings like `"25.99 USD"`. Timestamps are ISO 8601.
- Etsy allows about 10 requests per second. Page with `limit` and `offset` rather than looping fast.
- A tool error that starts with `Etsy token request failed` means the OAuth grant needs reconnecting. Tell Brian.

## Register in a client

- Claude Code: `claude mcp add -s user --transport http etsy https://etsy.brianvia.com/mcp --header "Authorization: Bearer $MCP_BEARER"`
- Any other MCP client: use HTTP transport with the same URL and header.

Source: `~/Development/Personal/etsy-mcp-cloudflare-workers` · https://github.com/BrianVia/etsy-mcp-cloudflare-workers
