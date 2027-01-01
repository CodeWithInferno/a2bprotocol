import { readFileSync } from 'node:fs';
import type { Blockquote, Image, Nodes, Parent, Root } from 'mdast';

const attribute = (name: string, value: string) => ({ type: 'mdxJsxAttribute', name, value });

/** Two things GitHub adds to Markdown: `> [!NOTE]` boxes, and pictures for only light or only dark mode. */
export function remarkGithub() {
  return (tree: Root) => visit(tree);
}

function visit(parent: Parent) {
  parent.children = parent.children.map((node: Nodes) => {
    if ('children' in node) visit(node);
    if (node.type === 'blockquote') return callout(node);
    if (node.type === 'image') return picture(node);
    return node;
  }) as Parent['children'];
}

function callout(node: Blockquote) {
  const text = node.children[0]?.type === 'paragraph' ? node.children[0].children[0] : undefined;
  const kind = text?.type === 'text' ? text.value.match(/^\[!(NOTE|WARNING)\]\n/) : null;
  if (text?.type !== 'text' || !kind) return node;
  text.value = text.value.slice(kind[0].length);
  return { type: 'mdxJsxFlowElement', name: 'Callout', attributes: [attribute('type', kind[1] === 'NOTE' ? 'info' : 'warn')], children: node.children };
}

function picture(node: Image) {
  const mode = node.url.match(/#gh-(light|dark)-mode-only$/)?.[1];
  if (!mode) return node;
  const src = node.url.split('#')[0]!;
  // with its size the text below does not jump, and "lazy" skips the picture of the other mode
  const [, width = '', height = ''] = readFileSync(`public${src}`, 'utf8').match(/^<svg[^>]* width="(\d+)" height="(\d+)"/) ?? [];
  const className = mode === 'light' ? 'dark:hidden' : 'hidden dark:block';
  return {
    type: 'mdxJsxTextElement',
    name: 'img',
    attributes: Object.entries({ src, alt: node.alt ?? '', width, height, className, loading: 'lazy' }).map(([k, v]) => attribute(k, v)),
    children: [],
  };
}
