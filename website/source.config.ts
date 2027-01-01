import json from '@pierre/highlights/langs/json';
import { defineConfig } from 'fumadocs-mdx/config';
import { rehypeCodeDefaultOptions, remarkMdxMermaid } from 'fumadocs-core/mdx-plugins';
import { remarkGithub } from './lib/remark-github';

export default defineConfig({
  mdxOptions: {
    remarkPlugins: (v) => [remarkGithub, remarkMdxMermaid, ...v],
    // The http blocks contain JSON, which is only coloured if its rules are already loaded.
    rehypeCodeOptions: { ...rehypeCodeDefaultOptions, langs: [json] },
  },
});
