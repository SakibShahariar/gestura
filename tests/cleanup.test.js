import assert from 'node:assert/strict';
import test from 'node:test';

import {runCleanupSteps, runSetupTransaction} from '../cleanup.js';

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

test('setup failure triggers rollback and preserves the original error', () => {
    const original = new Error('signal connection failed');
    let rolledBack = false;

    assert.throws(() => runSetupTransaction(
        () => { throw original; },
        () => { rolledBack = true; },
    ), error => error === original);
    assert.equal(rolledBack, true);
});

test('rollback failure does not mask the setup failure', () => {
    const original = new Error('setup failed');
    assert.throws(() => runSetupTransaction(
        () => { throw original; },
        () => { throw new Error('rollback failed'); },
    ), error => error === original);
});
