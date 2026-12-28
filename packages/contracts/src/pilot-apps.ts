import { refusedBundleId } from './mac-control.ts';
const directApps = new Map([
  ['terminal', 'com.apple.Terminal'],
  ['command terminal', 'com.apple.Terminal'],
  ['system settings', 'com.apple.systempreferences'],
  ['chrome', 'com.google.Chrome'],
  ['google chrome', 'com.google.Chrome'],
  ['safari', 'com.apple.Safari'],
]);

export function spokenAppTarget(text: string) {
  if (text.length > 120 || /\p{C}/u.test(text)) return null;
  const match =
    /^(?:(?:can|could|would) you )?(?:please,? )?(?:open|launch|activate|switch (?:over )?to) (?:(?:the|a) )?([a-z]+(?: [a-z]+){0,2}?)( app)?[.?!]?$/i.exec(
      text
        .trim()
        .replace(/ +/g, ' ')
        .replace(/,? (?:for me(?:,? please)?|please)[.?!]?$/i, ''),
    );
  return match ? { name: match[1]!.toLowerCase(), explicitApp: !!match[2] } : null;
}

export function directAppCommand(text: string) {
  if (
    text.length <= 120 &&
    !/\p{C}/u.test(text) &&
    /^(?:(?:can|could|would) you )?(?:please,? )?(?:open|launch|start|pull up|bring up|switch to|go to|take me to) (?:(?:my|the|a) )?(?:default )?(?:web )?browser(?:,? (?:for me(?:,? please)?|please))?[.?!]?$/i.test(
      text.trim().replace(/ +/g, ' '),
    )
  )
    return 'open:default-browser';
  const target = spokenAppTarget(text)?.name;
  if (!target) return null;
  const id = directBundleId(target);
  return id ? 'open:' + id : null;
}

export function directBundleId(target: string) {
  const app = pilotAppName(target);
  return app ? pilotBundleId(app) : directApps.get(target);
}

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
names.set('zoom workplace', 'Zoom');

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

export const PILOT_READY_MS = 90000;

