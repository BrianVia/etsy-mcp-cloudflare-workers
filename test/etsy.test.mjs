import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  authorizeUrl, base64url, buildCall, findOperation, formBody, searchOperations, listingUpdateForm, money, parseTokenResponse,
  slimInventory, slimListing, slimReceipt, slimShippingProfile, slimShop,
} from "../src/etsy.ts";

const usd = (amount) => ({ amount, divisor: 100, currency_code: "USD" });

describe("money", () => {
  test("divides by the divisor and keeps the currency", () => {
    assert.equal(money(usd(2599)), "25.99 USD");
    assert.equal(money({ amount: 0, divisor: 100, currency_code: "USD" }), "0.00 USD");
    assert.equal(money(undefined), null);
  });
});

describe("slimReceipt", () => {
  test("maps totals, line items, variations, and shipments", () => {
    const receipt = slimReceipt({
      receipt_id: 11, status: "Completed", name: "Ada", is_paid: true, is_shipped: true, create_timestamp: 1_700_000_000,
      city: "Reston", state: "VA", zip: "20190", country_iso: "US", grandtotal: usd(3198), message_from_buyer: "",
      is_gift: false, gift_message: "ignored",
      transactions: [{ transaction_id: 5, listing_id: 9, title: "Dev Tee", quantity: 2, price: usd(1599), sku: "",
        variations: [{ formatted_name: "Size", formatted_value: "L" }] }],
      shipments: [{ receipt_shipping_id: 3, carrier_name: "usps", tracking_code: "9400", shipment_notification_timestamp: 1_700_086_400 }],
    });
    assert.equal(receipt.total, "31.98 USD");
    assert.equal(receipt.createdAt, "2023-11-14T22:13:20.000Z");
    assert.deepEqual(receipt.shipTo, { city: "Reston", state: "VA", zip: "20190", country: "US" });
    assert.equal(receipt.messageFromBuyer, null);
    assert.equal(receipt.giftMessage, null);
    assert.deepEqual(receipt.items, [{ transactionId: 5, listingId: 9, productId: null, title: "Dev Tee", quantity: 2,
      price: "15.99 USD", sku: null, variations: ["Size: L"], shippedAt: null }]);
    assert.deepEqual(receipt.shipments, [{ shipmentId: 3, carrier: "usps", trackingCode: "9400", notifiedAt: "2023-11-15T22:13:20.000Z" }]);
  });
});

describe("slimListing", () => {
  const raw = { listing_id: 9, title: "Dev Tee", tags: ["dev"], price: usd(1599), description: "Soft", images: [
    { listing_image_id: 1, rank: 1, url_fullxfull: "https://i.etsystatic.com/1.jpg", alt_text: "" }] };

  test("omits heavy fields in summary form", () => {
    assert.deepEqual(Object.keys(slimListing(raw)), ["listingId", "title", "state", "url", "price", "quantity", "tags", "views", "favorites", "updatedAt"]);
  });

  test("includes description and images in full form, inventory only when present", () => {
    const listing = slimListing(raw, true);
    assert.equal(listing.description, "Soft");
    assert.deepEqual(listing.images, [{ listingImageId: 1, rank: 1, url: "https://i.etsystatic.com/1.jpg", altText: null }]);
    assert.equal("inventory" in listing, false);
  });
});

describe("slimInventory", () => {
  test("drops deleted products and flattens property values", () => {
    const products = slimInventory({ products: [
      { product_id: 1, sku: "TEE-L", property_values: [{ property_name: "Size", values: ["L"] }, { property_name: "Color", values: ["Black"] }],
        offerings: [{ price: usd(1599), quantity: 999, is_enabled: true }] },
      { product_id: 2, is_deleted: true },
    ] });
    assert.deepEqual(products, [{ productId: 1, sku: "TEE-L", properties: { Size: "L", Color: "Black" },
      offerings: [{ price: "15.99 USD", quantity: 999, enabled: true }] }]);
  });
});

describe("slimShippingProfile", () => {
  test("maps destinations and hides Etsy's 'none' region", () => {
    const profile = slimShippingProfile({ shipping_profile_id: 4, title: "Printify", origin_country_iso: "US",
      shipping_profile_destinations: [{ destination_country_iso: "US", destination_region: "none", primary_cost: usd(475), secondary_cost: usd(250) }] });
    assert.deepEqual(profile.destinations, [{ country: "US", region: null, primaryCost: "4.75 USD", secondaryCost: "2.50 USD",
      carrierId: null, mailClass: null, deliveryDays: { min: null, max: null } }]);
  });
});

describe("slimShop", () => {
  test("defaults vacation to false and converts the created date", () => {
    const shop = slimShop({ shop_id: 1, shop_name: "DevApparel", create_date: 1_600_000_000 });
    assert.equal(shop.isVacation, false);
    assert.equal(shop.createdAt, "2020-09-13T12:26:40.000Z");
  });
});

