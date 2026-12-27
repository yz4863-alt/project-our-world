export type Photo = {
  id: string;
  title: string;
  src: string;
  thumb: string;
  caption: string;
  sourceName: string;
};

export type Location = {
  id: string;
  name: string;
  country: string;
  region: string;
  lat: number;
  lng: number;
  visitedBy: string;
  photos: Photo[];
};

export type UploadRecord = { id: string; location: Omit<Location, "photos">; photo: Photo };

export function mergeUploads(base: Location[], uploads: UploadRecord[]): Location[] {
  const locations = new Map(base.map((place) => [place.id, { ...place, photos: [...place.photos] }]));
  for (const upload of uploads) {
    const place = locations.get(upload.location.id) ?? { ...upload.location, photos: [] };
    if (!place.photos.some((photo) => photo.id === upload.photo.id)) place.photos.push(upload.photo);
    locations.set(place.id, place);
  }
  return [...locations.values()];
}
