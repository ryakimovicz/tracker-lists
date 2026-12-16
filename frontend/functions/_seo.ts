export interface SeoEnv {
  ASSETS: {
    fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  };
  API_BASE_URL?: string;
}

export interface SeoPagesContext<P extends Record<string, string> = Record<string, string>> {
  request: Request;
  env: SeoEnv;
  params: P;
  next: () => Promise<Response>;
}

interface SeoMetaPayload {
  found: boolean;
  title: string;
  description: string;
  image: string;
  url: string;
  og_type?: string;
  twitter_card?: string;
  robots?: string;
  json_ld?: Record<string, unknown> | null;
}

const DEFAULT_API_BASE = 'https://api.pathd.net';
const FETCH_TIMEOUT_MS = 2500;

const BOT_UA_PATTERN =
  /bot|crawl|spider|slurp|mediapartners|whatsapp|discord|twitter|facebookexternalhit|facebot|telegram|slack|linkedin|reddit|pinterest|skype|applebot|google-inspectiontool|googleother|bingpreview|duckduck|yandex|baidu|oai-searchbot|gptbot|chatgpt-user|claudebot|perplexity|opengraph|embedly|iframely|vkshare|w3c_validator|curl|wget|headlesschrome|lighthouse/i;

function shouldInjectDynamicSeo(request: Request): boolean {
  try {
    const url = new URL(request.url);
    if (url.searchParams.get('__seo') === '1') return true;
  } catch {
    // ignore malformed URL
  }
  const ua = request.headers.get('user-agent') || '';
  return BOT_UA_PATTERN.test(ua);
}

declare class HTMLRewriter {
  on(selector: string, handlers: {
    element?: (element: {
      getAttribute: (name: string) => string | null;
      setAttribute: (name: string, value: string) => void;
      setInnerContent: (content: string, options?: { html?: boolean }) => void;
      append: (content: string, options?: { html?: boolean }) => void;
      remove: () => void;
    }) => void;
  }): HTMLRewriter;
  transform(response: Response): Response;
}

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function safeJsonLd(data: Record<string, unknown>): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

export async function renderWithDynamicSeo(
  context: SeoPagesContext,
  query: Record<string, string | undefined>
): Promise<Response> {
  const { request, env } = context;

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return context.next();
  }

  // Fetch the SPA index.html directly from static assets to avoid recursion
  const indexUrl = new URL('/index.html', request.url);
  const assetResponse = await env.ASSETS.fetch(indexUrl);
  if (!assetResponse.ok) {
    return context.next();
  }

  // Fast path for normal human browsers: return static SPA immediately (0ms overhead)
  if (!shouldInjectDynamicSeo(request)) {
    return assetResponse;
  }

  const apiBase = (env.API_BASE_URL || DEFAULT_API_BASE).replace(/\/+$/, '');
  const metaUrl = new URL(`${apiBase}/api/v1/seo/meta`);
  for (const [k, v] of Object.entries(query)) {
    if (v !== undefined && v !== '') {
      metaUrl.searchParams.set(k, v);
    }
  }

  let meta: SeoMetaPayload | null = null;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(metaUrl.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
      // Cache metadata responses at Cloudflare's edge for 5 minutes
      ...({ cf: { cacheTtl: 300, cacheEverything: true } } as Record<string, unknown>),
    });
    if (res.ok) {
      meta = (await res.json()) as SeoMetaPayload;
    }
  } catch {
    // Gracefully fall back to static index.html on timeout or network error
    meta = null;
  } finally {
    clearTimeout(timeoutId);
  }

  if (!meta) {
    return assetResponse;
  }

  const title = meta.title;
  const description = meta.description;
  const image = meta.image;
  const canonicalUrl = meta.url;
  const ogType = meta.og_type || 'website';
  const twitterCard = meta.twitter_card || 'summary_large_image';
  const robots = meta.robots || 'index, follow';

  const rewriter = new HTMLRewriter()
    .on('title', {
      element(el) {
        el.setInnerContent(title);
      },
    })
    .on('link[rel="canonical"]', {
      element(el) {
        el.setAttribute('href', canonicalUrl);
      },
    })
    .on('meta', {
      element(el) {
        const name = el.getAttribute('name');
        const prop = el.getAttribute('property');

        if (name === 'description') {
          el.setAttribute('content', description);
        } else if (name === 'twitter:title') {
          el.setAttribute('content', title);
        } else if (name === 'twitter:description') {
          el.setAttribute('content', description);
        } else if (name === 'twitter:image') {
          el.setAttribute('content', image);
        } else if (name === 'twitter:card') {
          el.setAttribute('content', twitterCard);
        } else if (prop === 'og:title') {
          el.setAttribute('content', title);
        } else if (prop === 'og:description') {
          el.setAttribute('content', description);
        } else if (prop === 'og:image') {
          el.setAttribute('content', image);
        } else if (prop === 'og:image:alt') {
          el.setAttribute('content', title);
        } else if (prop === 'og:url') {
          el.setAttribute('content', canonicalUrl);
        } else if (prop === 'og:type') {
          el.setAttribute('content', ogType);
        }
      },
    })
    .on('script[type="application/ld+json"]', {
      element(el) {
        // Remove homepage WebApplication/FAQPage JSON-LD when injecting page-specific structured data
        if (meta && meta.json_ld) {
          el.remove();
        }
      },
    })
    .on('head', {
      element(el) {
        el.append(`<meta name="robots" content="${escapeAttr(robots)}" />`, { html: true });
        if (meta && meta.json_ld) {
          el.append(
            `<script type="application/ld+json">${safeJsonLd(meta.json_ld)}</script>`,
            { html: true }
          );
        }
      },
    });

  const transformed = rewriter.transform(assetResponse);
  const headers = new Headers(transformed.headers);
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Cache-Control', 'public, max-age=0, s-maxage=300, must-revalidate');
  headers.set('Vary', 'User-Agent');

  return new Response(transformed.body, {
    status: meta.found ? 200 : 404,
    statusText: meta.found ? 'OK' : 'Not Found',
    headers,
  });
}