describe("listingUpdateForm", () => {
  test("trims, dedupes, and comma-joins tags", () => {
    const form = listingUpdateForm({ title: "  Dev Tee ", tags: ["git  push", "git push", " vim ", ""] });
    assert.equal(form.toString(), "title=Dev+Tee&tags=git+push%2Cvim");
  });

  test("sends shop_section_id on its own", () => {
    assert.equal(listingUpdateForm({ shop_section_id: 42 }).toString(), "shop_section_id=42");
  });

  test("rejects out-of-bounds input before calling Etsy", () => {
    assert.throws(() => listingUpdateForm({}), /at least one/);
    assert.throws(() => listingUpdateForm({ title: "x".repeat(141) }), /1-140/);
    assert.throws(() => listingUpdateForm({ tags: Array.from({ length: 14 }, (_, i) => `t${i}`) }), /at most 13/);
    assert.throws(() => listingUpdateForm({ tags: ["a".repeat(21)] }), /Invalid tags/);
    assert.throws(() => listingUpdateForm({ tags: ["c++, rust"] }), /Invalid tags.*: c\+\+, rust$/);
  });
});

describe("oauth helpers", () => {
  test("base64url has no padding or unsafe characters", () => {
    assert.equal(base64url(new Uint8Array([251, 255, 254])), "-__-");
  });

  test("authorizeUrl sends PKCE S256 and space-separated scopes", () => {
    const url = new URL(authorizeUrl("key", "https://etsy.brianvia.com/oauth/callback", "st", "ch"));
    assert.equal(url.origin + url.pathname, "https://www.etsy.com/oauth/connect");
    assert.equal(url.searchParams.get("scope"), "shops_r shops_w listings_r listings_w listings_d transactions_r transactions_w address_r email_r profile_r");
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.equal(url.searchParams.get("redirect_uri"), "https://etsy.brianvia.com/oauth/callback");
  });

  test("parseTokenResponse returns the rotated pair or a readable error", () => {
    assert.deepEqual(parseTokenResponse(200, { access_token: "1.a", refresh_token: "1.r", expires_in: 3600 }),
      { access: "1.a", refresh: "1.r", expiresIn: 3600 });
    assert.throws(() => parseTokenResponse(400, { error: "invalid_grant", error_description: "Key not active." }), /^Error: Etsy token request failed: Key not active\.$/);
    assert.throws(() => parseTokenResponse(200, { access_token: "1.a" }), /HTTP 200/);
  });
});

describe("etsy_call catalogue", () => {
  test("fills path params and keeps spec query params", () => {
    const call = buildCall(findOperation("getShopReceipts"), { shop_id: 37761560, was_paid: true, limit: 5 });
    assert.deepEqual(call, { method: "GET", path: "/shops/37761560/receipts", query: { was_paid: true, limit: 5 }, body: undefined });
  });

  test("rejects unknown params, missing path params, and bodies on GETs", () => {
    assert.throws(() => buildCall(findOperation("getShopReceipts"), { shop_id: 1, wasPaid: true }), /no query parameter wasPaid/);
    assert.throws(() => buildCall(findOperation("getShopReceipts"), {}), /needs path parameter shop_id/);
    assert.throws(() => buildCall(findOperation("getShop"), { shop_id: 1 }, { title: "x" }), /takes no body/);
    assert.throws(() => findOperation("nope"), /Unknown operation nope/);
  });

  test("blocks listing deletes and routes shipments to the guarded tool", () => {
    assert.throws(() => buildCall(findOperation("deleteListing"), { listing_id: 1 }), /deleteListing is blocked: .*Brian/);
    assert.throws(() => buildCall(findOperation("createReceiptShipment"), { shop_id: 1, receipt_id: 2 }, {}), /create_receipt_shipment/);
  });

  test("encodes each body the way the spec says", () => {
    const form = buildCall(findOperation("updateShopSection"), { shop_id: 1, shop_section_id: 2 }, { title: "Tees" });
    assert.equal(form.body.toString(), "title=Tees");
    const json = buildCall(findOperation("updateListingInventory"), { listing_id: 3 }, { products: [] });
    assert.equal(json.body, '{"products":[]}');
    assert.equal(formBody({ tags: ["a", "b"], is_taxable: false, skip: undefined }).toString(), "tags=a%2Cb&is_taxable=false");
  });

  test("search returns details only when filtering", () => {
    assert.equal(searchOperations().length, 105);
    const [hit] = searchOperations("createShopSection");
    assert.deepEqual([hit.route, hit.body], ["POST /shops/{shop_id}/sections", { encoding: "form", fields: ["title"] }]);
    assert.equal(searchOperations("deleteListing").find((op) => op.id === "deleteListing").blocked.includes("Brian"), true);
  });
});
