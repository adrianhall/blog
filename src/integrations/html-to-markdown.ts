// Build-time HTML-to-Markdown conversion for rendered Astro pages.
//
// Converts the final HTML inside <main> rather than MDX source files so that
// listing pages, layouts, and rendered MDX components (Expressive Code,
// Mermaid, Notice, Figure, series navigation) are all covered consistently.

import { unified } from 'unified';
import rehypeParse from 'rehype-parse';
import rehypeRemark from 'rehype-remark';
import remarkGfm from 'remark-gfm';
import remarkStringify from 'remark-stringify';

interface HastText {
  type: 'text';
  value: string;
}

interface HastElement {
  type: 'element';
  tagName: string;
  properties?: Record<string, unknown>;
  children: HastNode[];
}

interface HastRoot {
  type: 'root';
  children: HastNode[];
}

type HastNode = HastRoot | HastElement | HastText | { type: string; children?: HastNode[]; value?: string };

const STRIP_TAGS = new Set([
  'script',
  'style',
  'link',
  'svg',
  'button',
  'noscript',
  'template',
]);

const STRIP_CLASSES = new Set([
  'share',
  'comments',
  'article-rail',
  'sr-only',
  'skip-link',
  'pagination-spacer',
]);

function isElement(node: HastNode): node is HastElement {
  return node.type === 'element';
}

function getClasses(el: HastElement): string[] {
  const raw = el.properties?.className;
  if (Array.isArray(raw)) {
    return raw.map(String);
  }
  if (typeof raw === 'string') {
    return raw.split(/\s+/).filter(Boolean);
  }
  return [];
}

function hasClass(el: HastElement, name: string): boolean {
  return getClasses(el).includes(name);
}

function textContent(node: HastNode): string {
  if (node.type === 'text' && typeof node.value === 'string') {
    return node.value;
  }
  if ('children' in node && Array.isArray(node.children)) {
    return node.children.map(textContent).join('');
  }
  return '';
}

function findFirstElement(node: HastNode, predicate: (el: HastElement) => boolean): HastElement | null {
  if (isElement(node) && predicate(node)) {
    return node;
  }
  if ('children' in node && Array.isArray(node.children)) {
    for (const child of node.children) {
      const found = findFirstElement(child, predicate);
      if (found) return found;
    }
  }
  return null;
}

function findAllElements(node: HastNode, predicate: (el: HastElement) => boolean, out: HastElement[] = []): HastElement[] {
  if (isElement(node) && predicate(node)) {
    out.push(node);
  }
  if ('children' in node && Array.isArray(node.children)) {
    for (const child of node.children) {
      findAllElements(child, predicate, out);
    }
  }
  return out;
}

function makeCodeBlock(code: string, lang: string): HastElement {
  return {
    type: 'element',
    tagName: 'pre',
    properties: {},
    children: [
      {
        type: 'element',
        tagName: 'code',
        properties: lang ? { className: [`language-${lang}`] } : {},
        children: [{ type: 'text', value: code }],
      },
    ],
  };
}

function convertExpressiveCode(el: HastElement): HastElement {
  const pre = findFirstElement(el, (child) => child.tagName === 'pre');
  const rawLang = pre?.properties?.dataLanguage ?? pre?.properties?.['data-language'];
  const lang = typeof rawLang === 'string' && rawLang.trim() && rawLang.trim() !== 'plaintext'
    ? rawLang.trim()
    : '';

  const ecLines = pre ? findAllElements(pre, (child) => hasClass(child, 'ec-line')) : [];
  let code: string;

  if (ecLines.length > 0) {
    // Each .ec-line holds an optional .gutter (line numbers) and a .code div.
    // Empty code lines contain a lone "\n" inside .code, so stripping line breaks
    // per line preserves blank lines and leading indentation without duplicating newlines.
    code = ecLines
      .map((line) => {
        const codeCell = findFirstElement(line, (child) => hasClass(child, 'code'));
        return textContent(codeCell ?? line).replace(/\r?\n/g, '');
      })
      .join('\n');
  } else if (pre) {
    code = textContent(pre).replace(/\r\n/g, '\n').replace(/^\n+|\n+$/g, '');
  } else {
    code = '';
  }

  return makeCodeBlock(code, lang);
}

function convertMermaid(el: HastElement): HastElement {
  const code = textContent(el).replace(/\r\n/g, '\n').replace(/^\n+|\n+$/g, '');
  return makeCodeBlock(code, 'mermaid');
}

