import { createFromSource } from 'fumadocs-core/search/server';
import { source } from '@/lib/source';

export const revalidate = false;

export const { staticGET: GET } = createFromSource(source, {
  language: 'english',
  // The description is the first paragraph again, and pictures and [!NOTE] markers are nothing to search for.
  buildIndex: async ({ url, data }) => {
    const { headings, contents } = await data.structuredData();
    return {
      id: url,
      url,
      title: data.title,
      structuredData: {
        headings,
        contents: contents.filter((c) => !c.content.startsWith('![')).map((c) => ({ ...c, content: c.content.replace(/^(> )?\[!\w+\]\s*(> )?/, '') })),
      },
    };
  },
});
