import { timingSafeEqual } from "node:crypto";
import { readGallery } from "./gallery.mjs";

export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const textField = (value, max, required = true) => {
  if (typeof value !== "string" || value.length > max || (required && !value.trim())) fail("Please check the location and caption.");
  return value.trim();
};

export function createUploadHandler({ getStore, password, locations, fetchPlaces = fetch }) {
  return async (request) => {
    try {
      const url = new URL(request.url);
      const action = url.searchParams.get("action") ?? "list";
      if (request.method === "GET" && action === "list") {
        return json(await readGallery(getStore(), locations));
      }
      if (request.method === "GET" && action === "image") {
        const id = url.searchParams.get("id") ?? "";
        if (!UUID.test(id)) fail("Photo not found.", 404);
        const image = await getStore().get(`images/${id}`, { type: "arrayBuffer" });
        if (!image) fail("Photo not found.", 404);
        return new Response(image, { headers: { "Content-Type": "image/jpeg", "X-Content-Type-Options": "nosniff", "Cache-Control": "public, max-age=31536000, immutable" } });
      }
      if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
      if (!password) fail("Uploads are not configured yet. Set UPLOAD_PASSWORD in Netlify.", 503);
      const supplied = Buffer.from(request.headers.get("x-upload-password") ?? "");
      const expected = Buffer.from(password);
      if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) fail("Wrong password.", 401);
      const origin = request.headers.get("origin");
      if (origin && origin !== url.origin) fail("This upload must come from this site.", 403);
      if (action === "auth") return json({ ok: true });
      if (action === "remove" || action === "reorder") {
        const bodyText = await request.text();
        if (bodyText.length > 64000) fail("Too many photos in this request.", 413);
        let body;
        try { body = JSON.parse(bodyText); } catch { fail("Invalid photo edit."); }
        if (!body || typeof body !== "object") fail("Invalid photo edit.");
        const locationId = textField(body.locationId, 160);
        if (!/^[a-zA-Z0-9_-]+$/.test(locationId)) fail("Invalid location ID.");
        const store = getStore();
        const gallery = await readGallery(store, locations);
        const place = gallery.locations.find((item) => item.id === locationId);
        if (action === "remove") {
          const photoId = textField(body.photoId, 160);
          if (!/^[a-zA-Z0-9_-]+$/.test(photoId)) fail("Invalid photo ID.");
          const key = `removed/${locationId}/${photoId}`;
          const alreadyRemoved = await store.get(key, { type: "json" });
          if (!alreadyRemoved && !place?.photos.some((photo) => photo.id === photoId)) fail("Photo not found. Refresh and try again.", 404);
          // Persist removals separately so uploads and reordered lists cannot resurrect a photo.
          await store.setJSON(key, { locationId, photoId }, { onlyIfNew: true });
        } else {
          if (!place) fail("This pin no longer has photos.", 409);
          const ids = body.photoIds;
          if (!Array.isArray(ids) || new Set(ids).size !== ids.length || ids.length !== place.photos.length || ids.some((id) => !place.photos.some((photo) => photo.id === id))) {
            fail("The photos have changed. Close this menu and reopen it to rearrange the latest photos.", 409);
          }
          await store.setJSON(`orders/${locationId}`, { locationId, photoIds: ids });
        }
        return json(await readGallery(store, locations));
      }
      if (action === "search") {
        const query = (url.searchParams.get("q") ?? "").trim();
        if (query.length < 2 || query.length > 160) fail("Enter a place name between 2 and 160 characters.");
        const result = await fetchPlaces(`https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=6&lang=en`, { signal: AbortSignal.timeout(10000) });
        if (!result.ok) fail("Location search is unavailable. Try coordinates instead.", 502);
        const data = await result.json();
        const places = (data.features ?? []).map(({ properties: p, geometry }) => ({
          id: `osm-${p.osm_type}-${p.osm_id}`,
          name: p.name || p.city || p.locality || p.county,
          country: p.country || "",
          region: p.state || p.country || "",
          lat: geometry?.coordinates?.[1],
          lng: geometry?.coordinates?.[0],
          visitedBy: "Jason + Ania",
        })).filter((p) => p.name && Number.isFinite(p.lat) && Number.isFinite(p.lng));
        return json({ places });
      }
      if (action !== "upload") fail("Unknown request.", 404);
      if (Number(request.headers.get("content-length")) > MAX_IMAGE_BYTES + 20000) fail("Photo is too large.", 413);
      const form = await request.formData();
      if (form.getAll("photo").length !== 1) fail("Choose exactly one photo.");
      const id = form.get("id");
      if (typeof id !== "string" || !UUID.test(id)) fail("Invalid upload ID.");
      const image = form.get("photo");
      if (!(image instanceof Blob) || image.type !== "image/jpeg" || image.size < 4 || image.size > MAX_IMAGE_BYTES) fail("Choose one photo, up to 3 MB after resizing.");
      const bytes = new Uint8Array(await image.arrayBuffer());
      if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff || bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) fail("The photo must be a JPEG image.");
      let place;
      try { place = JSON.parse(form.get("location")); } catch { fail("Invalid location."); }
      if (!place || typeof place !== "object") fail("Invalid location.");
      const known = locations.find((location) => location.id === place.id);
      const lat = known?.lat ?? place.lat;
      const lng = known?.lng ?? place.lng;
      if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) fail("Latitude must be -90 to 90; longitude must be -180 to 180.");
      const locationId = textField(known?.id ?? place.id, 160);
      if (!/^[a-zA-Z0-9_-]+$/.test(locationId)) fail("Invalid location ID.");
      const location = {
        id: locationId, name: textField(known?.name ?? place.name, 120),
        country: textField(known?.country ?? place.country, 120, false),
        region: textField(known?.region ?? place.region ?? "", 120, false),
        lat, lng, visitedBy: "Jason + Ania",
      };
      const caption = textField(form.get("caption"), 2000, false);
      const src = `/.netlify/functions/uploads?action=image&id=${id}`;
      const record = { id, createdAt: new Date().toISOString(), location, photo: { id, title: location.name, src, thumb: src, caption, sourceName: "upload.jpg" } };
      const store = getStore();
      const existing = await store.get(`entries/${id}`, { type: "json" });
      if (existing) return json({ upload: existing });
      // One immutable entry per photo avoids lost updates when visitors upload together.
      await store.set(`images/${id}`, bytes.buffer, { onlyIfNew: true });
      await store.setJSON(`entries/${id}`, record, { onlyIfNew: true });
      return json({ upload: await store.get(`entries/${id}`, { type: "json" }) }, 201);
    } catch (error) {
      return json({ error: error.status ? error.message : "Could not complete the request. Please try again." }, error.status ?? 503);
    }
  };
}
