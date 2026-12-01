export type SparkRunView = 'runs' | 'board';

const VIEW_KEY = 'spark.sparkRun.view';

export function readSavedView(): SparkRunView {
  try {
    return localStorage.getItem(VIEW_KEY) === 'board' ? 'board' : 'runs';
  } catch {
    return 'runs';
  }
}

export function saveView(view: SparkRunView): void {
  try {
    localStorage.setItem(VIEW_KEY, view);
  } catch {
    return;
  }
}
