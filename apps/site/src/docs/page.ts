import '../styles/docs.css';

export function setupDocs() {
  const sidebar = document.querySelector<HTMLElement>('#docs-nav');
  if (sidebar) {
    const search = document.createElement('input');
    search.type = 'search';
    search.placeholder = 'Search guide titles';
    search.setAttribute('aria-label', search.placeholder);
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    sidebar.prepend(search, status);
    search.addEventListener('input', () => {
      const query = search.value.trim().toLowerCase();
      let matches = 0;
      for (const section of sidebar.querySelectorAll<HTMLElement>(':scope > ul > li')) {
        const before = matches;
        for (const item of section.querySelectorAll('li')) {
          item.hidden = !item.textContent.toLowerCase().includes(query);
          if (!item.hidden) matches++;
        }
        section.hidden = before === matches;
      }
      sidebar.scrollTop = 0;
      status.textContent = query ? matches + (matches === 1 ? ' guide' : ' guides') : '';
    });
    sidebar.closest('main')?.addEventListener('click', (event) => {
      if (!(event.target instanceof Element && event.target.closest('.docs-jump'))) return;
      event.preventDefault();
      search.focus();
      search.scrollIntoView({ block: 'start' });
    });
  }
}
