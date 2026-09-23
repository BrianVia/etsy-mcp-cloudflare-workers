import { OPERATIONS, type Operation } from "./operations.ts";

export const API_BASE = "https://api.etsy.com/v3/application";
export const TOKEN_URL = "https://api.etsy.com/v3/public/oauth/token";
export const AUTHORIZE_URL = "https://www.etsy.com/oauth/connect";
/** Distro's locked grant. listings_d is granted but unusable here: etsy_call blocks deleteListing. */
export const SCOPES = [
  "shops_r", "shops_w", "listings_r", "listings_w", "listings_d",
  "transactions_r", "transactions_w", "address_r", "email_r", "profile_r",
] as const;

type Money = { amount?: number; divisor?: number; currency_code?: string };
type Image = { listing_image_id?: number; rank?: number; url_fullxfull?: string; alt_text?: string | null };
type Offering = { price?: Money; quantity?: number; is_enabled?: boolean };
type Product = {
  product_id?: number; sku?: string; is_deleted?: boolean;
  property_values?: { property_name?: string; values?: string[] }[];
  offerings?: Offering[];
};
type Inventory = { products?: Product[] };

export type RawShop = {
  shop_id?: number; shop_name?: string; title?: string | null; url?: string; currency_code?: string;
  listing_active_count?: number; transaction_sold_count?: number; review_count?: number | null;
  review_average?: number | null; is_vacation?: boolean; vacation_message?: string | null;
  announcement?: string | null; create_date?: number;
};
export type RawReceipt = {
  receipt_id?: number; status?: string; name?: string; buyer_user_id?: number;
  city?: string | null; state?: string | null; zip?: string | null; country_iso?: string | null;
  is_paid?: boolean; is_shipped?: boolean; message_from_buyer?: string | null; is_gift?: boolean;
  gift_message?: string | null; create_timestamp?: number; update_timestamp?: number;
  grandtotal?: Money; subtotal?: Money; total_shipping_cost?: Money; total_tax_cost?: Money; discount_amt?: Money;
  shipments?: {
    receipt_shipping_id?: number | null; carrier_name?: string; tracking_code?: string;
    shipment_notification_timestamp?: number;
  }[];
  transactions?: {
    transaction_id?: number; listing_id?: number; product_id?: number; title?: string; quantity?: number;
    price?: Money; sku?: string; shipped_timestamp?: number | null;
    variations?: { formatted_name?: string; formatted_value?: string }[];
  }[];
};
export type RawListing = {
  listing_id?: number; title?: string; description?: string; state?: string; url?: string;
  tags?: string[]; materials?: string[]; price?: Money; quantity?: number; skus?: string[];
  views?: number; num_favorers?: number; shipping_profile_id?: number | null; shop_section_id?: number | null; taxonomy_id?: number | null;
  created_timestamp?: number; updated_timestamp?: number; images?: Image[]; inventory?: Inventory;
};
export type RawShippingProfile = {
  shipping_profile_id?: number; title?: string | null; origin_country_iso?: string; origin_postal_code?: string | null;
  min_processing_days?: number | null; max_processing_days?: number | null; profile_type?: string;
  shipping_profile_destinations?: {
    destination_country_iso?: string; destination_region?: string; primary_cost?: Money; secondary_cost?: Money;
    shipping_carrier_id?: number; mail_class?: string | null; min_delivery_days?: number | null; max_delivery_days?: number | null;
  }[];
  shipping_profile_upgrades?: { upgrade_name?: string; type?: string; price?: Money; secondary_price?: Money }[];
};

export type RawSection = { shop_section_id?: number; title?: string; rank?: number; active_listing_count?: number };

export const money = (value: Money | undefined) =>
  value?.amount === undefined || !value.divisor ? null : `${(value.amount / value.divisor).toFixed(2)} ${value.currency_code ?? ""}`.trim();
export const iso = (seconds: number | null | undefined) => seconds ? new Date(seconds * 1000).toISOString() : null;

export const slimShop = (s: RawShop) => ({
  shopId: s.shop_id ?? null, name: s.shop_name ?? null, title: s.title ?? null, url: s.url ?? null,
  currency: s.currency_code ?? null, activeListings: s.listing_active_count ?? null, sold: s.transaction_sold_count ?? null,
  reviews: s.review_count ?? null, reviewAverage: s.review_average ?? null, isVacation: s.is_vacation ?? false,
  vacationMessage: s.vacation_message ?? null, announcement: s.announcement ?? null, createdAt: iso(s.create_date),
});

export const slimSection = (s: RawSection) => ({
  shopSectionId: s.shop_section_id ?? null, title: s.title ?? null, rank: s.rank ?? null, activeListings: s.active_listing_count ?? null,
});

