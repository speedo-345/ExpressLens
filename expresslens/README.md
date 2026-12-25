# ExpressLens

ExpressLens adds a local API explorer to your Express app. Discover routes, send HTTP and GraphQL requests, check responses, and export standalone Node.js regression tests. Optional tracing and host logs help you investigate downstream failures.

---

## Install in an Express app

Use Node.js 22 or newer. The package includes the built UI. Manual testing works without a database or AI provider.

```sh
npm install expresslens
```

For a local release candidate, install the tarball instead with `npm install ./expresslens-1.0.0.tgz`. To create it from the source checkout, run `npm pack` in the `expresslens` directory.

In an ES module, register your routes before mounting ExpressLens. This example assumes the host already has Express installed. To try it in a new project, install `express` and save the example as `server.mjs`.

```js
import express from 'express';
import expresslens from 'expresslens';

const app = express();
app.get('/health', (_req, res) => res.json({ ok: true }));
expresslens(app, { accessKey: process.env.EXPRESSLENS_ACCESS_KEY });
app.listen(3000, '127.0.0.1');
```

Set `EXPRESSLENS_ACCESS_KEY` to a unique random value in the host's environment before starting the app. ExpressLens stays disabled without a nonempty key. Open **http://127.0.0.1:3000/docs/** and sign in as `expresslens` with that key. Select **GET /health**, click **Send**, and check for HTTP 200 and `{"ok":true}`.

For the example above, run `node server.mjs` after setting the key. If the app already serves a route under `/docs` or `/__expresslens_*`, resolve that conflict before mounting the explorer.

Use ExpressLens only in a trusted local development environment. The explorer can show handler source and send requests to your application.

The access key protects the explorer and its internal endpoints. Your app still controls access to its own routes. Keep ExpressLens disabled on public deployments and leave `jwtSecret` unset unless you specifically need test tokens for a disposable API. The explorer's shared access key is separate from an npm publishing account.

## Run the demo from a source checkout

