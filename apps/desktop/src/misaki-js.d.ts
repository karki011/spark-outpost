declare module 'misaki-js' {
  export function fromDir(dir?: string): (accent: 'us' | 'gb') => Promise<(text: string) => string>;
}
