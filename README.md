# Stalzone Labs

Artifact build finder, build upgrader, owned inventory, saved builds, and account suggestions.

## Local setup

For local testing with current prices, run `npm run preview` and open http://127.0.0.1:4187. This reads public regional prices from Stalzone Labs and caches each region for 15 minutes. It sends no profile or build data. When the service is unavailable the preview uses cached prices, subject to the usual expiration rules.

Install Node.js 24 or newer. Run npm start and open http://127.0.0.1:4180.
The builder uses bundled market snapshots without credentials. Live auction refresh and player lookup require approved EXBO credentials supplied through environment variables (EXBO_CLIENT_ID and EXBO_CLIENT_SECRET, or EXBO_TOKEN). The example file documents the variables; the server does not automatically load .env files.

## Equipment updates

The **Refresh optimizer catalog** workflow checks both sources daily at 07:23 UTC. It also supports **Run workflow** on the default branch. Enable GitHub Actions and allow its token to write to the default branch. Use Render's **On Commit** deployment setting. The workflow pushes only a changed, validated `public/data.json`. Pull those commits before pushing local edits. A failed check, blocked push or failed deployment leaves the previous published catalog in place. Check the workflow logs for rejected changes and the Render deploy log for publication. GitHub can delay scheduled runs or disable schedules after prolonged repository inactivity.

The catalog adapts the [EXBO global database](https://github.com/EXBO-Studio/stalzone-database) under Apache 2.0. See `EXBO-LICENSE.txt`. We convert ranges, omit redundant armor modification rows, retain existing item IDs, and supplement artifact bonuses and missing items from the [STALZONE Wiki calculator](https://stalzone.wiki/en/builds-calculator). Each item's `origin` describes its base stats. The catalog records the upstream revision and the UTC date of the last catalog change. All regions share these stats. Auction prices refresh separately on Render.

To refresh locally, check out the official database as shown in the workflow, then run `node scripts/refresh-catalog.mjs PATH_TO_CHECKOUT` followed by `node tests/catalog.mjs`. The importer requires all 15 armor and artifact upgrade files and checks the modeled base-stat scaling against EXBO. Unknown bonus layouts, missing required items and suspected infection scale changes require manual review. Previously saved bonus selections follow a single replacement key when unambiguous. Confirm changed selections in Storage. Check patch notes separately for changes to mechanics, bonus scaling or regional differences.

## Data and privacy

Owned items, saved builds, and preferences stay in each user's browser. Export them before clearing browser data. Credentials, live market caches, personal exports, local backups, and Windows launchers are excluded from this repository.

## Checks

Run npm run check for JavaScript syntax checks.

## Deployment

Render settings: Node runtime, branch main, build command npm run check, start command npm start, health check /healthz. Attach a persistent disk at /var/data and set MARKET_CACHE_DIR=/var/data/market-cache. Add approved EXBO credentials as private environment variables. Render supplies PORT and its public hostname automatically. For a custom domain, set PUBLIC_URL to its full HTTPS URL.

Market refresh jobs are server scheduled; public refresh requests are disabled. Regional caches are saved atomically on disk. Build searches run in browser workers.

The server can start without EXBO credentials using the included NA snapshot; live refresh and player lookup remain unavailable until configured.

## Licensing

An open-source license has not yet been selected. Item data, artwork, and bundled third-party assets retain their respective owners' rights. Publishing the source does not grant additional rights to those assets.

## Market collection and releases

Public browsers only read cached prices. POST /api/refresh is disabled, including for older clients. The server checks for stale prices each minute and refreshes each artifact no more often than six hours by default, one region at a time. All upstream requests, including player lookup, share a serial queue with at least 1.5 seconds between requests by default (minimum one second). HTTP 429/401/403 stops upstream requests for at least one hour, or longer when Retry-After requires it. These are conservative application defaults, not a guarantee of EXBO quota compliance; account-specific limits still apply. MARKET_REFRESH_ENABLED=false disables scheduled collection.

Local edits and commits do not change the live service. With Render auto-deploy On Commit, pushing or merging into main triggers deployment. For unpublished work, use a feature branch, test locally, and merge into main when ready. This does not require a second repository or a paid staging service.

Refresh progress is checkpointed after each artifact. Interrupted collections resume after restart using each artifact’s collected timestamp; the six-hour regional cooldown is recorded only after completion. Failed runs wait at least 15 minutes (or the longer upstream pause) before retrying. Legacy attempted-start markers are ignored.

Collection rotates through four-artifact batches across NA, EU, SEA, and RU so initial coverage reaches all markets before any one region finishes. Artifact-specific HTTP 400/404 failures are deferred for six hours without blocking other items. Other item failures wait 15 minutes; global upstream pauses still take precedence. The prices endpoint exposes collection status and the browser checks cached status once a minute without initiating EXBO requests.

## Memory-bounded market storage

Regional in-memory state contains price groups only. Raw history is stored as compressed per-artifact files on the persistent disk, limited to the last 30 days and up to 5,000 sampled rows per artifact (up to 256 per rarity/upgrade cohort). Price summaries use the incoming collection plus retained history; they remain estimates based on available samples. Old regional caches are migrated one artifact at a time; original .json caches are retained on disk for recovery, while future starts read compact .summary.json files. Oversized legacy history records retain their price summaries and original source rather than being loaded whole.

Only one artifact is collected at a time. API pacing, regional rotation and pauses remain in effect. Static assets are streamed with backpressure. npm start limits the JavaScript heap to 192 MB to leave process headroom on a 512 MB instance. Memory readings are logged at startup and after collection batches. The memory regression runs legacy migration and repeated cache writes under a 128 MB heap limit.

Healing suggestions and the Healing upgrade objective rank percentage health recovered per second using (health regeneration + 2.5) / 5 + periodic healing * (1 + healing effectiveness / 100). This replaces the former lexicographic periodic-healing-first order. Total equipment and artifact stats are used, including innate container healing effectiveness. Full-size-container preference, one dedicated offset maximum, infection safety and inventory restrictions remain in force.
