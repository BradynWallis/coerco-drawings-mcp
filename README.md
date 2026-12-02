# Coerco Drawings – MCP connector

A remote MCP server that lets Claude build Coerco client GA / nozzle arrangement drawings and read tank files from the Coerco Product Hub. It runs the same drawing engine as the **Coerco GA Drawings** app (engine v1.53, 48 tank models), so a drawing built through the connector matches one built in the app.

- Owner: Bradyn Wallis (Sales Director)
- Hosting: Raph Aguero, Azure Container Apps, Australia East
- **Read only.** It writes nothing to SharePoint, EXO or HubSpot. Graph access is app-only and limited to the Product Hub by the app registration's site permission.

## Tools

| Tool | What it does |
| --- | --- |
| `list_tank_models` | Models the engine can draw (IT, RT, JRR, RTS, ITS, ITCB, ITCC), with dimensions, SG ratings, standard lid and, for RT water tanks, the standard fitting layout |
| `drawing_job_format` | Job JSON fields, fitting library, colours, standard notes |
| `check_ga_drawing` | Lays out a job without drawing it. Returns INFO / MOVED / WARN / STOP lines |
| `build_ga_drawing` | Builds the A3 PDF. Returns the engine messages, a PNG preview, and a download link (or the PDF itself) |
| `find_product_hub_files` | Searches the Product Hub product data folder (e.g. `RT32000_GA`) |
| `list_product_hub_folder` | Lists a folder under the product data path |
| `get_product_hub_file` | Opens a file by item id. PDFs come back with a page-1 preview. Files outside `PRODUCT_DATA_PATH` are refused |

If a job has no `prepared_by`, the server fills it from the signed-in user's name (e.g. "Bradyn Wallis" becomes "B. Wallis").

## Runtime contract (as agreed with Raph)

