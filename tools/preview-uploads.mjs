import { createServer } from "node:http";
import { readFile, stat, mkdir } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { BlobsServer } from "@netlify/blobs/server";
import { getStore } from "@netlify/blobs";
import { createUploadHandler, MAX_IMAGE_BYTES } from "../netlify/lib/uploads.mjs";
import tripData from "../app/tripData.json" with { type: "json" };

// Local-only storage. Production uses Netlify's managed store in the Function.
export async function startPreview({ port = 4177, directory = ".upload-preview", password = process.env.UPLOAD_PASSWORD, fetchPlaces } = {}) {
  const root = resolve("dist/client");
  await stat(resolve(root, "index.html"));
  await mkdir(directory, { recursive: true });
  const token = randomUUID();
  const blobs = new BlobsServer({ directory: resolve(directory), token });
  const address = await blobs.start();
  const store = getStore({ name: "our-world-uploads", siteID: "local-preview", token, edgeURL: `http://localhost:${address.port}`, uncachedEdgeURL: `http://localhost:${address.port}`, consistency: "strong" });
  const handler = createUploadHandler({ getStore: () => store, password, locations: tripData.locations, fetchPlaces });
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".json": "application/json", ".rsc": "text/x-component", ".svg": "image/svg+xml" };
  const server = createServer(async (incoming, outgoing) => {
    try {
      const url = new URL(incoming.url, `http://localhost:${server.address().port}`);
      if (url.pathname === "/.netlify/functions/uploads") {
        const chunks = [];
        let size = 0;
        for await (const chunk of incoming) {
          size += chunk.length;
          if (size > MAX_IMAGE_BYTES + 20000) { outgoing.writeHead(413); outgoing.end(); return; }
          chunks.push(chunk);
        }
        const request = new Request(url, { method: incoming.method, headers: incoming.headers, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) });
        const response = await handler(request);
        outgoing.writeHead(response.status, Object.fromEntries(response.headers));
        outgoing.end(Buffer.from(await response.arrayBuffer()));
        return;
      }
      const path = resolve(root, `.${decodeURIComponent(url.pathname === "/" ? "/index.html" : url.pathname)}`);
      if (!path.startsWith(root + sep)) { outgoing.writeHead(403); outgoing.end(); return; }
      const data = await readFile(path);
      outgoing.writeHead(200, { "Content-Type": types[extname(path)] ?? "application/octet-stream" });
      outgoing.end(data);
    } catch { outgoing.writeHead(404); outgoing.end("Not found"); }
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(port, "127.0.0.1", resolve); }).catch(async (error) => { await blobs.stop(); throw error; });
  return { url: `http://localhost:${server.address().port}`, close: async () => { await new Promise((resolve) => server.close(resolve)); await blobs.stop(); } };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.env.UPLOAD_PASSWORD) throw new Error("Set UPLOAD_PASSWORD before starting the upload preview.");
  const preview = await startPreview({ port: Number(process.env.PORT || 4177) });
  console.log(`Upload preview: ${preview.url} (local photos only)`);
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, async () => { await preview.close(); process.exit(0); });
}
