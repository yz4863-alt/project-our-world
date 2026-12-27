async function readRecords(store, prefix) {
  const records = [];
  for await (const page of store.list({ prefix, paginate: true })) {
    for (let i = 0; i < page.blobs.length; i += 20) {
      records.push(...await Promise.all(page.blobs.slice(i, i + 20).map(({ key }) => store.get(key, { type: "json" }))));
    }
  }
  return records.filter(Boolean);
}

export async function readGallery(store, originals) {
  const [uploads, removed, orders] = await Promise.all([
    readRecords(store, "entries/"), readRecords(store, "removed/"), readRecords(store, "orders/"),
  ]);
  uploads.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const places = new Map(originals.map((place) => [place.id, { ...place, photos: [...(place.photos ?? [])] }]));
  for (const upload of uploads) {
    const place = places.get(upload.location.id) ?? { ...upload.location, photos: [] };
    if (!place.photos.some((photo) => photo.id === upload.photo.id)) place.photos.push(upload.photo);
    places.set(place.id, place);
  }
  for (const item of removed) {
    const place = places.get(item.locationId);
    if (place) place.photos = place.photos.filter((photo) => photo.id !== item.photoId);
  }
  for (const order of orders) {
    const place = places.get(order.locationId);
    if (!place) continue;
    const remaining = new Map(place.photos.map((photo) => [photo.id, photo]));
    const sorted = [];
    for (const id of order.photoIds) {
      if (remaining.has(id)) { sorted.push(remaining.get(id)); remaining.delete(id); }
    }
    place.photos = [...sorted, ...remaining.values()];
  }
  return { uploads, locations: [...places.values()].filter((place) => place.photos.length > 0) };
}
