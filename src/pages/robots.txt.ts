import type { APIContext } from 'astro';

// robots.txt at the legacy path `/robots.txt`, advertising Content Signals,
// the sitemap, and the AI Catalog manifest.
export function GET(context: APIContext) {
  const site = (context.site ?? new URL('https://blog.adrianhall.uk')).toString().replace(/\/$/, '');
  const body = `User-agent: *
Content-Signal: ai-train=yes, search=yes, ai-input=yes
Allow: /

Sitemap: ${site}/sitemap.xml
Agentmap: ${site}/.well-known/ai-catalog.json
`;
  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}
