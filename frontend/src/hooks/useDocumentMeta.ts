import { useEffect } from 'react';

interface DocumentMetaOptions {
  title?: string;
  description?: string;
  canonical?: string;
  ogImage?: string;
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
  jsonLd,
}: DocumentMetaOptions) {
  useEffect(() => {
    if (!title && !description && !canonical && !jsonLd) return;

    const resolvedTitle = title || DEFAULT_TITLE;
    const resolvedDesc = description || DEFAULT_DESCRIPTION;
    const resolvedCanonical = canonical || DEFAULT_CANONICAL;
    const resolvedImg = ogImage || DEFAULT_OG_IMAGE;

    document.title = resolvedTitle;
    setMetaTag('name', 'description', resolvedDesc);
    setMetaTag('property', 'og:title', resolvedTitle);
    setMetaTag('property', 'og:description', resolvedDesc);
    setMetaTag('property', 'og:url', resolvedCanonical);
    setMetaTag('property', 'og:image', resolvedImg);
    setMetaTag('name', 'twitter:title', resolvedTitle);
    setMetaTag('name', 'twitter:description', resolvedDesc);
    setMetaTag('name', 'twitter:image', resolvedImg);
    setCanonical(resolvedCanonical);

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
      setMetaTag('property', 'og:title', DEFAULT_TITLE);
      setMetaTag('property', 'og:description', DEFAULT_DESCRIPTION);
      setMetaTag('property', 'og:url', DEFAULT_CANONICAL);
      setMetaTag('property', 'og:image', DEFAULT_OG_IMAGE);
      setCanonical(DEFAULT_CANONICAL);
      const activeLd = document.querySelector<HTMLScriptElement>('script[data-pathd-dynamic-ld="true"]');
      if (activeLd) activeLd.remove();
    };
  }, [title, description, canonical, ogImage, jsonLd]);
}
