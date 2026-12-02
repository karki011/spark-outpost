export interface RoutePattern {
  method: string;
  segments: string[];
}

export function routeSegments(path: string): string[] {
  return path
    .replace(/\/+$/, '')
    .split('/')
    .slice(1)
    .map((segment) => segment.toLowerCase());
}

export function routePattern(route: string): RoutePattern {
  const [method, path] = route.split(' ') as [string, string];
  return { method, segments: routeSegments(path) };
}

function isParam(segment: string): boolean {
  return segment.startsWith(':');
}

export function matchesRoute(pattern: RoutePattern, method: string, segments: string[]): boolean {
  if (pattern.method !== method || pattern.segments.length !== segments.length) return false;
  return pattern.segments.every(
    (expected, index) =>
      (isParam(expected) && segments[index]!.length > 0) || expected === segments[index],
  );
}
