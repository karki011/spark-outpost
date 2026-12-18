import { expect, it, vi } from 'vitest';
import { onProjectMenuRequest, requestProjectMenu } from './project-menu-request.ts';

it('delivers a shortcut to the requested chat after the composer mounts, only once', () => {
  const open = vi.fn();
  requestProjectMenu('new');
  const other = onProjectMenuRequest('other', open);
  expect(open).not.toHaveBeenCalled();
  const stop = onProjectMenuRequest('new', open);
  expect(open).toHaveBeenCalledOnce();
  stop();
  const again = onProjectMenuRequest('new', open);
  expect(open).toHaveBeenCalledOnce();
  requestProjectMenu('new');
  expect(open).toHaveBeenCalledTimes(2);
  again();
  other();
});
