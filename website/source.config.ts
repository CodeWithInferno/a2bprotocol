import { defineConfig } from 'fumadocs-mdx/config';
import { remarkMdxMermaid } from 'fumadocs-core/mdx-plugins';
import { remarkGithub } from './lib/remark-github';

export default defineConfig({
  mdxOptions: {
    remarkPlugins: (v) => [remarkGithub, remarkMdxMermaid, ...v],
  },
});
