import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { DocsBody, DocsPage, DocsTitle, MarkdownCopyButton } from 'fumadocs-ui/layouts/notebook/page';
import { Callout } from 'fumadocs-ui/components/callout';
import defaultComponents from 'fumadocs-ui/mdx';
import { Mermaid } from '@/components/mermaid';
import { source } from '@/lib/source';

export const dynamicParams = false;

export function generateStaticParams() {
  return source.generateParams();
}

export async function generateMetadata({ params }: PageProps<'/[[...slug]]'>): Promise<Metadata> {
  const page = source.getPage((await params).slug);
  if (!page) notFound();
  const { title, description } = page.data;
  return { title, description, alternates: { canonical: page.url }, openGraph: { title, description, url: page.url } };
}

export default async function Page({ params }: PageProps<'/[[...slug]]'>) {
  const page = source.getPage((await params).slug);
  if (!page) notFound();
  const { body: Text, toc } = await page.data.load();
  return (
    <DocsPage toc={toc} breadcrumb={{ includeSeparator: true, includePage: true }}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <DocsTitle>{page.data.title}</DocsTitle>
        <MarkdownCopyButton markdownUrl={`${page.url === '/' ? '/index' : page.url}.md`} />
      </div>
      <DocsBody>
        <Text components={{ ...defaultComponents, Callout, Mermaid }} />
      </DocsBody>
      <a
        className="text-sm text-fd-muted-foreground hover:text-fd-foreground"
        href={`https://github.com/CodeWithInferno/a2bprotocol/blob/main/${page.data.source}`}
      >
        View this page on GitHub
      </a>
    </DocsPage>
  );
}