- MCP over Streamable HTTP (stateless, JSON responses) at **`POST /mcp`** on **port 8000**. `GET`/`DELETE /mcp` return 405.
- `GET /healthz` returns `{ok, version, engine, models, product_hub}`.
- `GET /files/<token>/<name>.pdf` downloads a built drawing (see "Download links" below).
- HTTPS, sign-in and OAuth discovery are handled by the Container Apps host. The server never validates tokens itself. It only reads the identity the host passes on (`X-MS-CLIENT-PRINCIPAL*`, or the bearer token's claims) and uses it for the audit trail and "Prepared by". It never uses that identity to grant access.

### Environment

Already set by Raph on the container app:

| Variable | Use |
| --- | --- |
| `AZURE_TENANT_ID` | Coerco tenant |
| `AZURE_CLIENT_ID` | User-assigned managed identity. Requests an `api://AzureADTokenExchange` token |
| `DRAWINGS_APP_CLIENT_ID` | App registration. Exchanges the managed identity token (client assertion) for a Graph token, `https://graph.microsoft.com/.default` |
| `PRODUCT_HUB_SITE_ID` | Product Hub site (informational; access is scoped by the drive) |
| `PRODUCT_HUB_DRIVE_ID` | Product Hub document library |
| `PRODUCT_DATA_PATH` | Folder inside the library that the tools may read, e.g. `Product Data` |
| `IDENTITY_ENDPOINT`, `IDENTITY_HEADER` | Injected by Container Apps when a managed identity is assigned |

Optional:

| Variable | Default | Use |
| --- | --- | --- |
| `PORT` | `8000` | |
| `DOWNLOAD_LINKS` | `true` | `false` returns the PDF inside the tool result instead of a link |
| `DOWNLOAD_LINK_HOURS` | `24` | Link lifetime |
| `PUBLIC_BASE_URL` | from `X-Forwarded-Host` | Base URL used in download links |
| `PREVIEW_DPI` | `75` | Preview image resolution |
| `MAX_PRODUCT_HUB_FILE_BYTES` | 15 MB | Largest Product Hub file brought into a chat |

No secrets are needed.

### Download links

Built PDFs are kept **in memory** for 24 hours, behind an unguessable 128-bit token. Two things to check on the host:
1. **Replicas.** With more than one replica, a link only works on the replica that built the drawing. For the pilot, run with max replicas = 1, or turn on session affinity.
2. **Auth on `/files/*`.** If host auth covers every path, the link works in a browser once the user signs in. If you'd rather leave `/files/*` outside auth, the token is the only secret. Your call. To skip links entirely, set `DOWNLOAD_LINKS=false`.

## Audit events

There is one JSON line on stdout per tool call, which Azure collects. Example:

```json
{"ts":"2026-12-02T06:05:45Z","service":"coerco-drawings-mcp","level":"audit","event":"tool_call",
 "tool":"build_ga_drawing","request_id":"…","user":"bradyn@coerco.com.au","user_name":"Bradyn Wallis",
 "identity_source":"easyauth","outcome":"built","duration_ms":1674,
 "job":{"kind":"tank","models":["RT32000"],"drawing_no":null,"rev":"A","proposal":null,"client":"…","tank_tag":"TK-01","fittings":3},
 "messages":{"INFO":2,"WARN":1},"file":"RT32000-MSG_TEST_RevA.pdf","pdf_bytes":1589297,
 "pdf_sha256":"35765f…","link_expires_h":24}
```

- `outcome` is one of `ok`, `built`, `stop` (the engine refused, so no PDF was made) or `error`.
- `pdf_sha256` lets you match an issued drawing back to the call that made it.
- Product Hub opens log the item id, path, size and SHA-256.
- Downloads log `event: "file_download"`.
- Startup logs `event: "startup"`, including whether the Product Hub settings are complete.
- Unexpected errors log at `level: "error"` with a stack trace.

## Build and deploy

```bash
npm ci && npm test                       # smoke test: tools, RT32000-MSG build, STOP case, mocked Graph chain, audit lines
docker build -t coerco-drawings-mcp:1.0.0 .
```

The GitHub Action (`.github/workflows/container.yml`) runs the tests and then pushes the image to `ghcr.io/<owner>/coerco-drawings-mcp`:
- a `v1.0.0` tag gives `:1.0.0`
- `main` gives `:main`
- every build also gets `:sha-<short>`

Or build in Azure with `az acr build --registry <acr> --image coerco-drawings-mcp:1.0.0 .`

The image is `node:22-bookworm-slim` plus `poppler-utils` (used for preview images). It runs as the non-root `node` user and has a built-in health check.

## Test in Claude

Add the endpoint as a custom connector, then ask Claude:

> Build a GA for an RT32000 in Mist Green (RT32000-MSG) with the standard fittings, client "Coerco Pty Ltd (connector test)", attention Raphael Aguero.

You should get two INFO lines and one WARN (N1 sits on the edge of the isometric picture, which is expected), a preview of the sheet and a download link. Part number RT32000-MSG, drawn by your initials.

## Updating the drawing engine

`engine/ga_engine.js`, `engine/models/`, `engine/assets/` and `engine/vendor/` are copied **unchanged** from the Coerco GA Drawings app, through the `coerco-ga-drawings` skill. **The app is the master.** Never edit the engine here. To update:
1. Copy the skill's `scripts/ga_engine.js`, `scripts/vendor/`, `models/` and `assets/` into `engine/`, and copy `references/*.md` to `engine/`.
2. Run `npm test`, bump `version` in `package.json`, then tag `vX.Y.Z`.

The draftee SolidWorks drawing template agreed on 02/12/2026 isn't in engine v1.53 yet. It will come across with the next engine copy from the app.

## Layout

```
src/server.js     MCP server, tools, HTTP endpoints
src/drawing.js    engine wrapper (same loading as the skill's ga.js)
src/graph.js      managed identity -> token exchange -> Graph; Product Hub list/search/open, scoped to PRODUCT_DATA_PATH
src/audit.js      audit lines and caller identity
engine/           drawing engine, model packs, fonts, logo, references (from the app)
test/smoke.js     end-to-end test with Microsoft endpoints mocked
examples/         sample drawing jobs
```
