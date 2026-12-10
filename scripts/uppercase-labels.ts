import { cssDeclarations } from './font-floor.ts';

interface UppercaseLabel {
  line: number;
  selector: string;
}

interface DateTile {
  file: string;
  selector: string;
}

const DATE_TILES: DateTile[] = [
  { file: 'apps/web/src/calendar/today.css', selector: '.td-date-tile span' },
  { file: 'apps/web/src/island/island-meeting.css', selector: '.isl-date-month' },
];

export function isDateTile(file: string, selector: string): boolean {
  return DATE_TILES.some((tile) => tile.file === file && tile.selector === selector);
}

export function findUppercase(text: string): UppercaseLabel[] {
  return cssDeclarations(text)
    .filter(
      ({ property, value }) =>
        property === 'text-transform' && /(?<![-\w])uppercase(?![-\w])/i.test(value),
    )
    .map(({ line, selector }) => ({ line, selector }));
}
