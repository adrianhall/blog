import type { APIContext } from 'astro';
import { buildAiCatalogResponse } from '../../utils/ai-catalog';

// AI Catalog v0.9 manifest at `/.well-known/ai-catalog.json`.
export function GET(context: APIContext) {
  return buildAiCatalogResponse(context.site);
}
