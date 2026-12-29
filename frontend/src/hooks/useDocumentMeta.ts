import { useEffect } from 'react';

interface DocumentMetaOptions {
  title?: string;
  description?: string;
  canonical?: string;
  ogImage?: string;
  ogType?: string;
  noindex?: boolean;
  lang?: string;
  jsonLd?: Record<string, any> | null;
}

const DEFAULT_TITLE = 'Pathd • Media Tracker & Guides';
const DEFAULT_DESCRIPTION =
  'Track, discover and organize movies, TV shows, anime, books, comics, manga, and video games. Create and explore community chronological guides.';
const DEFAULT_CANONICAL = 'https://pathd.net/';
const DEFAULT_OG_IMAGE = 'https://pathd.net/logo-horizontal-tagline-dark.png';

function setMetaTag(attr: 'name' | 'property', key: string, content: string) {
  let el = document.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function setCanonical(href: string) {
  let el = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', 'canonical');
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

export function useDocumentMeta({
  title,
  description,
  canonical,
  ogImage,
  ogType,
  noindex,
  lang,
  jsonLd,
}: DocumentMetaOptions) {
  useEffect(() => {
    if (!title && !description && !canonical && !jsonLd && noindex === undefined && !lang && !ogType) return;

    const resolvedTitle = title || DEFAULT_TITLE;
    const resolvedDesc = description || DEFAULT_DESCRIPTION;
    const resolvedCanonical = canonical || DEFAULT_CANONICAL;
    const resolvedImg = ogImage || DEFAULT_OG_IMAGE;
    const resolvedOgType = ogType || 'website';

    document.title = resolvedTitle;
    if (lang) {
      document.documentElement.lang = lang;
      setMetaTag('property', 'og:locale', lang === 'es' ? 'es_ES' : 'en_US');
      setMetaTag('property', 'og:locale:alternate', lang === 'es' ? 'en_US' : 'es_ES');
    }
    setMetaTag('name', 'description', resolvedDesc);
    setMetaTag('property', 'og:type', resolvedOgType);
    setMetaTag('property', 'og:title', resolvedTitle);
    setMetaTag('property', 'og:description', resolvedDesc);
    setMetaTag('property', 'og:url', resolvedCanonical);
    setMetaTag('property', 'og:image', resolvedImg);
    setMetaTag('name', 'twitter:title', resolvedTitle);
    setMetaTag('name', 'twitter:description', resolvedDesc);
    setMetaTag('name', 'twitter:image', resolvedImg);
    setCanonical(resolvedCanonical);

    if (noindex) {
      setMetaTag('name', 'robots', 'noindex, nofollow');
    } else {
      const existingRobots = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
      if (existingRobots) existingRobots.remove();
    }

    let ldScript = document.querySelector<HTMLScriptElement>('script[data-pathd-dynamic-ld="true"]');
    if (jsonLd) {
      if (!ldScript) {
        ldScript = document.createElement('script');
        ldScript.type = 'application/ld+json';
        ldScript.setAttribute('data-pathd-dynamic-ld', 'true');
        document.head.appendChild(ldScript);
      }
      ldScript.textContent = JSON.stringify(jsonLd);
    } else if (ldScript) {
      ldScript.remove();
    }

    return () => {
      document.title = DEFAULT_TITLE;
      setMetaTag('name', 'description', DEFAULT_DESCRIPTION);
      setMetaTag('property', 'og:type', 'website');
      setMetaTag('property', 'og:title', DEFAULT_TITLE);
      setMetaTag('property', 'og:description', DEFAULT_DESCRIPTION);
      setMetaTag('property', 'og:url', DEFAULT_CANONICAL);
      setMetaTag('property', 'og:image', DEFAULT_OG_IMAGE);
      setMetaTag('name', 'twitter:title', DEFAULT_TITLE);
      setMetaTag('name', 'twitter:description', DEFAULT_DESCRIPTION);
      setMetaTag('name', 'twitter:image', DEFAULT_OG_IMAGE);
      setCanonical(DEFAULT_CANONICAL);
      const robotsMeta = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
      if (robotsMeta) robotsMeta.remove();
      const activeLd = document.querySelector<HTMLScriptElement>('script[data-pathd-dynamic-ld="true"]');
      if (activeLd) activeLd.remove();
    };
  }, [title, description, canonical, ogImage, ogType, noindex, lang, jsonLd]);
}
