import type { APIContext } from 'astro';
import { buildAiCatalogResponse } from '../../utils/ai-catalog';

// ARD alias at `/.well-known/ard.json` serving the same AI Catalog manifest.
export function GET(context: APIContext) {
  return buildAiCatalogResponse(context.site);
}
