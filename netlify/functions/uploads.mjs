import { getStore } from "@netlify/blobs";
import tripData from "../../app/tripData.json" with { type: "json" };
import { createUploadHandler } from "../lib/uploads.mjs";

export default async function handler(request) {
  return createUploadHandler({
    getStore: () => getStore({ name: "our-world-uploads", consistency: "strong" }),
    password: process.env.UPLOAD_PASSWORD,
    locations: tripData.locations,
  })(request);
}
