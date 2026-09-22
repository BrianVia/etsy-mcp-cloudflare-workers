import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { etsy, session, shopId } from "./client.js";
import {
  buildCall, findOperation, listingUpdateForm, SCOPES, searchOperations, slimImage, slimListing, slimReceipt, slimSection, slimShippingProfile, slimShop,
  type RawListing, type RawReceipt, type RawSection, type RawShippingProfile, type RawShop,
} from "./etsy.js";

const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

const run = async (op: () => Promise<unknown>) => {
  try { return { content: [{ type: "text" as const, text: JSON.stringify(await op(), null, 2) }] }; }
  catch (error) {
    return { isError: true, content: [{ type: "text" as const, text: `Error: ${error instanceof Error ? error.message : String(error)}` }] };
  }
};
const id = (name: string) => z.union([z.number().int().positive(), z.string().regex(/^\d+$/)]).describe(`Numeric Etsy ${name}`);
const limit = z.number().int().min(1).max(100).optional().describe("Rows to return (default 25, max 100)");
const offset = z.number().int().min(0).optional().describe("Rows to skip for paging (default 0)");
const epoch = (date: string | undefined) => {
  if (date === undefined) return undefined;
  const ms = Date.parse(date);
  if (Number.isNaN(ms)) throw new Error(`Not a date: ${date}`);
  return Math.floor(ms / 1000);
};
type Page<T> = { count: number; results: T[] };

const PRINTIFY = "Printify is the source of truth for products, variants, prices, and fulfillment; a Printify re-publish can overwrite Etsy edits.";

