# vinext-starter

## Shared photo uploads on Netlify

The mobile upload button asks for the password again, then offers an existing pin,
place search (Photon/OpenStreetMap), or coordinates with a custom name. It accepts
one photo and an optional caption. Photos are resized to a maximum 2048px edge
and converted to JPEG before uploading. Uploads use a site-wide Netlify Blobs store
and survive redeployments; original repository photos are unchanged.

Before deploying, add `UPLOAD_PASSWORD` in Netlify's project environment variables,
with your chosen site password, available to Functions in the Production context. Redeploy
after setting it. Uploads fail closed when this variable is missing. No Netlify API
token belongs in browser code. Netlify supplies the Blobs credentials to the Function.
Both the initial viewing gate and the upload gate verify this password on the server.
The viewing gate still remembers a successful unlock in this browser; opening the
upload form always requires entering the password again. Keep the password only
in the environment variable, never in source files or build output.

Keep the repository-root build settings in `netlify.toml`: base `.`, command
`pnpm run build`, publish `dist/client`, functions `netlify/functions`. The page is
still statically exported; the `uploads` Function handles authentication, search,
photo storage, and public reads. Do not deploy just the static folder without the
Function. Uploaded photos are public to visitors, as are the existing photos.
Open pages check for new uploads each minute and when returning to the tab, without
resetting the camera. The uploader sees their addition immediately.

Long-press a thumbnail or opened photo (or right-click on desktop) to remove it or
rearrange the pin's photos. Editing asks for the same server-verified password.
Rearranging uses earlier/later controls and an explicit Save order button; Cancel
leaves the shared order unchanged. Removal asks for confirmation and hides a pin
when no photos remain. Shared removals and ordering are stored in Netlify Blobs,
including for original repository photos, and survive redeploys. Removal hides a
photo from the map, rather than erasing original files or backups. New uploads to
the same location do not restore previously removed photos.

For a complete local preview, run `pnpm run build`, set `UPLOAD_PASSWORD` in the
terminal environment, then run `pnpm run preview:uploads`. Open
`http://localhost:4177`. This uses the Netlify Blobs local emulator and saves test
photos in ignored `.upload-preview/`, never to the live site. `PORT` can override
4177. Plain `pnpm run dev` does not run Netlify Functions.

Run `pnpm run test:uploads` for API validation tests. Live verification still
requires deploying to Netlify with the environment variable above.

A clean full-stack starter running on
[vinext](https://github.com/cloudflare/vinext), with optional Cloudflare D1 and
Drizzle support.

## Prerequisites

- Node.js `>=22.13.0`

## Quick Start

```bash
npm install
npm run dev
npm run build
```

This starter does not use `wrangler.jsonc`.

## Included Shape

- edit site code under `app/`
- `.openai/hosting.json` declares optional Sites D1 and R2 bindings
- `vite.config.ts` simulates declared bindings for local development
- `db/schema.ts` starts intentionally empty
- `examples/d1/` contains an optional D1 example surface
- `drizzle.config.ts` supports local migration generation when needed

## Workspace Auth Headers

OpenAI workspace sites can read the current user's email from
`oai-authenticated-user-email`.

SIWC-authenticated workspace sites may also receive
`oai-authenticated-user-full-name` when the user's SIWC profile has a non-empty
`name` claim. The full-name value is percent-encoded UTF-8 and is accompanied by
`oai-authenticated-user-full-name-encoding: percent-encoded-utf-8`.

Treat the full name as optional and fall back to email when it is absent:

```tsx
import { headers } from "next/headers";

export default async function Home() {
  const requestHeaders = await headers();
  const email = requestHeaders.get("oai-authenticated-user-email");
  const encodedFullName = requestHeaders.get("oai-authenticated-user-full-name");
  const fullName =
    encodedFullName &&
    requestHeaders.get("oai-authenticated-user-full-name-encoding") ===
      "percent-encoded-utf-8"
      ? decodeURIComponent(encodedFullName)
      : null;

  const displayName = fullName ?? email;
  // ...
}
```

## Useful Commands

- `npm run dev`: start local development
- `npm run build`: verify the vinext build output
- `npm run db:generate`: generate Drizzle migrations after schema changes

## Learn More

- [vinext Documentation](https://github.com/cloudflare/vinext)
- [Drizzle D1 Guide](https://orm.drizzle.team/docs/get-started/d1-new)
