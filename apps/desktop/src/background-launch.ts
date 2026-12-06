export const BACKGROUND_LAUNCH_ENV = 'SPARK_BACKGROUND_LAUNCH';

export function isBackgroundLaunch(env: Record<string, string | undefined>): boolean {
  return env[BACKGROUND_LAUNCH_ENV] === '1';
}

export interface PresentableWindow {
  show(): void;
  showInactive(): void;
  focus(): void;
  moveTop(): void;
}

export function keepHidden(window: PresentableWindow): void {
  const stay = () => undefined;
  window.show = stay;
  window.showInactive = stay;
  window.focus = stay;
  window.moveTop = stay;
}

export interface BackgroundApp {
  dock?: { hide(): void } | undefined;
  setActivationPolicy?(policy: 'accessory'): void;
  on(
    event: 'browser-window-created',
    listener: (event: unknown, window: PresentableWindow) => void,
  ): unknown;
}

export function applyBackgroundLaunch(app: BackgroundApp, platform: NodeJS.Platform): void {
  if (platform === 'darwin') {
    app.dock?.hide();
    app.setActivationPolicy?.('accessory');
  }
  app.on('browser-window-created', (_event, window) => keepHidden(window));
}

export function fromBackgroundLaunch(additionalData: unknown): boolean {
  return (
    typeof additionalData === 'object' &&
    additionalData !== null &&
    (additionalData as { background?: unknown }).background === true
  );
}