export const slimReceipt = (r: RawReceipt) => ({
  receiptId: r.receipt_id ?? null, status: r.status ?? null, buyer: r.name ?? null, buyerUserId: r.buyer_user_id ?? null,
  shipTo: { city: r.city ?? null, state: r.state ?? null, zip: r.zip ?? null, country: r.country_iso ?? null },
  isPaid: r.is_paid ?? false, isShipped: r.is_shipped ?? false,
  createdAt: iso(r.create_timestamp), updatedAt: iso(r.update_timestamp),
  total: money(r.grandtotal), subtotal: money(r.subtotal), shipping: money(r.total_shipping_cost),
  tax: money(r.total_tax_cost), discount: money(r.discount_amt),
  messageFromBuyer: r.message_from_buyer || null, giftMessage: r.is_gift ? r.gift_message || null : null,
  items: (r.transactions ?? []).map((t) => ({
    transactionId: t.transaction_id ?? null, listingId: t.listing_id ?? null, productId: t.product_id ?? null,
    title: t.title ?? null, quantity: t.quantity ?? null, price: money(t.price), sku: t.sku || null,
    variations: (t.variations ?? []).map((v) => `${v.formatted_name}: ${v.formatted_value}`),
    shippedAt: iso(t.shipped_timestamp),
  })),
  shipments: slimShipments(r),
});

export const slimShipments = (r: RawReceipt) => (r.shipments ?? []).map((s) => ({
  shipmentId: s.receipt_shipping_id ?? null, carrier: s.carrier_name ?? null,
  trackingCode: s.tracking_code ?? null, notifiedAt: iso(s.shipment_notification_timestamp),
}));

export const slimListing = (l: RawListing, full = false) => ({
  listingId: l.listing_id ?? null, title: l.title ?? null, state: l.state ?? null, url: l.url ?? null,
  price: money(l.price), quantity: l.quantity ?? null, tags: l.tags ?? [], views: l.views ?? null,
  favorites: l.num_favorers ?? null, updatedAt: iso(l.updated_timestamp),
  ...(full ? {
    description: l.description ?? null, materials: l.materials ?? [], skus: l.skus ?? [],
    shippingProfileId: l.shipping_profile_id ?? null, shopSectionId: l.shop_section_id ?? null, taxonomyId: l.taxonomy_id ?? null, createdAt: iso(l.created_timestamp),
    images: (l.images ?? []).map(slimImage),
    ...(l.inventory ? { inventory: slimInventory(l.inventory) } : {}),
  } : {}),
});

export const slimImage = (i: Image) => ({
  listingImageId: i.listing_image_id ?? null, rank: i.rank ?? null, url: i.url_fullxfull ?? null, altText: i.alt_text || null,
});

export const slimInventory = (inventory: Inventory) => (inventory.products ?? []).filter((p) => !p.is_deleted).map((p) => ({
  productId: p.product_id ?? null, sku: p.sku || null,
  properties: Object.fromEntries((p.property_values ?? []).map((v) => [v.property_name ?? "?", (v.values ?? []).join(", ")])),
  offerings: (p.offerings ?? []).map((o) => ({ price: money(o.price), quantity: o.quantity ?? null, enabled: o.is_enabled ?? null })),
}));

export const slimShippingProfile = (p: RawShippingProfile) => ({
  shippingProfileId: p.shipping_profile_id ?? null, title: p.title ?? null, type: p.profile_type ?? null,
  origin: { country: p.origin_country_iso ?? null, postalCode: p.origin_postal_code ?? null },
  processingDays: { min: p.min_processing_days ?? null, max: p.max_processing_days ?? null },
  destinations: (p.shipping_profile_destinations ?? []).map((d) => ({
    country: d.destination_country_iso || null, region: d.destination_region && d.destination_region !== "none" ? d.destination_region : null,
    primaryCost: money(d.primary_cost), secondaryCost: money(d.secondary_cost), carrierId: d.shipping_carrier_id ?? null,
    mailClass: d.mail_class ?? null, deliveryDays: { min: d.min_delivery_days ?? null, max: d.max_delivery_days ?? null },
  })),
  upgrades: (p.shipping_profile_upgrades ?? []).map((u) => ({
    name: u.upgrade_name ?? null, type: u.type ?? null, price: money(u.price), secondaryPrice: money(u.secondary_price),
  })),
});

