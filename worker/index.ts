// M5: Workers Static Assets' built-in `html_handling` presets can't express
// this site's REQUIRED mixed URL scheme (`build.format: "preserve"` in
// astro.config.mjs, per the M1 notes):
//   - posts + /privacy.html -> literal `.html` FILES, served exactly as
//     requested (no redirect/rewrite -- see the URL contract in
//     MIGRATION_PLAN.md and scripts/legacy-urls.json).
//   - everything else       -> trailing-slash DIRECTORIES, resolved to
//     `.../index.html`.
//
// Every built-in `html_handling` mode gets this wrong in one direction
// (confirmed against Cloudflare's own html-handling docs truth tables):
//   - "auto-trailing-slash" (the default) 307-redirects *away* from the
//     literal `.html` post URLs the contract requires.
//   - "drop-trailing-slash" / "force-trailing-slash" go further and change
//     the canonical URL shape everywhere (extensionless files, or forced
//     trailing slashes on files too) -- would require rewriting every
//     URL-generating file in the app (astro.config, getPostUrl(), the
//     sitemap/feed builders, the canonicalPath prop M4 added) to match, and
//     would leave every page's own <link rel="canonical"> pointing at a URL
//     that immediately redirects away from itself.
//   - "none" serves literal `.html` files correctly, but stops resolving
//     `/folder/` -> `/folder/index.html` entirely, which would 404 every
//     directory-style route (home, /posts/, /tags/, archives, ...).
//
// So `html_handling` is set to "none" in wrangler.jsonc (disables ALL
// built-in rewriting) and this Worker reimplements ONLY the second half:
// for any request path ending in `/`, append `index.html` before handing
// off to the ASSETS binding. Literal `.html` requests never hit that branch
// and pass straight through unmodified -- zero redirects, zero app changes,
// the URL contract holds exactly as documented.
//
// `run_worker_first: true` (wrangler.jsonc) ensures every request reaches
// this Worker rather than relying on undocumented ordering between the
// "serve static assets directly" fast path and `not_found_handling` --
// `env.ASSETS.fetch()` still applies `not_found_handling: "404-page"` for
// anything that doesn't resolve to a real file, worker-first or not.

import { prefersMarkdown } from './accept';

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

// RFC 8288 links that let agents discover resources from the homepage.
const HOMEPAGE_LINKS = [
  '</about.html>; rel="describedby"; type="text/html"',
  '</feed.json>; rel="alternate"; type="application/feed+json"',
  '</.well-known/ai-catalog.json>; rel="ai-catalog"; type="application/ai-catalog+json"',
].join(', ');

// Static assets infer application/json from the .json extension, so the Worker
// overrides Content-Type (and adds CORS where required) for typed JSON formats.
const JSON_FEED_CONTENT_TYPE = 'application/feed+json; charset=utf-8';
const AI_CATALOG_CONTENT_TYPE = 'application/ai-catalog+json; charset=utf-8';
const AI_CATALOG_PATHS = new Set(['/.well-known/ai-catalog.json', '/.well-known/ard.json']);
const MARKDOWN_CONTENT_TYPE = 'text/markdown; charset=utf-8';

function appendVary(headers: Headers, field: string): void {
  const existing = headers.get('Vary');
  if (!existing) {
    headers.set('Vary', field);
    return;
  }
  const tokens = existing.split(',').map((token) => token.trim().toLowerCase());
  if (!tokens.includes(field.toLowerCase()) && !tokens.includes('*')) {
    headers.append('Vary', field);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;
    const isRead = request.method === 'GET' || request.method === 'HEAD';
    const isDirectoryRoute = pathname.endsWith('/');
    const isHtmlFileRoute = pathname.endsWith('.html');
    const isHtmlRoute = isDirectoryRoute || isHtmlFileRoute;
    const wantsMarkdown = isRead && isHtmlRoute && prefersMarkdown(request.headers.get('Accept'));

    let assetRequest = request;
    if (isDirectoryRoute) {
      url.pathname += wantsMarkdown ? 'index.md' : 'index.html';
      assetRequest = new Request(url, request);
    } else if (isHtmlFileRoute && wantsMarkdown) {
      url.pathname = `${pathname.slice(0, -'.html'.length)}.md`;
      assetRequest = new Request(url, request);
    }

    const response = await env.ASSETS.fetch(assetRequest);

    // 304 is included so that revalidated browser caches pick up updated headers.
    if (!isRead || !(response.ok || response.status === 304)) {
      return response;
    }

    if (isHtmlRoute) {
      const negotiated = new Response(response.body, response);
      appendVary(negotiated.headers, 'Accept');
      if (wantsMarkdown && (response.ok || negotiated.headers.has('Content-Type'))) {
        negotiated.headers.set('Content-Type', MARKDOWN_CONTENT_TYPE);
      }
      if (pathname === '/') {
        negotiated.headers.append('Link', HOMEPAGE_LINKS);
      }
      return negotiated;
    }

    if (pathname === '/feed.json') {
      const feed = new Response(response.body, response);
      feed.headers.set('Content-Type', JSON_FEED_CONTENT_TYPE);
      return feed;
    }

    if (AI_CATALOG_PATHS.has(pathname)) {
      const catalog = new Response(response.body, response);
      catalog.headers.set('Content-Type', AI_CATALOG_CONTENT_TYPE);
      catalog.headers.set('Access-Control-Allow-Origin', '*');
      return catalog;
    }

    return response;
  },
};
