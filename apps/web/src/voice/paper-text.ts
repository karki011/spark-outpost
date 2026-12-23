export function cleanPaperText(text: string, projects: readonly string[]): string {
  if (text.includes('```') || text.includes('~~~')) return text;
  const names = new Map<string, string | null>();
  for (const name of projects) {
    if (name.length > 128 || !/^[a-z\d]+(?:[-_][a-z\d]+)+$/i.test(name)) continue;
    const spoken = name.toLowerCase().replace(/[-_]/g, ' ');
    names.set(spoken, names.has(spoken) ? null : name);
  }
  return text
    .split(/(``[\s\S]*?(?:``|$)|`[^`]*(?:`|$)|https?:\/\/\S+)/g)
    .map((part, i) => {
      if (i % 2) return part;
      let clean = part
        .replace(/^(?:um|uh|erm),?[ \t]+/gim, '')
        .replace(/\b(?:pull request|p r|pr) (?:number )?#?(\d+)\b/gi, 'PR #$1')
        .replace(/\b(?:git hub|github)\b/gi, 'GitHub')
        .replace(/\bgrey tile\b/gi, 'Greptile')
        .replace(/\bc i\b/gi, 'CI');
      for (const [phrase, name] of names) {
        if (name) clean = clean.replace(new RegExp('\\b' + phrase + '\\b', 'gi'), name);
      }
      return clean;
    })
    .join('');
}