const TAG = /^[\p{L}\p{N}\s\-'™©®]+$/u;

/** Validates the SEO fields an update may touch and encodes them as Etsy's form body. */
export function listingUpdateForm(update: { title?: string; description?: string; tags?: string[]; shop_section_id?: number | string }): URLSearchParams {
  const form = new URLSearchParams();
  if (update.shop_section_id !== undefined) form.set("shop_section_id", String(update.shop_section_id));
  if (update.title !== undefined) {
    const title = update.title.trim();
    if (!title || title.length > 140) throw new Error("title must be 1-140 characters.");
    form.set("title", title);
  }
  if (update.description !== undefined) {
    if (!update.description.trim()) throw new Error("description must not be empty.");
    form.set("description", update.description);
  }
  if (update.tags !== undefined) {
    const tags = [...new Set(update.tags.map((tag) => tag.trim().replace(/\s+/g, " ")).filter(Boolean))];
    if (tags.length > 13) throw new Error(`Etsy allows at most 13 tags; got ${tags.length}.`);
    const bad = tags.filter((tag) => tag.length > 20 || !TAG.test(tag));
    if (bad.length) throw new Error(`Invalid tags (max 20 chars; letters, numbers, spaces, - ' ™ © ®): ${bad.join(", ")}`);
    form.set("tags", tags.join(","));
  }
  if ([...form.keys()].length === 0) throw new Error("Provide at least one of title, description, tags, or shop_section_id.");
  return form;
}

export const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export const authorizeUrl = (clientId: string, redirectUri: string, state: string, challenge: string) =>
  `${AUTHORIZE_URL}?${new URLSearchParams({
    response_type: "code", client_id: clientId, redirect_uri: redirectUri, scope: SCOPES.join(" "),
    state, code_challenge: challenge, code_challenge_method: "S256",
  })}`;

export type TokenGrant = { access: string; refresh: string; expiresIn: number };

export function parseTokenResponse(status: number, body: unknown): TokenGrant {
  const b = (body ?? {}) as Record<string, unknown>;
  if (status >= 200 && status < 300 && typeof b.access_token === "string" && typeof b.refresh_token === "string") {
    return { access: b.access_token, refresh: b.refresh_token, expiresIn: typeof b.expires_in === "number" ? b.expires_in : 3600 };
  }
  const detail = typeof b.error_description === "string" ? b.error_description : typeof b.error === "string" ? b.error : `HTTP ${status}`;
  throw new Error(`Etsy token request failed: ${detail.replace(/\.+$/, "")}.`);
}

/** Operations etsy_call refuses, with where to go instead. Everything else in the catalogue is callable. */
export const BLOCKED: Record<string, string> = {
  deleteListing: "Deleting a listing needs an explicit ask from Brian. Delete it in Etsy's shop manager instead.",
  createReceiptShipment: "Use create_receipt_shipment, which skips tracking codes the receipt already has.",
  uploadListingImage: "Use upload_listing_image.",
  uploadListingFile: "File uploads are not supported.",
  uploadListingVideo: "Video uploads are not supported.",
};

type Scalar = string | number | boolean;

export function findOperation(id: string): Operation {
  const op = OPERATIONS.find((candidate) => candidate.id === id);
  if (!op) throw new Error(`Unknown operation ${id}. Search with etsy_list_operations.`);
  return op;
}

export function searchOperations(search?: string) {
  const needle = search?.toLowerCase();
  const hits = needle
    ? OPERATIONS.filter((op) => [op.id, op.path, op.tag, op.summary].some((field) => field.toLowerCase().includes(needle)))
    : OPERATIONS;
  return hits.map((op) => ({
    id: op.id, route: `${op.method} ${op.path}`, scopes: op.scopes,
    ...(needle ? {
      summary: op.summary, pathParams: op.pathParams, queryParams: op.queryParams,
      body: op.body ? { encoding: op.body, fields: op.bodyFields } : null, required: op.required,
    } : {}),
    ...(BLOCKED[op.id] ? { blocked: BLOCKED[op.id] } : {}),
  }));
}

/** Turns catalogue params into a concrete request: path params filled, the rest checked against the spec's query params. */
export function buildCall(op: Operation, params: Record<string, Scalar> = {}, body?: Record<string, unknown>) {
  if (BLOCKED[op.id]) throw new Error(`${op.id} is blocked: ${BLOCKED[op.id]}`);
  const query = { ...params };
  const path = op.path.replace(/\{(\w+)\}/g, (_, name: string) => {
    if (query[name] === undefined) throw new Error(`${op.id} needs path parameter ${name}.`);
    const value = encodeURIComponent(String(query[name]));
    delete query[name];
    return value;
  });
  const unknown = Object.keys(query).filter((key) => !op.queryParams.includes(key));
  if (unknown.length) throw new Error(`${op.id} has no query parameter ${unknown.join(", ")}. It accepts: ${op.queryParams.join(", ") || "none"}.`);
  if (body !== undefined && !op.body) throw new Error(`${op.id} takes no body.`);
  return { method: op.method, path, query, body: body === undefined ? undefined : op.body === "json" ? JSON.stringify(body) : formBody(body) };
}

/** Etsy's form endpoints take arrays as comma-separated strings. */
export function formBody(body: Record<string, unknown>): URLSearchParams {
  const form = new URLSearchParams();
  for (const [key, value] of Object.entries(body)) {
    if (value === undefined || value === null) continue;
    form.set(key, Array.isArray(value) ? value.join(",") : typeof value === "object" ? JSON.stringify(value) : String(value));
  }
  return form;
}