export function pilotTaskApp(content: string): string | null {
  if (content.length > 180 || /[^a-zA-Z ,.?'’]/u.test(content)) return null;
  const titles = pilotTitleApps(content);
  if (titles) return titles.length === 1 ? titles[0]! : null;
  const match =
    /^(?:please )?(?:(?:open|launch|activate|switch (?:over )?to|read) |read (?:the )?(?:current )?(?:selected item|selected row|selected tab|selection|display|duration|file name) (?:in|of|from) )([a-z]+(?: [a-z]+){0,2})[.?]?$/i.exec(
      content.trim(),
    );
  const app = match && pilotAppName(match[1]!);
  return app || null;
}

export function pilotReadApp(content: string) {
  return /^Read the (?:window title|selected item|selected row|selected tab|selection|display|duration|file name) in [a-z ]+$/i.test(
    content,
  )
    ? pilotTaskApp(content)
    : null;
}

const namedApp = new RegExp('\\b(?:' + pilotAliases.join('|') + ')\\b', 'g');
export interface PilotCandidate {
  app: string;
  request: string;
  intent: 'open_app' | 'read_app';
  local: boolean;
}

export function pilotCandidate(text: string): PilotCandidate | null {
  if (text.length > 180 || /[^a-zA-Z ,.?’']/u.test(text)) return null;
  const normalized = text.trim().toLowerCase().replaceAll('’', "'").replace(/ +/g, ' ');
  const [name, extra] = normalized.match(namedApp) ?? [];
  const app = name && pilotAppName(name);
  if (!app || extra) return null;
  const request = normalized.replace(name, 'ExampleApp');
  const phrase = request
    .replace(/[.?]$/, '')
    .replace(/^(?:(?:can|could|would) you |please,? )/, '')
    .replace(/,? please$/, '');
  if (
    /^(?:open|launch|switch to|activate|switch over to) (?:the )?ExampleApp(?: app)?$/.test(phrase)
  )
    return { app, request, intent: 'open_app', local: true };
  const conversational = phrase
    .replace(/^(?:i'd like to |i would like to )/, '')
    .replace(/\b(?:the )?ExampleApp app\b/, 'ExampleApp')
    .replace(/ for me$/, '');
  if (
    /^(?:open|launch|pull up|show me|go to|take me to|start|bring up|switch (?:over )?to) ExampleApp$/.test(
      conversational,
    ) ||
    /^get ExampleApp ready$/.test(conversational) ||
    /^bring ExampleApp (?:to the front|to the foreground|forward)$/.test(conversational)
  )
    return { app, request, intent: 'open_app', local: false };
  if (
    /^read (?:ExampleApp|(?:the )?(?:current )?(?:result|expression and result|display|title|window title|selection|selected item|selected row|selected tab|file name|duration|text|contents) (?:in|of|from) ExampleApp)(?:,? do not change anything)?$/.test(
      phrase,
    ) ||
    /^in ExampleApp,? read the file name, elapsed time,? and duration(?:,? do not play it)?$/.test(
      phrase,
    )
  )
    return { app, request, intent: 'read_app', local: true };
  if (
    /^(?:what does ExampleApp (?:say|show)|tell me what ExampleApp shows)$/.test(conversational) ||
    /^(?:read )?(?:what is|what's) (?:(?:visible|shown|showing) )?in ExampleApp$/.test(
      conversational,
    ) ||
    /^what (?:number|value|text) is (?:showing|displayed|visible) in ExampleApp$/.test(
      conversational,
    ) ||
    /^(?:tell me|read|what is|what's) the (?:active |current |displayed )?(?:file name|duration|result|value|window title|document title|subject line)(?: shown)? in ExampleApp$/.test(
      conversational,
    ) ||
    /^in ExampleApp,? (?:what is|what's) the (?:window title|document title|file name|duration|result)$/.test(
      conversational,
    )
  )
    return { app, request, intent: 'read_app', local: false };
  return null;
}

const routingWords = new Set(
  (
    'a activate active again app application at back be bring can check could current currently ' +
    'display displayed do down exampleapp file focus focused for foreground front get give go have ' +
    "i i'd in into is it its keep launch let like look make me my name need now of on open opened " +
    'please pop pull put read ready result right running say screen see selected show showing start ' +
    "switch take tell the this title to top up value visible want what what's window with would you"
  ).split(' '),
);

export function conversationalApp(text: string) {
  if (text.length > 180 || /[^a-zA-Z ,?’'.]/u.test(text)) return null;
  const line = text
    .trim()
    .toLowerCase()
    .replaceAll('’', "'")
    .replace(/ +/g, ' ')
    .replace(/[?.]$/, '');
  const [name, extra] = line.match(namedApp) ?? [];
  const app = name && pilotAppName(name);
  if (!app || extra || /[?.]|\bexampleapp\b/.test(line)) return null;
  const request = line.replace(name, 'ExampleApp');
  const words = request.toLowerCase().split(/[, ]+/);
  if (words.length < 3 || words.length > 18 || !words.every((word) => routingWords.has(word)))
    return null;
  if (
    !/^(?:please|can you|could you|would you|i |i'd |let me|what |what's |get |bring |put |give |show |pop |pull |take |make |switch |have |check |tell |read |focus |start |open |launch )/.test(
      request,
    )
  )
    return null;
  const intent =
    /\b(?:what|read|tell|visible|result|value|displayed|showing|title|selected)\b/.test(request)
      ? ('read_app' as const)
      : undefined;
  return { app, request, intent };
}

export function refersToFirstApp(content: string) {
  return /^(?:pilot mode,? )?(?:please )?open the first app I asked you to open in this conversation[.?!]?$/i.test(
    content.trim(),
  );
}

export function refersToApp(content: string) {
  if (refersToFirstApp(content)) return true;
  return /^(?:(?:could|can|would) you )?(?:please )?(?:bring|show|open|switch to|activate) (?:me )?(?:it|that app|that same app|the same app)(?: back)?(?: to the front)?(?: again)?(?: for me)?[.?!]?$/i.test(
    content.trim(),
  );
}

export function pilotAppForBundle(bundleId: string) {
  for (const [app, id] of bundles) {
    if (id.toLowerCase() === bundleId.toLowerCase() && pilotBundleId(app)) return app;
  }
}
