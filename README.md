# Personal website

Run `node server.mjs` with Node 22 to serve the portfolio and `/grid` on port 3000. The server reads `PORT` when supplied by the host.

The grid uses Context.dev for company search, brand artwork, people search, and portrait enrichment. Set `CONTEXT_DEV_API_KEY` as a **deployment secret** in the existing Replit app. A Replit Autoscale deployment runs the same server as the local preview. The browser receives only the search results and image URLs it needs.

The server caches repeated lookups for ten minutes and defaults to 60 uncached Context.dev requests per minute per running instance. Set `GRID_LOOKUPS_PER_MINUTE` to change that limit.