The demo, fixtures, and tests are in the [source repository](https://github.com/speedo-345/ExpressLens). Run these commands from its `expresslens` directory in PowerShell.

```powershell
npm.cmd ci
npm.cmd start
```

Open **http://127.0.0.1:3000/docs/**. On first start, the demo creates a random access key and saves it in the ignored `expresslens/.env` file. Each start prints the login details in the terminal. At the browser prompt, enter the fixed username `expresslens` and the printed key as the password. Reuse that same key; you do not need to generate one for every start.

To use **Generate with AI**, add `GROQ_API_KEY=your-groq-key` to `expresslens/.env` and restart the demo. Optionally add `GROQ_MODEL` for a model available to your account or `EXPRESSLENS_AI_BASE_URL` for a different OpenAI-compatible provider. Discovery and manual requests work without a provider key. Add `JWT_SECRET=your-api-jwt-secret` only if you want to generate test tokens; it must match the secret used by the API you're testing. The demo also reads an existing `expresslens/backend/.env` file for local settings.

The UI is prebuilt. To rebuild it from the lockfile, use Node.js 22.12 or newer and run `npm run build:ui`.

## Guided tour

Choose **Start tour** in the empty workspace or open **Help** in the sidebar at any time. Use the topic menu to jump directly to request setup, response checks, traces, Diagnostics, or saved requests. The practice check runs locally on a sample 404 response. Opening a suggested GET route fills the editor and leaves sending to you. Closing or skipping the tour hides the first-run invitation in this browser.

## Send and save requests

- **HTTP** — Select a route, replace path parameters such as `:id`, and add query parameters in the URL. The operation summary shows field hints inferred from handler source. Enter JSON in **Body** or leave it empty for a bodyless request. Click **Send**.
- **GraphQL** — Select **GraphQL**, choose a discovered POST route or enter a same-origin endpoint, and supply a query, a JSON variables object, and an optional operation name. Click **Send query**. Review both data and errors, even when HTTP returns 200.
- **Response checks** — Before sending, add checks for status, JSON field existence or equality, or GraphQL errors. The response shows each result. Use **Split view** to work with two requests independently.
- **Saved requests** — Name the request and click **Save request**. Reopen it from the sidebar without sending it. Up to 50 requests and their checks are stored in this browser for the current origin. ExpressLens rejects recognized credentials in saved requests. Use synthetic data because other sensitive values may still be saved.

## Save a request as a regression test

Send an HTTP request with a JSON body or no body. In the **Response** tab, open **Save as regression test**, confirm the HTTP status, and optionally enter comma-separated JSON paths such as `product.id`. The export includes your response checks. For the health example, download the file and run `node --test ./get-health.test.mjs` from its directory while the development server is running.

The test defaults to `http://127.0.0.1:3000`. Set `EXPRESSLENS_BASE_URL` to use another test server. If the original request used bearer authentication, set `EXPRESSLENS_BEARER_TOKEN`. Recognized secret fields in the body and query use numbered `EXPRESSLENS_SECRET_*` variables. The test names any missing variable when it runs. Review the exported request before committing it, since other values may still be sensitive. Running the export sends the original HTTP method, so use disposable data for write requests.

The export runs without an AI provider. File uploads and followed redirects are outside the export scope.

## Compare API behavior before and after a change

For behavior changes, send a successful GET or HEAD request and choose **Save change baseline** in its response tab. After changing and restarting your API on the same host and port, open **API Change Report** in the sidebar and run the comparison. It flags changed status codes, missing JSON fields, and changed field types. For arrays it samples the first element when both responses contain one. Timing shows one sample per run and does not fail a check.

The browser saves up to 20 requests per origin, including their paths, queries, and response shapes. Use synthetic data in URLs. Bearer tokens stay in memory, so generate a test token again after reloading if a saved request requires one. Download a Node regression test directly from a failed comparison and run it with `node --test ./expresslens-regression.test.mjs`.

## Compare routes before and after a change

1. Run the baseline build. Open **Compare routes** in the sidebar and choose **Download current snapshot**.
2. Run the changed build with the same application settings. Open **Compare routes** and choose the baseline JSON file.
3. Review added and removed method/path pairs and discovery gaps from both builds.

Snapshots contain registered methods, paths, and detected discovery gaps. They exclude handler source, request data, and credentials. The baseline file is read in the browser. No API requests are replayed and no AI provider is called.

Use the same configuration for both snapshots because environment settings can change which routes register. Express 5 nested mounts, unsupported Express 4 mounts, mounted sub-apps, and RegExp paths can leave gaps. The comparison lists discovered registrations. It does not infer automatic HEAD or OPTIONS behavior, or check changes inside handlers, auth, or validation.

---

## Route discovery and OpenAPI export
ExpressLens discovers top-level string routes and string aliases on Express 4 and 5. On Express 4 it also follows routers mounted on simple static or named-parameter paths. Discovery reflects handlers and route-local middleware. RegExp routes, complex mounts, and nested Express 5 mounts are outside the supported discovery scope.

Choose **Download OpenAPI YAML** to export a route skeleton with path parameters and cached examples. Review the generated response schemas and status codes against your application before sharing it.

## Optional AI configuration

To enable AI-generated examples in your own app, pass your provider settings when mounting the middleware.

**Generate with AI** sends handler source and available request context to the configured provider. Context-free requests can reuse examples from a 200-entry disk cache when the source hash matches. Review the generated body before sending it.

```js
import expresslens from 'expresslens';

expresslens(app, {
  accessKey: process.env.EXPRESSLENS_ACCESS_KEY,
  groqApiKey: process.env.GROQ_API_KEY,
  groqModel: process.env.GROQ_MODEL,
});
```

For an OpenAI-compatible endpoint, pass `ai: { baseURL, apiKey, model }` instead of the Groq options.

---

## ExpressLens endpoints

These endpoints require the explorer access key or its browser session. Optional features require their corresponding configuration.

| Endpoint | Description |
|---|---|
| `GET /docs/` | The ExpressLens UI |
| `GET /__expresslens_routes` | Returns all extracted routes as JSON |
| `GET /__expresslens_route_snapshot` | Route registrations and discovery gaps |
| `POST /__expresslens_analyze` | AI JSON body generation |
| `POST /__expresslens_ping` | Record a browser latency sample |
| `GET /__expresslens_analytics` | Per-route latency statistics |
| `GET /__expresslens_traces/:traceId` | Get an instrumented request's trace |
| `GET /__expresslens_logs/:id` | Get approved events by request or trace ID |
| `GET /__expresslens_export_yaml` | OpenAPI 3.0.3 route skeleton with basic path parameters and cached body examples |
| `GET /__expresslens_cache_stats` | Inspect cache metadata |
| `DELETE /__expresslens_cache` | Clear generated examples |
| `POST /__expresslens_auth` | Sign a test JWT when explicitly configured |
| `POST /__expresslens_fuzz` | Run generated test cases against a local write endpoint |
| `POST /__expresslens_seed` | Generate and send a batch of sample records |

---

## Local development access

- The demo listens on loopback. Keep ExpressLens on a local development server and use a unique, randomly generated access key. The browser session ends when the server restarts.
- Leave `jwtSecret` unset unless you need the signer for a disposable development API. An authenticated ExpressLens user can choose the claims in a signed token.
- Fuzz and seed requests are restricted to registered, static POST, PUT, and PATCH routes on the same local listener. Use disposable data. Seeding accepts 1–10 records per batch (default 5). ExpressLens rejects invalid provider output before sending any records. The host route still validates each record, and accepted writes can persist even if a later record fails.
- AI requests can transmit handler source and request context. The AI test summary receives handler source and request outcomes. Use synthetic values and keep secrets out of reflected handlers.
- Disk caching requires a writable package directory. If a write fails, the current process can still reuse its in-memory entries.
- The optional e-commerce demo requires local MongoDB before it can listen. The quick-start server runs without a database.

## Request tracing

To trace a host request, register the tracing middleware **before** the routes and pass the same tracing instance to ExpressLens **after** the routes. For example, adapt the health example as follows.

```js
import express from 'express';
import expresslens, { createTracing } from 'expresslens';

const app = express();
const tracing = createTracing({ serviceName: 'example-api' });
app.use(tracing.middleware());
app.get('/health', (_req, res) => res.json({ ok: true }));
expresslens(app, { accessKey: process.env.EXPRESSLENS_ACCESS_KEY, tracing });
app.listen(3000, '127.0.0.1');
```

Use `tracing.fetch(url, {}, { operation: 'GET /inventory/:id' })` for outbound calls you want to observe. The local demo uses a shared in-memory `TraceStore` across its services. A separate process needs its own instrumentation and a way to share spans for its internal work to appear. By default the store retains up to 100 traces for five minutes, with up to 50 spans per trace.

From **Response**, choose **Open trace**. Use **Set as baseline** on a completed trace, send the same operation again, then choose **Compare with baseline** to inspect changed calls and timings.

## Diagnostics

Open **Diagnostics** in the sidebar to inspect the last 50 HTTP and GraphQL sends across both panels. Filter by route, method, protocol, outcome, or time. Expand a row for the response preview, checks, host events, and available trace. A GraphQL response with errors counts as failed even when HTTP returns 200. History lives in the current tab. Clear it with **Clear history** or reload the page.

**What to check next** appears in an expanded failure after evidence loads. Local rules use HTTP status, timeouts, response format, GraphQL error paths, failed checks, observed spans and approved host events. The suggestions are investigative steps. They require no model key and never retry a request. For example, the REST waterfall demo with `sku=fail-1` shows the gateway’s 502 alongside the availability service’s 503.

**Export CI report** downloads versioned JSON for failed requests matching the current filters. It includes the registered route template when known, HTTP status, timing, failed check types and positions, trace metadata, and approved event codes. It omits concrete URLs, query values, bodies, headers, free-form error messages, and expected field values. Use public, static labels for services, operations, and event codes. The report is a diagnostic artifact for CI, separate from the executable regression-test export.

Host events are optional. Register the middleware before application routes and pass the same store to ExpressLens. A host logger can forward an approved event from its request handler. Only the event code, severity, timestamp, and correlation IDs are retained. Events expire after five minutes and the store retains up to 500 per instance.

```js
import expresslens, { createDiagnosticLogs } from 'expresslens';

const diagnosticLogs = createDiagnosticLogs({ codes: ['INVENTORY_UNAVAILABLE'] });
app.use(diagnosticLogs.middleware());
app.get('/inventory', (_req, res) => {
  diagnosticLogs.record(res, { level: 'error', code: 'INVENTORY_UNAVAILABLE' });
  res.sendStatus(503);
});
expresslens(app, { accessKey: process.env.EXPRESSLENS_ACCESS_KEY, diagnosticLogs });
```

The middleware assigns a request ID. When tracing is enabled, events are also indexed by trace ID. The authenticated `GET /__expresslens_logs/:id` endpoint accepts either ID. To try the integration, run the GraphQL demo below and send the `partial-1` query. Open **Diagnostics** and expand the failed request to see the inventory event and downstream failure.

## Local waterfall and GraphQL demos

From the source checkout, run either command in the `expresslens` directory after `npm.cmd ci`. Each command prints a local `/docs/` URL and an ephemeral `expresslens` login password.

```powershell
npm.cmd run demo:waterfall
npm.cmd run demo:graphql
```

- **REST waterfall demo**: Select `GET /api/demo/order-preview`, send `/api/demo/order-preview?sku=demo-1` (healthy 3-service trace), then choose **Open trace** in the Response tab. Send `/api/demo/order-preview?sku=fail-1` to observe the controlled `availability-service` HTTP 503 failure span. Tracing is opt-in via `createTracing(...)` and `expresslens(app, { accessKey, tracing })`.
- **GraphQL demo**: Switch the panel mode toggle to **GraphQL**, use endpoint `/graphql`, operation name `Product`, query `query Product($id: ID!) { product(id: $id) { id name } }`, and variables `{"id":"demo-1"}`. Use `{"id":"partial-1"}` for an HTTP 200 response with both partial `data` and `errors` plus a shared **Trace** view.

### Automated checks

From the source checkout, use Node.js 22.12 or newer for the frontend tools. The proxy test uses the frontend development server.

```powershell
npm.cmd ci
npm.cmd --prefix frontend ci
npm.cmd test
npm.cmd --prefix frontend run build
npm.cmd pack --dry-run
```

## License

MIT. See the `LICENSE` file included in the package.