function transformNodes(nodes: HastNode[]): HastNode[] {
  const out: HastNode[] = [];

  for (const node of nodes) {
    if (!isElement(node)) {
      out.push(node);
      continue;
    }

    if (STRIP_TAGS.has(node.tagName)) {
      continue;
    }

    const classes = getClasses(node);
    if (classes.some((c) => STRIP_CLASSES.has(c))) {
      continue;
    }

    if (node.tagName === 'div' && hasClass(node, 'expressive-code')) {
      out.push(convertExpressiveCode(node));
      continue;
    }

    if (node.tagName === 'pre' && hasClass(node, 'mermaid')) {
      out.push(convertMermaid(node));
      continue;
    }

    if (node.tagName === 'aside' && hasClass(node, 'notice')) {
      out.push({
        type: 'element',
        tagName: 'blockquote',
        properties: {},
        children: transformNodes(node.children),
      });
      continue;
    }

    if (node.tagName === 'figure') {
      const transformed = transformNodes(node.children).map((child) => {
        if (isElement(child) && child.tagName === 'figcaption') {
          return {
            type: 'element',
            tagName: 'p',
            properties: {},
            children: [
              {
                type: 'element',
                tagName: 'em',
                properties: {},
                children: child.children,
              },
            ],
          } satisfies HastElement;
        }
        return child;
      });
      out.push(...transformed);
      continue;
    }

    if (node.tagName === 'p' && hasClass(node, 'post-meta')) {
      const parts = transformNodes(node.children).map((child) => {
        if (isElement(child) && child.tagName === 'span' && textContent(child).trim() === '·') {
          return { type: 'text', value: ' · ' } satisfies HastText;
        }
        return child;
      });
      out.push({ ...node, children: parts });
      continue;
    }

    if (node.tagName === 'ol' && hasClass(node, 'journey-nodes')) {
      const items = node.children.map((child) => {
        if (!isElement(child) || child.tagName !== 'li') return child;
        const company = findFirstElement(child, (el) => hasClass(el, 'node-company'));
        const title = findFirstElement(child, (el) => hasClass(el, 'node-title'));
        const years = findFirstElement(child, (el) => hasClass(el, 'node-years'));
        if (!company || !title || !years) {
          return { ...child, children: transformNodes(child.children) };
        }
        return {
          type: 'element',
          tagName: 'li',
          properties: {},
          children: [
            {
              type: 'element',
              tagName: 'strong',
              properties: {},
              children: [{ type: 'text', value: textContent(company).trim() }],
            },
            {
              type: 'text',
              value: ` — ${textContent(title).trim()} (${textContent(years).trim()})`,
            },
          ],
        } satisfies HastElement;
      });
      out.push({ ...node, children: items });
      continue;
    }

    if (node.tagName === 'nav' && hasClass(node, 'pagination-nav')) {
      const links = transformNodes(node.children).filter(
        (child) => isElement(child) && child.tagName === 'a',
      );
      if (links.length > 0) {
        const inline: HastNode[] = [];
        links.forEach((link, idx) => {
          if (idx > 0) inline.push({ type: 'text', value: ' · ' });
          inline.push(link);
        });
        out.push({
          type: 'element',
          tagName: 'p',
          properties: {},
          children: inline,
        });
      }
      continue;
    }

    out.push({
      ...node,
      children: transformNodes(node.children),
    });
  }

  return out;
}

function rehypeCleanForMarkdown() {
  return (tree: HastRoot): HastRoot => {
    const main =
      findFirstElement(tree, (el) => el.tagName === 'main' && el.properties?.id === 'main-content') ??
      findFirstElement(tree, (el) => el.tagName === 'main') ??
      findFirstElement(tree, (el) => el.tagName === 'body');

    const sourceChildren = main ? main.children : tree.children;
    return {
      type: 'root',
      children: transformNodes(sourceChildren),
    };
  };
}

const processor = unified()
  .use(rehypeParse)
  .use(rehypeCleanForMarkdown)
  .use(rehypeRemark)
  .use(remarkGfm)
  .use(remarkStringify, {
    bullet: '-',
    emphasis: '*',
    strong: '*',
    fence: '`',
    fences: true,
    listItemIndent: 'one',
    rule: '-',
  });

const AGENT_SEARCH_INSTRUCTIONS =
  'Use this search API to find relevant content across this site with keywords or natural-language queries, instead of crawling individual pages. Results are returned in Markdown.';
const AGENT_SEARCH_METHOD = 'GET';
const AGENT_SEARCH_DOCUMENTATION =
  'https://developers.cloudflare.com/ai-search/how-to/search-for-agents/';

function buildAgentFrontMatter(site: string): string {
  // Append the query template outside URL() so `{query}` is not percent-encoded.
  const endpoint = `${new URL('/.well-known/search', site).href}?q={query}`;
  return [
    '---',
    'agent:',
    `  instructions: ${JSON.stringify(AGENT_SEARCH_INSTRUCTIONS)}`,
    `  endpoint: ${JSON.stringify(endpoint)}`,
    `  method: ${JSON.stringify(AGENT_SEARCH_METHOD)}`,
    `  documentation: ${JSON.stringify(AGENT_SEARCH_DOCUMENTATION)}`,
    '---',
  ].join('\n');
}

export interface HtmlToMarkdownOptions {
  /** Canonical site origin used to emit the Search for Agents front-matter block. */
  site?: string;
}

export function htmlToMarkdown(html: string, options: HtmlToMarkdownOptions = {}): string {
  const rendered = String(processor.processSync(html));
  const body = rendered.replace(/\n{3,}/g, '\n\n').trim();
  if (!options.site) {
    return body ? `${body}\n` : '\n';
  }
  const frontMatter = buildAgentFrontMatter(options.site);
  return body ? `${frontMatter}\n\n${body}\n` : `${frontMatter}\n`;
}
