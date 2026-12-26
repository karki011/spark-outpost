import { refusedBundleId } from './mac-control.ts';
const bundles = new Map([
  ['Activity Monitor', 'com.apple.ActivityMonitor'],
  ['Books', 'com.apple.iBooksX'],
  ['Calculator', 'com.apple.calculator'],
  ['Calendar', 'com.apple.iCal'],
  ['Chess', 'com.apple.Chess'],
  ['Clock', 'com.apple.clock'],
  ['Contacts', 'com.apple.AddressBook'],
  ['Dictionary', 'com.apple.Dictionary'],
  ['FaceTime', 'com.apple.FaceTime'],
  ['Finder', 'com.apple.finder'],
  ['Font Book', 'com.apple.FontBook'],
  ['Freeform', 'com.apple.freeform'],
  ['Image Capture', 'com.apple.Image_Capture'],
  ['Journal', 'com.apple.journal'],
  ['Keynote', 'com.apple.iWork.Keynote'],
  ['Mail', 'com.apple.mail'],
  ['Maps', 'com.apple.Maps'],
  ['Messages', 'com.apple.MobileSMS'],
  ['Music', 'com.apple.Music'],
  ['News', 'com.apple.news'],
  ['Notes', 'com.apple.Notes'],
  ['Numbers', 'com.apple.iWork.Numbers'],
  ['Pages', 'com.apple.iWork.Pages'],
  ['Photo Booth', 'com.apple.PhotoBooth'],
  ['Photos', 'com.apple.Photos'],
  ['Podcasts', 'com.apple.podcasts'],
  ['Preview', 'com.apple.Preview'],
  ['QuickTime Player', 'com.apple.QuickTimePlayerX'],
  ['Reminders', 'com.apple.reminders'],
  ['Slack', 'com.tinyspeck.slackmacgap'],
  ['Stickies', 'com.apple.Stickies'],
  ['Stocks', 'com.apple.stocks'],
  ['TV', 'com.apple.TV'],
  ['TextEdit', 'com.apple.TextEdit'],
  ['Voice Memos', 'com.apple.VoiceMemos'],
  ['Weather', 'com.apple.weather'],
  ['Xcode', 'com.apple.dt.Xcode'],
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
names.set('x code', 'Xcode');
names.set('apple tv', 'TV');

export const pilotAliases = [...names.keys()] as readonly string[];
export function pilotAppName(alias: string) {
  const name = names.get(alias.toLowerCase());
  return name && pilotBundleId(name) ? name : undefined;
}

export function pilotTitleApps(text: string): string[] | undefined {
  if (text.length > 180 || /[^a-zA-Z ,.?'’]/u.test(text)) return;
  const match =
    /^(?:please )?(?:read|tell me|what is|what are|what's) (?:the )?(?:current )?window titles? (?:in|of|from) (.+?)[.?]?$/.exec(
      text.trim().toLowerCase().replaceAll('’', "'").replace(/ +/g, ' '),
    );
  if (!match) return;
  const titles: string[] = [];
  for (const name of match[1]!.split(/,? (?:and then|then|and) |, /)) {
    const app = pilotAppName(name);
    if (!app || titles.includes(app) || titles.length >= 3) return;
    titles.push(app);
  }
  return titles;
}
