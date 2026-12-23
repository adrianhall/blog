// Astro integration that emits a `.md` sibling next to every built `.html` page
// during `astro:build:done`. The front Worker (worker/index.ts) serves these
// markdown files when a client negotiates `Accept: text/markdown`.

import type { AstroIntegration } from 'astro';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { htmlToMarkdown } from './html-to-markdown';

function walkHtmlFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    if (statSync(fullPath).isDirectory()) {
      walkHtmlFiles(fullPath, out);
    } else if (entry.endsWith('.html')) {
      out.push(fullPath);
    }
  }
  return out;
}

export default function markdownIntegration(): AstroIntegration {
  let site: string | undefined;

  return {
    name: 'markdown-mirrors',
    hooks: {
      'astro:config:done': ({ config }) => {
        site = config.site;
      },
      'astro:build:done': ({ dir, logger }) => {
        if (!site) {
          throw new Error('markdown-mirrors requires `site` to be configured in astro.config.mjs');
        }

        const distDir = fileURLToPath(dir);
        const htmlFiles = walkHtmlFiles(distDir);

        for (const htmlFile of htmlFiles) {
          const html = readFileSync(htmlFile, 'utf8');
          const md = htmlToMarkdown(html, { site });
          const mdFile = htmlFile.replace(/\.html$/, '.md');
          writeFileSync(mdFile, md, 'utf8');
        }

        logger.info(`Generated ${htmlFiles.length} markdown file(s)`);
      },
    },
  };
}
