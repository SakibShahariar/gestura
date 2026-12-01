import assert from 'node:assert/strict';
import test from 'node:test';

import {actionForDirection} from '../actionDispatch.js';
import {Direction} from '../gestureRecognizer.js';

test('maps each direction to its action when enabled', () => {
    const all = {minimize: true, restore: true, workspaceMove: true};
    assert.equal(actionForDirection(Direction.DOWN, all), 'minimize');
    assert.equal(actionForDirection(Direction.UP, all), 'restore');
    assert.equal(actionForDirection(Direction.LEFT, all), 'workspace-left');
    assert.equal(actionForDirection(Direction.RIGHT, all), 'workspace-right');
});

test('a disabled action maps to null, others are unaffected', () => {
    assert.equal(actionForDirection(Direction.DOWN, {minimize: false}), null);
    assert.equal(actionForDirection(Direction.UP, {restore: false}), null);
    assert.equal(actionForDirection(Direction.LEFT, {workspaceMove: false}), null);
    assert.equal(actionForDirection(Direction.RIGHT, {workspaceMove: false}), null);

    const onlyRestoreOff = {minimize: true, restore: false, workspaceMove: true};
    assert.equal(actionForDirection(Direction.DOWN, onlyRestoreOff), 'minimize');
    assert.equal(actionForDirection(Direction.RIGHT, onlyRestoreOff), 'workspace-right');
});

test('defaults mirror the schema defaults', () => {
    // Minimize and restore on, workspace moves off.
    assert.equal(actionForDirection(Direction.DOWN), 'minimize');
    assert.equal(actionForDirection(Direction.UP), 'restore');
    assert.equal(actionForDirection(Direction.LEFT), null);
    assert.equal(actionForDirection(Direction.RIGHT), null);
});

test('unknown directions map to null', () => {
    assert.equal(actionForDirection('sideways'), null);
    assert.equal(actionForDirection(undefined), null);
    assert.equal(actionForDirection(null), null);
});
