// Shared AI Catalog v0.9 / ARD v1.0 manifest builder for
// `/.well-known/ai-catalog.json` and `/.well-known/ard.json`.
// Both endpoints serve byte-for-byte identical JSON from this builder.

const DEFAULT_SITE = 'https://blog.adrianhall.uk';

export const AI_CATALOG_CONTENT_TYPE = 'application/ai-catalog+json; charset=utf-8';

export interface AiCatalogHost {
  displayName: string;
  identifier: string;
  documentationUrl: string;
}

export interface AiCatalogEntry {
  identifier: string;
  displayName: string;
  type: string;
  url: string;
  description: string;
  capabilities: string[];
  tags: string[];
  representativeQueries: string[];
}

export interface AiCatalog {
  specVersion: string;
  host: AiCatalogHost;
  entries: AiCatalogEntry[];
}

export function buildAiCatalog(siteInput?: URL | string): AiCatalog {
  const siteUrl = new URL(siteInput ?? DEFAULT_SITE);
  const origin = siteUrl.origin;
  const host = siteUrl.hostname.toLowerCase();

  return {
    specVersion: '0.9',
    host: {
      displayName: 'Because Developers are Awesome',
      identifier: host,
      documentationUrl: `${origin}/about.html`,
    },
    entries: [
      {
        identifier: `urn:air:${host}:search:api`,
        displayName: 'Blog Search for Agents',
        type: 'text/markdown',
        url: `${origin}/.well-known/search`,
        description:
          'Semantic and keyword search across all articles on Because Developers are Awesome. Send GET /.well-known/search?q={query} (or HTTP QUERY) to receive relevant excerpts in Markdown.',
        capabilities: ['search', 'markdown'],
        tags: ['search', 'blog', 'markdown', 'cloud-development', 'cloudflare', 'ai'],
        representativeQueries: [
          "search Adrian Hall's blog for Cloudflare Workers articles",
          'find blog posts about AI and agentic coding',
          'search articles on .NET, Azure, or AWS cloud development',
          'look up posts about GraphQL and mobile development',
        ],
      },
      {
        identifier: `urn:air:${host}:feed/json:feed`,
        displayName: 'Because Developers are Awesome (JSON Feed)',
        type: 'application/feed+json',
        url: `${origin}/feed.json`,
        description:
          'JSON Feed 1.1 listing all published articles on Because Developers are Awesome with titles, canonical URLs, publication dates, categories, and tags.',
        capabilities: ['feed', 'syndication'],
        tags: ['feed', 'json-feed', 'articles', 'blog'],
        representativeQueries: [
          'list recent blog posts from Because Developers are Awesome',
          "get the JSON feed of Adrian Hall's cloud development articles",
          'check for new posts about Cloudflare Workers and AI',
        ],
      },
      {
        identifier: `urn:air:${host}:feed/rss:feed`,
        displayName: 'Because Developers are Awesome (RSS Feed)',
        type: 'application/rss+xml',
        url: `${origin}/feed.xml`,
        description:
          'RSS 2.0 syndication feed of all published posts on Because Developers are Awesome, covering cloud development, Cloudflare, .NET, AWS, Azure, mobile development, and AI.',
        capabilities: ['feed', 'syndication'],
        tags: ['feed', 'rss', 'articles', 'blog'],
        representativeQueries: [
          "subscribe to Adrian Hall's blog RSS feed",
          'fetch the latest posts from Because Developers are Awesome via RSS',
          'get the XML syndication feed for blog.adrianhall.uk',
        ],
      },
      {
        identifier: `urn:air:${host}:posts:markdown`,
        displayName: 'Blog Posts Archive (Markdown)',
        type: 'text/markdown',
        url: `${origin}/posts/`,
        description:
          'Complete archive of posts on Because Developers are Awesome. Every page and article URL supports Accept: text/markdown content negotiation for clean Markdown without site chrome.',
        capabilities: ['markdown', 'content-negotiation', 'articles'],
        tags: ['markdown', 'articles', 'blog', 'archive'],
        representativeQueries: [
          "read Adrian Hall's blog posts in Markdown format",
          'browse the archive of articles on Because Developers are Awesome',
          'fetch a clean Markdown version of a blog.adrianhall.uk article',
        ],
      },
    ],
  };
}

export function buildAiCatalogResponse(siteInput?: URL | string): Response {
  const catalog = buildAiCatalog(siteInput);
  return new Response(`${JSON.stringify(catalog, null, 2)}\n`, {
    headers: {
      'Content-Type': AI_CATALOG_CONTENT_TYPE,
      'Access-Control-Allow-Origin': '*',
    },
  });
}
