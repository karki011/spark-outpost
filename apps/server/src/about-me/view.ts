import { ABOUT_ME_MAX_CHARS, aboutMeUsedChars, type AboutMeView } from '@spark-outpost/contracts';
import type { Queryable } from '../persistence/db.ts';
import { sparkPreferences } from '../persistence/setup.ts';
import { aboutMeForSettings } from './lines.ts';
import { listLines } from './store.ts';

export async function aboutMeView(db: Queryable, workspaceId: string): Promise<AboutMeView> {
  const [lines, prefs] = await Promise.all([
    listLines(db, workspaceId),
    sparkPreferences(db, workspaceId),
  ]);
  const texts = lines.map((line) => line.text);
  return {
    text: texts.join('\n'),
    lines,
    usedChars: aboutMeUsedChars(texts),
    maxChars: ABOUT_ME_MAX_CHARS,
    sentChars: aboutMeForSettings(prefs.agentInstructions, prefs.aboutMe).sentChars,
  };
}
