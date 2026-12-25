import assert from 'node:assert/strict';
import test from 'node:test';

import {runCleanupSteps} from '../cleanup.js';

test('cleanup continues after a step throws', () => {
    const completed = [];
    const errors = [];
    runCleanupSteps([
        ['first', () => completed.push('first')],
        ['broken', () => { throw new Error('disconnect failed'); }],
        ['last', () => completed.push('last')],
    ], (label, error) => errors.push([label, error.message]));

    assert.deepEqual(completed, ['first', 'last']);
    assert.deepEqual(errors, [['broken', 'disconnect failed']]);
});

test('diagnostic callback failures do not interrupt cleanup', () => {
    const completed = [];
    runCleanupSteps([
        ['broken', () => { throw new Error('cleanup failed'); }],
        ['last', () => completed.push('last')],
    ], () => { throw new Error('logger failed'); });

    assert.deepEqual(completed, ['last']);
});
