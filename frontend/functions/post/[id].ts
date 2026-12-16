import { renderWithDynamicSeo, type SeoPagesContext } from '../_seo';

export async function onRequestGet(context: SeoPagesContext<{ id: string }>): Promise<Response> {
  return renderWithDynamicSeo(context, {
    kind: 'post',
    id: context.params.id,
  });
}
