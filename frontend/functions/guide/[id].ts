import { renderWithDynamicSeo, type SeoPagesContext } from '../_seo';

export async function onRequestGet(context: SeoPagesContext<{ id: string }>): Promise<Response> {
  const url = new URL(context.request.url);
  const extension = url.searchParams.get('extension') || undefined;
  return renderWithDynamicSeo(context, {
    kind: 'guide',
    id: context.params.id,
    extension,
  });
}
