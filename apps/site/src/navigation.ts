type Page = {
  main: HTMLElement;
  title: string;
  description: string;
  restore?: (() => void) | undefined;
};

function pageKey(url: URL) {
  return url.pathname.replace(/\.html$/, '').replace(/\/index$/, '/');
}

function readPage(doc: Document): Page {
  const main = doc.querySelector('main#main');
  if (!(main instanceof HTMLElement)) throw new Error('Missing site content');
  return {
    main,
    title: doc.title,
    description: doc.querySelector<HTMLMetaElement>('meta[name=description]')?.content ?? '',
  };
}

async function loadPage(url: URL, signal: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok || new URL(response.url).origin !== location.origin)
    throw new Error('Page unavailable');
  const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
  if (
    doc.querySelector<HTMLScriptElement>('script[type=module]')?.src !==
    document.querySelector<HTMLScriptElement>('script[type=module]')?.src
  )
    throw new Error('Site version changed');
  return readPage(doc);
}

function changeGuide(guide: HTMLElement, incoming: HTMLElement) {
  const current = incoming.querySelector<HTMLAnchorElement>('#docs-nav [aria-current]');
  const article = incoming.querySelector('article');
  if (!current || !article) throw new Error('Missing guide');
  guide.querySelector('article')?.replaceWith(article);
  for (const link of guide.querySelectorAll<HTMLAnchorElement>('#docs-nav a')) {
    if (link.href === current.href) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

export function setupNavigation(
  mount: (main: HTMLElement) => Page['restore'],
  updateNav: () => void,
) {
  let active = readPage(document);
  let key = pageKey(new URL(location.href));
  active.restore = mount(active.main);
  updateNav();
  if (!window.navigation) return;
  const pages = new Map([[key, active]]);
  let guideKey = active.main.matches('.docs') ? key : undefined;
  window.navigation.addEventListener('navigate', (event) => {
    if (
      !event.canIntercept ||
      event.downloadRequest !== null ||
      event.formData ||
      event.navigationType === 'reload'
    )
      return;
    if (event.navigationType === 'traverse' && !event.destination.sameDocument) return;
    const url = new URL(event.destination.url);
    const next = pageKey(url);
    if (
      url.origin !== location.origin ||
      url.search ||
      !/^\/(?:features|security|changelog|docs\/[a-z0-9-]*)?$/.test(next)
    )
      return;
    if (next === key && event.hashChange) return;
    event.intercept({
      focusReset: 'manual',
      async handler() {
        try {
          const page = pages.get(next) ?? (await loadPage(url, event.signal));
          if (event.signal.aborted) return;
          const isGuide = page.main.matches('.docs');
          const guide = isGuide && guideKey ? pages.get(guideKey) : undefined;
          const fresh = !pages.has(next);
          if (fresh && guide && guideKey) {
            changeGuide(guide.main, page.main);
            page.main = guide.main;
            pages.delete(guideKey);
          }
          if (active.main !== page.main) active.main.replaceWith(page.main);
          if (fresh && !guide) page.restore = mount(page.main);
          if (isGuide) guideKey = next;
          pages.set(next, page);
          active = page;
          key = next;
          document.title = page.title;
          const description = document.querySelector<HTMLMetaElement>('meta[name=description]');
          if (description) description.content = page.description;
          updateNav();
          page.restore?.();
          page.main.tabIndex = -1;
          page.main.focus({ preventScroll: true });
        } catch {
          if (!event.signal.aborted) location.reload();
        }
      },
    });
  });
}
