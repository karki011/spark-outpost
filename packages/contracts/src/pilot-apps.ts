import { refusedBundleId } from './mac-control.ts';
const bundles = new Map([
  ['Activity Monitor', 'com.apple.ActivityMonitor'],
  ['Books', 'com.apple.iBooksX'],
  ['Calculator', 'com.apple.calculator'],
  ['Calendar', 'com.apple.iCal'],
  ['Chess', 'com.apple.Chess'],
  ['Clock', 'com.apple.clock'],
  ['Dictionary', 'com.apple.Dictionary'],
  ['FaceTime', 'com.apple.FaceTime'],
  ['Finder', 'com.apple.finder'],
  ['Font Book', 'com.apple.FontBook'],
  ['Freeform', 'com.apple.freeform'],
  ['Mail', 'com.apple.mail'],
  ['Maps', 'com.apple.Maps'],
  ['Messages', 'com.apple.MobileSMS'],
  ['Music', 'com.apple.Music'],
  ['Notes', 'com.apple.Notes'],
  ['Photos', 'com.apple.Photos'],
  ['Podcasts', 'com.apple.podcasts'],
  ['Preview', 'com.apple.Preview'],
  ['QuickTime Player', 'com.apple.QuickTimePlayerX'],
  ['Reminders', 'com.apple.reminders'],
  ['Slack', 'com.tinyspeck.slackmacgap'],
  ['Stickies', 'com.apple.Stickies'],
  ['Stocks', 'com.apple.stocks'],
  ['TextEdit', 'com.apple.TextEdit'],
  ['Voice Memos', 'com.apple.VoiceMemos'],
  ['Weather', 'com.apple.weather'],
  ['Zoom', 'us.zoom.xos'],
]);

export function pilotBundleId(app: string): string | null {
  const id = bundles.get(app);
  return id && !refusedBundleId(id) ? id : null;
}

const names = new Map([...bundles.keys()].map((app) => [app.toLowerCase(), app]));
names.set('quick time player', 'QuickTime Player');
names.set('text edit', 'TextEdit');
names.set('face time', 'FaceTime');

export const pilotAliases = [...names.keys()] as readonly string[];
export function pilotAppName(alias: string) {
  const name = names.get(alias.toLowerCase());
  return name && pilotBundleId(name) ? name : undefined;
}
