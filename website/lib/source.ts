import { defineDocs } from 'fumadocs-mdx/macro';
import { loader } from 'fumadocs-core/source';
import { metaSchema, pageSchema } from 'fumadocs-core/source/schema';
import { z } from 'zod';

const docs = defineDocs({
  dir: 'content',
  docs: {
    // written by prepare.mjs
    schema: pageSchema.extend({ slug: z.string(), source: z.string(), short: z.string().optional() }),
  },
  meta: { schema: metaSchema },
});

export const source = loader(docs.toFumadocsSource(), {
  baseUrl: '/',
  slugs: (file) => ('slug' in file.data ? String(file.data.slug).split('/').filter(Boolean) : undefined),
  pageTree: {
    transformers: [
      {
        // the name of the whole website, search results would show it in front of every page
        root: (node) => ({ ...node, name: '' }),
        file(node, path) {
          const file = path ? this.storage.read(path) : undefined;
          if (file?.format === 'page' && file.data.short) node.name = file.data.short;
          return node;
        },
      },
    ],
  },
});
