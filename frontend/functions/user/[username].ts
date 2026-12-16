import { renderWithDynamicSeo, type SeoPagesContext } from '../_seo';

export async function onRequestGet(context: SeoPagesContext<{ username: string }>): Promise<Response> {
  return renderWithDynamicSeo(context, {
    kind: 'user',
    id: context.params.username,
  });
}
