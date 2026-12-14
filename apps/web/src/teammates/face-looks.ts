import {
  happy,
  idle,
  mad,
  surprised,
  thinking,
  unsure,
  type Expression,
} from 'blobatar/expression';
import type { SparkLook } from './face-style.ts';

const listening: Expression = {
  p: { ...idle.p, esx: 1.2, esy: 1.14, edy: -0.6, lock: 1, bdy: -0.8 },
  vars: idle.vars,
  bake: idle.bake,
};

const failed: Expression = {
  p: { ...mad.p, heat: 0, shake: 0 },
  vars: mad.vars,
  bake: mad.bake,
};

export const LOOK_EXPRESSIONS: Record<SparkLook, Expression> = {
  idle,
  listening,
  working: thinking,
  found: surprised,
  needs_you: unsure,
  done: happy,
  failed,
};
