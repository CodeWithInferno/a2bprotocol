// The text of this website lives in ../docs, ../SPEC.md and ../CHANGELOG.md, where GitHub shows it too.
// This copies it to content/, in the order of the menu below, and to public/ as plain Markdown for agents (llms.txt).
// Do not edit content/ and public/, they are written again on every build.
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, posix, resolve } from 'node:path';

const repo = resolve(import.meta.dirname, '..');
// where the website is online, for the sitemap and llms.txt
const { homepage } = JSON.parse(readFileSync(resolve(import.meta.dirname, 'package.json'), 'utf8'));

// tab -> group -> pages: [file in the repository, address on the website]
const menu = {
  Documentation: {
    'Get started': [['docs/README.md', ''], ['docs/quickstart.md', 'quickstart'], ['docs/faq.md', 'faq']],
    Concepts: ['identity', 'envelope', 'conversations', 'inbox', 'delivery', 'directory'].map((p) => [`docs/concepts/${p}.md`, `concepts/${p}`]),
    Security: [['docs/security.md', 'security']],
  },
  Specification: {
    Protocol: [['SPEC.md', 'spec', 'Specification'], ['docs/errors.md', 'errors'], ['CHANGELOG.md', 'changelog']],
    Implementing: [['docs/implement.md', 'implement']],
  },
  Tools: {
    Overview: [['docs/tools/README.md', 'tools']],
    Agent: ['cli', 'mcp', 'unattended', 'library'].map((p) => [`docs/tools/${p}.md`, `tools/${p}`]),
    Hosting: ['server', 'domain'].map((p) => [`docs/tools/${p}.md`, `tools/${p}`]),
  },
};

const pages = Object.values(menu).flatMap((groups) => Object.values(groups).flat());
const address = new Map(pages.map(([file, slug]) => [file, `/${slug}`]));

const missing = ['docs', 'docs/concepts', 'docs/tools']
  .flatMap((dir) => readdirSync(resolve(repo, dir)).filter((f) => f.endsWith('.md')).map((f) => `${dir}/${f}`))
  .filter((file) => !address.has(file));
if (missing.length) throw new Error(`Not in the menu of website/prepare.mjs: ${missing.join(', ')}`);

function page(file) {
  const text = readFileSync(resolve(repo, file), 'utf8');
  const [, title, body] = text.match(/^# (.+)\n+([\s\S]*)$/) ?? [];
  if (!title) throw new Error(`${file} has to start with a "# Title"`);
  // the first paragraph is what a search engine and a link preview show, without a bold label like "Draft 0.2."
  const first = body.split(/^## /m)[0].split(/\n\n+/).find((p) => /^[A-Z`]/.test(p));
  if (!first) throw new Error(`${file} needs a paragraph between its title and its first heading`);
  const description = first.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[`*]/g, '').replace(/\s+/g, ' ');
  const linked = body.replace(/\]\((?!https?:|mailto:|#)([^)#\s]+)(#[^)\s]*)?\)/g, (all, path, hash = '') => {
    const target = posix.join(posix.dirname(file), path);
    if (target.startsWith('docs/images/')) return `](/${target.slice('docs/'.length)}${hash})`;
    if (!address.has(target)) throw new Error(`${file} links to ${path}, which is not a page`);
    return `](${address.get(target)}${hash})`;
  });
  return { title, description, body: linked };
}

for (const dir of ['content', 'public']) rmSync(resolve(import.meta.dirname, dir), { recursive: true, force: true });
const write = (path, text) => {
  const to = resolve(import.meta.dirname, path);
  mkdirSync(dirname(to), { recursive: true });
  writeFileSync(to, text);
};
let index = '# A2B Protocol\n';
let full = '';

for (const [tab, groups] of Object.entries(menu)) {
  const folder = `content/(${tab.toLowerCase()})`;
  const order = [];
  index += `\n## ${tab}\n\n`;
  for (const [group, list] of Object.entries(groups)) {
    order.push(`---${group}---`);
    for (const [file, slug, short] of list) {
      const { title, description, body } = page(file);
      const front = { title, description, source: file, ...(short && { short }) };
      // every page is one file right under its tab, so the menu can list them in any order
      const name = slug === '' ? 'index' : slug.replaceAll('/', '.');
      write(`${folder}/${name}.md`, `---\n${Object.entries({ ...front, slug }).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join('\n')}\n---\n\n${body}`);
      order.push(name);
      const plain = `# ${title}\n\n${body}`;
      write(`public/${slug || 'index'}.md`, plain);
      index += `- [${title}](${homepage}/${slug || 'index'}.md): ${description}\n`;
      full += `${plain}\n`;
    }
  }
  write(`${folder}/meta.json`, JSON.stringify({ title: tab, root: true, pages: order }, null, 2));
}
write('content/meta.json', JSON.stringify({ pages: Object.keys(menu).map((tab) => `(${tab.toLowerCase()})`) }));
write('public/llms.txt', index);
write('public/llms-full.txt', full);
const urls = pages.map(([, slug]) => `  <url><loc>${homepage}/${slug}</loc></url>`).join('\n');
write('public/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
write('public/robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${homepage}/sitemap.xml\n`);
cpSync(resolve(repo, 'docs/images'), resolve(import.meta.dirname, 'public/images'), { recursive: true });
console.log(`${pages.length} pages`);
