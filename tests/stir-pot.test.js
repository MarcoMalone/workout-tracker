import { describe, it, expect } from 'vitest';
import { addStirPotRotation } from '../migrate-data.js';
import { resolveVariant } from '../rotation.js';

describe('Stir the Pot ab rotation', () => {
  it('turns plain crunch and dead bug slots into auto rotations', () => {
    const ex = [{ exerciseId: 'ex-cable-crunch' }, { exerciseId: 'ex-dead-bug' }, { exerciseId: 'ex-bird-dog' }];
    expect(addStirPotRotation(ex)).toBe(true);
    expect(ex[0]).toMatchObject({ variantIds: ['ex-cable-crunch', 'ex-stir-the-pot'], variantMode: 'auto' });
    expect(ex[1]).toMatchObject({ variantIds: ['ex-dead-bug', 'ex-stir-the-pot'], variantMode: 'auto' });
    expect(ex[2].variantIds).toBeUndefined();
    expect(ex[0].variantIds).not.toBe(ex[1].variantIds);
  });
  it('leaves a slot that already rotates alone and is idempotent', () => {
    const ex = [{ exerciseId: 'ex-cable-crunch', variantIds: ['ex-cable-crunch', 'ex-x-man-crunch'], variantMode: 'choice' }];
    expect(addStirPotRotation(ex)).toBe(false);
    expect(ex[0].variantIds).toEqual(['ex-cable-crunch', 'ex-x-man-crunch']);
  });
  it('alternates session to session', () => {
    const slot = { exerciseId: 'ex-dead-bug', variantIds: ['ex-dead-bug', 'ex-stir-the-pot'], variantMode: 'auto' };
    const s = (date, id) => ({ date, exercises: [{ exerciseId: id }] });
    expect(resolveVariant(slot, [s('2026-12-08', 'ex-dead-bug')])).toBe('ex-stir-the-pot');
    expect(resolveVariant(slot, [s('2026-12-08', 'ex-dead-bug'), s('2026-12-11', 'ex-stir-the-pot')])).toBe('ex-dead-bug');
  });
});