export async function createMcpServer(): Promise<McpServer> {
  const server = new McpServer({ name: "etsy-mcp", version: "0.1.0" }, {
    instructions: "Etsy Open API v3 for DevApparelShop. Prefer the named tools: list_receipts/get_receipt for orders, list_listings/get_listing "
      + "for listings, update_listing for SEO. For anything else in the Open API, find the operation with etsy_list_operations and run it with etsy_call; "
      + `etsy_check_scopes explains a 403. ${PRINTIFY} Do not delete listings, create listings, or change variants or prices unless Brian asks. `
      + "Etsy allows about 10 requests/second; page gently.",
  });

  server.tool("get_shop", "Return the shop's name, URL, currency, listing and sales counts, reviews, and vacation state.", {}, () => run(async () =>
    slimShop(await etsy<RawShop>("GET", `/shops/${await shopId()}`))));

  server.tool("list_receipts", "List orders (receipts) newest first with buyer, totals, line items, and shipments. Filter by paid/shipped state and a created date range.", {
    limit, offset,
    was_paid: z.boolean().optional(),
    was_shipped: z.boolean().optional(),
    was_canceled: z.boolean().optional(),
    created_after: z.string().optional().describe("ISO date or datetime, inclusive"),
    created_before: z.string().optional().describe("ISO date or datetime, inclusive"),
  }, (args) => run(async () => {
    const page = await etsy<Page<RawReceipt>>("GET", `/shops/${await shopId()}/receipts`, { query: {
      limit: args.limit ?? 25, offset: args.offset, was_paid: args.was_paid, was_shipped: args.was_shipped,
      was_canceled: args.was_canceled, min_created: epoch(args.created_after), max_created: epoch(args.created_before),
    } });
    return { count: page.count, receipts: page.results.map(slimReceipt) };
  }));

  server.tool("get_receipt", "Return one order with buyer, ship-to region, totals, line items with variations, and its shipments (carrier, tracking code).", {
    receipt_id: id("receipt id"),
  }, ({ receipt_id }) => run(async () =>
    slimReceipt(await etsy<RawReceipt>("GET", `/shops/${await shopId()}/receipts/${receipt_id}`))));

  server.tool("list_listings", "List shop listings with price, quantity, tags, views, and favorites.", {
    state: z.enum(["active", "inactive", "sold_out", "draft", "expired"]).optional().describe("Default active"),
    limit, offset,
  }, ({ state, limit, offset }) => run(async () => {
    const page = await etsy<Page<RawListing>>("GET", `/shops/${await shopId()}/listings`, {
      query: { state: state ?? "active", limit: limit ?? 25, offset },
    });
    return { count: page.count, listings: page.results.map((listing) => slimListing(listing)) };
  }));

  server.tool("get_listing", "Return one listing with description, tags, materials, images, and optionally its variant inventory (SKUs, prices, quantities).", {
    listing_id: id("listing id"),
    include_inventory: z.boolean().optional().describe("Include variant inventory (default false)"),
  }, ({ listing_id, include_inventory }) => run(async () => slimListing(await etsy<RawListing>("GET", `/listings/${listing_id}`, {
    query: { includes: include_inventory ? "Images,Inventory" : "Images" },
  }), true)));

  server.tool("update_listing", `Update a listing's SEO fields and shop section. tags replaces the whole tag list (max 13, 20 chars each). ${PRINTIFY}`, {
    listing_id: id("listing id"),
    title: z.string().optional().describe("New title, max 140 characters"),
    description: z.string().optional(),
    tags: z.array(z.string()).optional().describe("Complete replacement tag list"),
    shop_section_id: id("shop section id").optional().describe("Move the listing into this section (see list_shop_sections)"),
  }, ({ listing_id, ...update }) => run(async () => {
    const body = listingUpdateForm(update);
    return slimListing(await etsy<RawListing>("PATCH", `/shops/${await shopId()}/listings/${listing_id}`, { body }), true);
  }));

  server.tool("upload_listing_image", "Download an image from an https URL and add it to a listing. rank 1 makes it the primary image.", {
    listing_id: id("listing id"),
    image_url: z.url().refine((url) => url.startsWith("https://"), "image_url must be https"),
    rank: z.number().int().min(1).max(20).optional(),
    alt_text: z.string().max(500).optional(),
    overwrite: z.boolean().optional().describe("Replace the image already at this rank (default false)"),
  }, ({ listing_id, image_url, rank, alt_text, overwrite }) => run(async () => {
    const download = await fetch(image_url, { signal: AbortSignal.timeout(30_000) });
    const type = download.headers.get("Content-Type") ?? "";
    if (!download.ok) throw new Error(`Image download failed: HTTP ${download.status}`);
    if (!/^image\/(jpeg|png|gif)/.test(type)) throw new Error(`Etsy accepts JPEG, PNG, or GIF; got ${type || "no Content-Type"}.`);
    const image = await download.blob();
    if (image.size > MAX_IMAGE_BYTES) throw new Error(`Image is ${image.size} bytes; the limit is ${MAX_IMAGE_BYTES}.`);
    const body = new FormData();
    body.set("image", image, new URL(image_url).pathname.split("/").pop() || "image");
    if (rank !== undefined) body.set("rank", String(rank));
    if (alt_text !== undefined) body.set("alt_text", alt_text);
    if (overwrite !== undefined) body.set("overwrite", String(overwrite));
    return slimImage(await etsy("POST", `/shops/${await shopId()}/listings/${listing_id}/images`, { body }));
  }));

  server.tool("delete_listing_image", "Remove an image from a listing. Get listing_image_id from get_listing.", {
    listing_id: id("listing id"),
    listing_image_id: id("listing image id"),
  }, ({ listing_id, listing_image_id }) => run(async () => {
    await etsy("DELETE", `/shops/${await shopId()}/listings/${listing_id}/images/${listing_image_id}`);
    return { deleted: listing_image_id };
  }));

  server.tool("list_shipping_profiles", "List shipping profiles with origin, processing days, per-destination costs, and upgrades.", {}, () => run(async () => {
    const page = await etsy<Page<RawShippingProfile>>("GET", `/shops/${await shopId()}/shipping-profiles`);
    return page.results.map(slimShippingProfile);
  }));

  server.tool("update_shop", "Update shop meta: title (headline), announcement, and sale message sent to buyers.", {
    title: z.string().max(55).optional().describe("Shop headline, max 55 characters"),
    announcement: z.string().optional(),
    sale_message: z.string().optional().describe("Message sent to buyers after purchase"),
  }, (update) => run(async () => {
    const body = new URLSearchParams(Object.entries(update).filter((entry): entry is [string, string] => entry[1] !== undefined));
    if (![...body.keys()].length) throw new Error("Provide at least one of title, announcement, or sale_message.");
    return slimShop(await etsy<RawShop>("PUT", `/shops/${await shopId()}`, { body }));
  }));

  server.tool("list_shop_sections", "List shop sections with their ids, ranks, and active listing counts.", {}, () => run(async () =>
    (await etsy<Page<RawSection>>("GET", `/shops/${await shopId()}/sections`)).results.map(slimSection)));

  server.tool("create_shop_section", "Create a shop section. Assign listings to it with update_listing.", {
    title: z.string().trim().min(1).max(24).describe("Section title, max 24 characters"),
  }, ({ title }) => run(async () =>
    slimSection(await etsy<RawSection>("POST", `/shops/${await shopId()}/sections`, { body: new URLSearchParams({ title }) }))));

  server.tool("rename_shop_section", "Rename a shop section.", {
    shop_section_id: id("shop section id"),
    title: z.string().trim().min(1).max(24).describe("Section title, max 24 characters"),
  }, ({ shop_section_id, title }) => run(async () => slimSection(await etsy<RawSection>(
    "PUT", `/shops/${await shopId()}/sections/${shop_section_id}`, { body: new URLSearchParams({ title }) }))));

  server.tool("create_receipt_shipment", "Add tracking to an order; Etsy emails the buyer. Printify pushes tracking for its own orders, so use this only "
    + "when that sync failed or for an order Printify did not fulfil. Does nothing if the receipt already has this tracking code.", {
    receipt_id: id("receipt id"),
    tracking_code: z.string().trim().min(1),
    carrier_name: z.string().trim().min(1).describe("Carrier, e.g. usps, ups, fedex, dhl"),
    note_to_buyer: z.string().optional(),
    send_bcc: z.boolean().optional().describe("Copy the shop owner on the buyer email"),
  }, ({ receipt_id, ...shipment }) => run(async () => {
    const path = `/shops/${await shopId()}/receipts/${receipt_id}`;
    const receipt = slimReceipt(await etsy<RawReceipt>("GET", path));
    if (receipt.shipments.some((existing) => existing.trackingCode === shipment.tracking_code)) {
      return { skipped: "The receipt already has this tracking code.", receipt };
    }
    return slimReceipt(await etsy<RawReceipt>("POST", `${path}/tracking`, { body: JSON.stringify(shipment) }));
  }));

  server.tool("etsy_list_operations", "Browse the 105 Etsy Open API v3 operations. Without search, returns every id, route, and scope; "
    + "with search (matches id, path, tag, or summary, e.g. 'return policy'), adds parameters and body fields.", {
    search: z.string().optional(),
  }, ({ search }) => run(async () => searchOperations(search)));

  server.tool("etsy_call", "Run any Etsy operation by id, with raw Etsy responses. shop_id defaults to DevApparelShop. "
    + "Put path and query parameters in params and the request body in body. A few operations are blocked; etsy_list_operations says which and why.", {
    operation_id: z.string().min(1),
    params: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
    body: z.record(z.string(), z.unknown()).optional().describe("Form or JSON body; arrays are comma-joined for form endpoints"),
  }, ({ operation_id, params, body }) => run(async () => {
    const op = findOperation(operation_id);
    const withShop = op.pathParams.includes("shop_id") && params?.shop_id === undefined ? { ...params, shop_id: await shopId() } : params;
    const call = buildCall(op, withShop, body);
    return etsy(call.method, call.path, { query: call.query, body: call.body });
  }));

  server.tool("etsy_check_scopes", "Show the OAuth scopes an operation needs (or that this server requests), and with held=true, "
    + "the scopes the current token actually carries and which are missing. Use it to explain a 403.", {
    operation_id: z.string().optional(),
    held: z.boolean().optional().describe("Ask Etsy which scopes the token holds (default false)"),
  }, ({ operation_id, held }) => run(async () => {
    const needed: readonly string[] = operation_id ? findOperation(operation_id).scopes : SCOPES;
    const report = operation_id ? { operation: operation_id, needs: needed } : { requested: needed };
    if (!held) return report;
    const token = await session().accessToken();
    const result = await etsy<{ scopes?: string[] }>("POST", "/scopes", { body: new URLSearchParams({ token }) });
    const holds = result.scopes ?? [];
    return { ...report, holds, missing: needed.filter((scope) => !holds.includes(scope)) };
  }));

  return server;
}
