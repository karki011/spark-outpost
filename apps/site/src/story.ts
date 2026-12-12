import { el } from './dom.ts';

export function mountStory(): void {
  const topics = document.querySelector('.topics');
  for (const chapter of document.querySelectorAll<HTMLElement>('[data-chapter]')) {
    const name = chapter.dataset.chapter;
    const link = el('a', '', name);
    link.href = '#' + chapter.id;
    topics?.append(link);
    chapter.querySelector('.chapter-copy')?.prepend(el('span', 'chapter-number', name));
  }
}
