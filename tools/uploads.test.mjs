import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createUploadHandler } from "../netlify/lib/uploads.mjs";

const place = { id: "shanghai", name: "Shanghai", country: "China", region: "Asia", lat: 31.23, lng: 121.47 };
function setup(options = {}) {
  const entries = new Map();
  const store = {
    async get(key) { return entries.get(key) ?? null; },
    async set(key, value, options) { if (!options?.onlyIfNew || !entries.has(key)) entries.set(key, value); },
    async setJSON(key, value, options) { await this.set(key, value, options); },
    async *list({ prefix }) { yield { blobs: [...entries.keys()].filter((key) => key.startsWith(prefix)).map((key) => ({ key })) }; },
  };
  return { entries, handler: createUploadHandler({ getStore: () => store, password: "test-password", locations: [place], ...options }) };
}
function request(action, { password = "test-password", location = place, id = randomUUID(), caption = "A memory", photo, origin } = {}) {
  const body = new FormData();
  body.set("id", id); body.set("location", JSON.stringify(location)); body.set("caption", caption);
  body.set("photo", photo ?? new Blob([new Uint8Array([255, 216, 255, 224, 255, 217])], { type: "image/jpeg" }), "photo.jpg");
  return new Request(`https://example.com/.netlify/functions/uploads?action=${action}`, { method: "POST", headers: { "x-upload-password": password, ...(origin ? { origin } : {}) }, body });
}

test("requires a fresh server password, even for direct uploads", async () => {
  const { handler, entries } = setup();
  assert.equal((await handler(request("auth", { password: "wrong" }))).status, 401);
  assert.equal((await handler(request("upload", { password: "" }))).status, 401);
  assert.equal((await handler(request("auth"))).status, 200);
  assert.equal((await handler(request("upload", { origin: "https://other.example" }))).status, 403);
  assert.equal(entries.size, 0);
  assert.equal((await setup({ password: undefined }).handler(request("auth"))).status, 503);
});
test("persists independent photos, makes them public, and deduplicates retries", async () => {
  const { handler, entries } = setup();
  const id = randomUUID();
  const response = await handler(request("upload", { id, location: { ...place, name: "Changed", lat: 0 } }));
  assert.equal(response.status, 201);
  const data = await response.json();
  assert.equal(data.upload.location.name, "Shanghai");
  assert.equal(data.upload.location.lat, 31.23);
  assert.equal((await handler(request("upload", { id }))).status, 200);
  const other = await handler(request("upload", { location: { ...place, id: "custom-place", name: "Quiet beach", lat: -30, lng: -70 } }));
  assert.equal(other.status, 201);
  const list = await (await handler(new Request("https://example.com/.netlify/functions/uploads"))).json();
  assert.equal(list.uploads.length, 2);
  assert.equal(entries.size, 4);
  const image = await handler(new Request(`https://example.com${data.upload.photo.src}`));
  assert.equal(image.status, 200);
  assert.equal(image.headers.get("content-type"), "image/jpeg");
  assert.equal((await image.arrayBuffer()).byteLength, 6);
});
test("rejects invalid coordinates, missing names, oversized captions and non-images", async () => {
  const { handler, entries } = setup();
  for (const location of [{ ...place, id: "new", lat: 91 }, { ...place, id: "new", lng: -181 }, { ...place, id: "new", lat: null }, { ...place, id: "new", name: " " }]) {
    assert.equal((await handler(request("upload", { location }))).status, 400);
  }
  assert.equal((await handler(request("upload", { caption: "x".repeat(2001) }))).status, 400);
  assert.equal((await handler(request("upload", { photo: new Blob(["not a photo"], { type: "image/jpeg" }) }))).status, 400);
  assert.equal(entries.size, 0);
});
test("search maps coordinates correctly and handles provider failure", async () => {
  const fetchPlaces = async (url) => {
    assert.match(url, /q=London/);
    return Response.json({ features: [{ properties: { osm_type: "R", osm_id: 1, name: "London", country: "United Kingdom" }, geometry: { coordinates: [-0.12, 51.5] } }] });
  };
  const { handler } = setup({ fetchPlaces });
  const response = await handler(request("search&q=London"));
  const data = await response.json();
  assert.equal(data.places[0].lat, 51.5);
  assert.equal(data.places[0].lng, -0.12);
  assert.equal((await setup({ fetchPlaces: async () => new Response("", { status: 429 }) }).handler(request("search&q=London"))).status, 502);
});

function editRequest(action, body, password = "test-password") {
  return new Request(`https://example.com/.netlify/functions/uploads?action=${action}`, {
    method: "POST", headers: { "x-upload-password": password, "content-type": "application/json" }, body: JSON.stringify(body),
  });
}
test("original photos can be reordered and removed; the last removal hides the pin", async () => {
  const original = { ...place, photos: [{ id: "first" }, { id: "second" }] };
  const { handler } = setup({ locations: [original] });
  const order = { locationId: place.id, photoIds: ["second", "first"] };
  assert.equal((await handler(editRequest("reorder", order, "wrong"))).status, 401);
  assert.equal((await handler(editRequest("remove", { locationId: place.id, photoId: "first" }, "wrong"))).status, 401);
  const ordered = await (await handler(editRequest("reorder", order))).json();
  assert.deepEqual(ordered.locations[0].photos.map((photo) => photo.id), ["second", "first"]);
  const removed = await (await handler(editRequest("remove", { locationId: place.id, photoId: "second" }))).json();
  assert.deepEqual(removed.locations[0].photos.map((photo) => photo.id), ["first"]);
  assert.equal((await handler(editRequest("reorder", order))).status, 409);
  await handler(editRequest("remove", { locationId: place.id, photoId: "first" }));
  const afterReload = await (await handler(new Request("https://example.com/.netlify/functions/uploads"))).json();
  assert.equal(afterReload.locations.length, 0);
  assert.equal(original.photos.length, 2, "Repository photos are not mutated");
  assert.equal((await handler(editRequest("remove", { locationId: place.id, photoId: "first" }))).status, 200, "Retry is idempotent");
  await handler(request("upload"));
  const revived = await (await handler(new Request("https://example.com/.netlify/functions/uploads"))).json();
  assert.equal(revived.locations[0].photos.length, 1, "A new upload does not resurrect removed originals");
});
test("uploaded photos are removable and invalid orders cannot hide photos", async () => {
  const { handler } = setup();
  const id = randomUUID();
  await handler(request("upload", { id }));
  for (const photoIds of [[], [id, id], ["other"]]) {
    assert.equal((await handler(editRequest("reorder", { locationId: place.id, photoIds }))).status, 409);
  }
  assert.equal((await handler(editRequest("remove", { locationId: place.id, photoId: "unknown" }))).status, 404);
  const removed = await (await handler(editRequest("remove", { locationId: place.id, photoId: id }))).json();
  assert.equal(removed.locations.length, 0);
});
