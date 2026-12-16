import { renderWithDynamicSeo, type SeoPagesContext } from '../../_seo';

export async function onRequestGet(
  context: SeoPagesContext<{ type: string; id: string }>
): Promise<Response> {
  return renderWithDynamicSeo(context, {
    kind: 'item',
    item_type: context.params.type,
    id: context.params.id,
  });
}
