import assert from 'node:assert/strict';
import test from 'node:test';

import {runSafely} from '../cleanup.js';
import {
    Direction,
    GesturePhase,
    GestureRecognizer,
    STRICTNESS_PRESETS,
    ratioForStrictness,
} from '../gestureRecognizer.js';

function makeRecognizer(options = {}) {
    const gestures = [];
    const recognizer = new GestureRecognizer({
        onGesture: gesture => gestures.push(gesture),
        ...options,
    });
    return {recognizer, gestures};
}

function send(recognizer, phase, fingerCount = 4, dx = 0, dy = 0) {
    return recognizer.handleEvent({phase, fingerCount, dx, dy, time: 123});
}

function swipe(recognizer, {fingers = 4, dy = -10, steps = 20} = {}) {
    const claimed = [send(recognizer, GesturePhase.BEGIN, fingers)];
    for (let i = 0; i < steps; i++)
        claimed.push(send(recognizer, GesturePhase.UPDATE, fingers, 0, dy));
    claimed.push(send(recognizer, GesturePhase.END, fingers));
    return claimed;
}

test('recognizes an upward four-finger swipe exactly once', () => {
    const {recognizer, gestures} = makeRecognizer();
    const claimed = swipe(recognizer, {dy: -10});

    assert.equal(gestures.length, 1);
    assert.equal(gestures[0].direction, Direction.UP);
    assert.equal(claimed[0], false, 'BEGIN is not claimed');
    assert.equal(claimed[1], false, 'movement below threshold is not claimed');
    assert.equal(claimed.at(-1), true, 'END of a claimed gesture is consumed');
    assert.ok(claimed.slice(2).every(Boolean), 'all events after classification are claimed');
});

test('recognizes downward swipes independently of upward ones', () => {
    const {recognizer, gestures} = makeRecognizer();
    swipe(recognizer, {dy: -10});
    swipe(recognizer, {dy: 10});

    assert.deepEqual(gestures.map(g => g.direction), [Direction.UP, Direction.DOWN]);
});

test('action threshold counts pre-classification travel', () => {
    const {recognizer, gestures} = makeRecognizer();
    send(recognizer, GesturePhase.BEGIN, 4);
    // 19 steps of 5 units = 95 travelled: not yet.
    for (let i = 0; i < 19; i++)
        send(recognizer, GesturePhase.UPDATE, 4, 0, -5);
    assert.equal(gestures.length, 0);
    // The 20th step reaches exactly 100 units of total travel.
    send(recognizer, GesturePhase.UPDATE, 4, 0, -5);
    assert.equal(gestures.length, 1);
    assert.equal(gestures[0].distance, 100);
});

test('one large jump and many small steps report the same distance', () => {
    const jump = makeRecognizer();
    send(jump.recognizer, GesturePhase.BEGIN, 4);
    send(jump.recognizer, GesturePhase.UPDATE, 4, 0, -100);
    assert.equal(jump.gestures.length, 1);
    assert.equal(jump.gestures[0].distance, 100);

    const short = makeRecognizer();
    send(short.recognizer, GesturePhase.BEGIN, 4);
    send(short.recognizer, GesturePhase.UPDATE, 4, 0, -99);
    assert.equal(short.gestures.length, 0);
});

test('small movements never trigger an action', () => {
    const {recognizer, gestures} = makeRecognizer();
    swipe(recognizer, {dy: -2, steps: 10});

    assert.equal(gestures.length, 0);
});

test('horizontal four-finger swipes are never claimed', () => {
    const {recognizer, gestures} = makeRecognizer();
    const claimed = [];
    claimed.push(send(recognizer, GesturePhase.BEGIN, 4));
    for (let i = 0; i < 30; i++)
        claimed.push(send(recognizer, GesturePhase.UPDATE, 4, 10, 0));
    claimed.push(send(recognizer, GesturePhase.END, 4));

    assert.equal(gestures.length, 0);
    assert.ok(claimed.every(value => value === false));
});

test('diagonal swipes are ignored and left to GNOME', () => {
    const {recognizer, gestures} = makeRecognizer();
    const claimed = [];
    claimed.push(send(recognizer, GesturePhase.BEGIN, 4));
    for (let i = 0; i < 30; i++)
        claimed.push(send(recognizer, GesturePhase.UPDATE, 4, 10, 12));
    claimed.push(send(recognizer, GesturePhase.END, 4));

    assert.equal(gestures.length, 0);
    assert.ok(claimed.every(value => value === false));
});

test('three-finger gestures are ignored entirely', () => {
    const {recognizer, gestures} = makeRecognizer();
    const claimed = swipe(recognizer, {fingers: 3, dy: -20});

    assert.equal(gestures.length, 0);
    assert.ok(claimed.every(value => value === false));
});

test('cancelled gestures are consumed but never trigger an action', () => {
    const {recognizer, gestures} = makeRecognizer();
    send(recognizer, GesturePhase.BEGIN, 4);
    for (let i = 0; i < 5; i++)
        send(recognizer, GesturePhase.UPDATE, 4, 0, -10);
    const cancelled = send(recognizer, GesturePhase.CANCEL, 4);

    assert.equal(cancelled, true);
    assert.equal(gestures.length, 0);
    // No late action may be produced after the cancellation.
    send(recognizer, GesturePhase.UPDATE, 4, 0, -10);
    send(recognizer, GesturePhase.END, 4);
    assert.equal(gestures.length, 0);
});

test('incomplete gestures do not fire and a new gesture still works', () => {
    const {recognizer, gestures} = makeRecognizer();
    send(recognizer, GesturePhase.BEGIN, 4);
    send(recognizer, GesturePhase.UPDATE, 4, 0, -10);
    send(recognizer, GesturePhase.END, 4);
    assert.equal(gestures.length, 0);

    swipe(recognizer, {dy: -10});
    assert.equal(gestures.length, 1);
});

test('direction reversal before the threshold does not fire', () => {
    const {recognizer, gestures} = makeRecognizer();
    send(recognizer, GesturePhase.BEGIN, 4);
    for (let i = 0; i < 5; i++)
        send(recognizer, GesturePhase.UPDATE, 4, 0, -10);
    for (let i = 0; i < 20; i++)
        send(recognizer, GesturePhase.UPDATE, 4, 0, 10);
    send(recognizer, GesturePhase.END, 4);

    assert.equal(gestures.length, 0);
});

test('changing finger count mid-gesture cancels recognition', () => {
    const {recognizer, gestures} = makeRecognizer();
    send(recognizer, GesturePhase.BEGIN, 4);
    for (let i = 0; i < 20; i++)
        send(recognizer, GesturePhase.UPDATE, 4, 0, -10);
    assert.equal(gestures.length, 1);

    send(recognizer, GesturePhase.BEGIN, 4);
    for (let i = 0; i < 5; i++)
        send(recognizer, GesturePhase.UPDATE, 4, 0, -10);
    send(recognizer, GesturePhase.UPDATE, 3, 0, -10);
    send(recognizer, GesturePhase.UPDATE, 4, 0, -10);
    send(recognizer, GesturePhase.END, 4);

    assert.equal(gestures.length, 1);
});

test('claimed gesture remains claimed until END after finger-count mismatch', () => {
    const {recognizer, gestures} = makeRecognizer();
    send(recognizer, GesturePhase.BEGIN, 4);
    send(recognizer, GesturePhase.UPDATE, 4, 0, -20);
    assert.equal(gestures.length, 0);

    assert.equal(send(recognizer, GesturePhase.UPDATE, 3, 0, -1), true);
    assert.equal(send(recognizer, GesturePhase.UPDATE, 3, 0, -1), true);
    assert.equal(send(recognizer, GesturePhase.UPDATE, 4, 0, -1), true);
    assert.equal(send(recognizer, GesturePhase.END, 3), true);
    assert.equal(send(recognizer, GesturePhase.UPDATE, 4, 0, -100), false);
    assert.equal(gestures.length, 0);
});

test('claimed gesture resets when the mismatched event itself is terminal', () => {
    for (const terminal of [GesturePhase.END, GesturePhase.CANCEL]) {
        const {recognizer} = makeRecognizer();
        send(recognizer, GesturePhase.BEGIN, 4);
        assert.equal(send(recognizer, GesturePhase.UPDATE, 4, 0, -20), true);
        assert.equal(send(recognizer, terminal, 3), true);
        assert.equal(send(recognizer, GesturePhase.UPDATE, 4, 0, -100), false);
    }
});

test('finger-count mismatch before classification remains unclaimed until terminal event', () => {
    const {recognizer} = makeRecognizer();
    send(recognizer, GesturePhase.BEGIN, 4);
    assert.equal(send(recognizer, GesturePhase.UPDATE, 3, 0, -5), false);
    assert.equal(send(recognizer, GesturePhase.UPDATE, 4, 0, -100), false);
    assert.equal(send(recognizer, GesturePhase.END, 4), false);

    assert.equal(send(recognizer, GesturePhase.BEGIN, 4), false);
    assert.equal(send(recognizer, GesturePhase.UPDATE, 4, 0, -20), true);
});

test('reset discards an in-progress gesture', () => {
    const {recognizer, gestures} = makeRecognizer();
    send(recognizer, GesturePhase.BEGIN, 4);
    for (let i = 0; i < 5; i++)
        send(recognizer, GesturePhase.UPDATE, 4, 0, -10);
    recognizer.reset();
    send(recognizer, GesturePhase.UPDATE, 4, 0, -10);
    send(recognizer, GesturePhase.END, 4);

    assert.equal(gestures.length, 0);
});

test('non-finite and unconvertible deltas are treated as zero', () => {
    const {recognizer, gestures} = makeRecognizer();
    send(recognizer, GesturePhase.BEGIN, 4);
    assert.doesNotThrow(() => send(
        recognizer, GesturePhase.UPDATE, 4, Number.NaN, Number.POSITIVE_INFINITY));
    assert.doesNotThrow(() => send(recognizer, GesturePhase.UPDATE, 4, Symbol('bad'), 0));
    send(recognizer, GesturePhase.END, 4);

    assert.equal(gestures.length, 0);
});

test('classification threshold is kept below GNOME Shell 51 threshold', () => {
    const {recognizer} = makeRecognizer({classifyThreshold: 100});
    assert.equal(recognizer.classifyThreshold, 15);
});

test('recognizes four-finger horizontal swipes when enabled', () => {
    const {recognizer, gestures} = makeRecognizer({
        allowedOrientations: ['vertical', 'horizontal'],
    });
    let claimed = send(recognizer, GesturePhase.BEGIN, 4);
    for (let i = 0; i < 20; i++)
        claimed = send(recognizer, GesturePhase.UPDATE, 4, 10, 0) || claimed;
    send(recognizer, GesturePhase.END, 4);

    assert.equal(claimed, true);
    assert.equal(gestures.length, 1);
    assert.equal(gestures[0].direction, Direction.RIGHT);
    assert.equal(gestures[0].orientation, 'horizontal');
});

test('recognizes leftward horizontal swipes', () => {
    const {recognizer, gestures} = makeRecognizer({
        allowedOrientations: ['vertical', 'horizontal'],
    });
    send(recognizer, GesturePhase.BEGIN, 4);
    for (let i = 0; i < 20; i++)
        send(recognizer, GesturePhase.UPDATE, 4, -10, 0);
    send(recognizer, GesturePhase.END, 4);

    assert.equal(gestures[0].direction, Direction.LEFT);
});

test('diagonal swipes stay ignored when both orientations are enabled', () => {
    const {recognizer, gestures} = makeRecognizer({
        allowedOrientations: ['vertical', 'horizontal'],
    });
    send(recognizer, GesturePhase.BEGIN, 4);
    const result = send(recognizer, GesturePhase.UPDATE, 4, 10, 12);
    send(recognizer, GesturePhase.END, 4);

    assert.equal(result, false);
    assert.equal(gestures.length, 0);
});

test('strictness presets map to documented ratios', () => {
    assert.deepEqual(STRICTNESS_PRESETS.map(p => p.ratio), [1, 2, 3]);
    assert.deepEqual([0, 1, 2].map(ratioForStrictness), [1, 2, 3]);
});

test('invalid strictness falls back to balanced', () => {
    assert.equal(ratioForStrictness(-1), 2);
    assert.equal(ratioForStrictness(9), 2);
    assert.equal(ratioForStrictness('nope'), 2);
});

test('strictness changes whether a diagonal swipe is claimed', () => {
    const relaxed = makeRecognizer({diagonalRatio: ratioForStrictness(0)});
    send(relaxed.recognizer, GesturePhase.BEGIN, 4);
    assert.equal(send(relaxed.recognizer, GesturePhase.UPDATE, 4, 10, 15), true);
    send(relaxed.recognizer, GesturePhase.END, 4);

    const balanced = makeRecognizer({diagonalRatio: ratioForStrictness(1)});
    send(balanced.recognizer, GesturePhase.BEGIN, 4);
    assert.equal(send(balanced.recognizer, GesturePhase.UPDATE, 4, 10, 15), false);
    send(balanced.recognizer, GesturePhase.END, 4);
});

test('strictness also gates horizontal swipes, as documented', () => {
    const horizontal = {allowedOrientations: ['vertical', 'horizontal']};

    // dx:dy = 2.5:1 passes Balanced (ratio 2) but not Strict (ratio 3).
    const balanced = makeRecognizer({...horizontal, diagonalRatio: ratioForStrictness(1)});
    send(balanced.recognizer, GesturePhase.BEGIN, 4);
    for (let i = 0; i < 20; i++)
        send(balanced.recognizer, GesturePhase.UPDATE, 4, 10, 4);
    send(balanced.recognizer, GesturePhase.END, 4);
    assert.equal(balanced.gestures.length, 1);
    assert.equal(balanced.gestures[0].direction, Direction.RIGHT);

    const strict = makeRecognizer({...horizontal, diagonalRatio: ratioForStrictness(2)});
    const claimed = [send(strict.recognizer, GesturePhase.BEGIN, 4)];
    for (let i = 0; i < 20; i++)
        claimed.push(send(strict.recognizer, GesturePhase.UPDATE, 4, 10, 4));
    claimed.push(send(strict.recognizer, GesturePhase.END, 4));
    assert.equal(strict.gestures.length, 0);
    assert.ok(claimed.every(value => value === false));
});

test('a direction whose action is disabled is never claimed', () => {
    // Only minimize (down) enabled: swipe up must be left to GNOME so the
    // overview can open, while swipe down still works.
    const {recognizer, gestures} = makeRecognizer({
        allowedDirections: [Direction.DOWN],
    });

    const claimedUp = swipe(recognizer, {dy: -10});
    assert.equal(gestures.length, 0);
    assert.ok(claimedUp.every(value => value === false));

    const claimedDown = swipe(recognizer, {dy: 10});
    assert.equal(gestures.length, 1);
    assert.equal(gestures[0].direction, Direction.DOWN);
    assert.ok(claimedDown.slice(2).every(Boolean));
});

test('no allowed directions claims nothing', () => {
    const {recognizer, gestures} = makeRecognizer({allowedDirections: []});
    const claimed = swipe(recognizer, {dy: -10});
    assert.equal(gestures.length, 0);
    assert.ok(claimed.every(value => value === false));
});

test('allowedDirections can be updated live between gestures', () => {
    const {recognizer, gestures} = makeRecognizer({
        allowedDirections: [Direction.DOWN],
    });
    swipe(recognizer, {dy: -10});
    assert.equal(gestures.length, 0);

    recognizer.allowedDirections = [Direction.UP, Direction.DOWN];
    swipe(recognizer, {dy: -10});
    assert.equal(gestures.length, 1);
    assert.equal(gestures[0].direction, Direction.UP);
});

test('preference changes during a gesture apply only to the next gesture', () => {
    const {recognizer, gestures} = makeRecognizer({
        actionThreshold: 100,
        allowedDirections: [Direction.UP],
    });

    send(recognizer, GesturePhase.BEGIN, 4);
    send(recognizer, GesturePhase.UPDATE, 4, 0, -60);

    // Simulate live GSettings notifications while this gesture is pending.
    recognizer.actionThreshold = 50;
    recognizer.allowedDirections = [Direction.DOWN];
    send(recognizer, GesturePhase.UPDATE, 4, 0, -40);

    assert.equal(gestures.length, 1);
    assert.equal(gestures[0].direction, Direction.UP);
    assert.equal(gestures[0].distance, 100);
    assert.equal(gestures[0].configuration.actionThreshold, 100);
    assert.deepEqual(gestures[0].configuration.allowedDirections, [Direction.UP]);

    // The new settings are active from the next BEGIN.
    swipe(recognizer, {dy: 10, steps: 5});
    assert.equal(gestures.length, 2);
    assert.equal(gestures[1].direction, Direction.DOWN);
    assert.equal(gestures[1].configuration.actionThreshold, 50);
    assert.deepEqual(gestures[1].configuration.allowedDirections, [Direction.DOWN]);
});

test('strictness and orientations are snapshotted at gesture begin', () => {
    const {recognizer, gestures} = makeRecognizer({
        diagonalRatio: 2,
        allowedOrientations: ['vertical', 'horizontal'],
        actionThreshold: 100,
    });

    send(recognizer, GesturePhase.BEGIN, 4);
    send(recognizer, GesturePhase.UPDATE, 4, 5, 5); // Below classify threshold.
    recognizer.diagonalRatio = 3;
    recognizer.allowedOrientations = ['horizontal'];
    send(recognizer, GesturePhase.UPDATE, 4, 5, 15);
    send(recognizer, GesturePhase.UPDATE, 4, 0, 80);

    assert.equal(gestures.length, 1);
    assert.equal(gestures[0].direction, Direction.DOWN);
    assert.equal(gestures[0].configuration.diagonalRatio, 2);
    assert.deepEqual(
        gestures[0].configuration.allowedOrientations,
        ['vertical', 'horizontal']);
});

test('gesture context is snapshotted at BEGIN', () => {
    let context = {focusRestoredWindow: false, showOsd: true};
    const {recognizer, gestures} = makeRecognizer({
        getGestureContext: () => ({...context}),
    });

    send(recognizer, GesturePhase.BEGIN, 4);
    context = {focusRestoredWindow: true, showOsd: false};
    send(recognizer, GesturePhase.UPDATE, 4, 0, -100);

    assert.equal(gestures.length, 1);
    assert.deepEqual(gestures[0].configuration.context, {
        focusRestoredWindow: false,
        showOsd: true,
    });

    send(recognizer, GesturePhase.BEGIN, 4);
    send(recognizer, GesturePhase.UPDATE, 4, 0, -100);
    assert.deepEqual(gestures[1].configuration.context, {
        focusRestoredWindow: true,
        showOsd: false,
    });
});

test('configuration is validated', () => {
    assert.throws(() => new GestureRecognizer({actionThreshold: 0}), TypeError);
    assert.throws(() => new GestureRecognizer({classifyThreshold: 0}), TypeError);
    assert.throws(() => new GestureRecognizer({classifyThreshold: -1}), TypeError);
    assert.throws(() => new GestureRecognizer({classifyThreshold: Number.NaN}), TypeError);
    assert.throws(() => new GestureRecognizer({fingerCount: 0}), TypeError);
    assert.throws(() => new GestureRecognizer({diagonalRatio: 0}), TypeError);
    assert.throws(() => new GestureRecognizer({onGesture: null}), TypeError);
    assert.throws(() => new GestureRecognizer({allowedOrientations: []}), TypeError);
    assert.throws(() => new GestureRecognizer({allowedOrientations: ['diagonal']}), TypeError);
    assert.throws(() => new GestureRecognizer({allowedDirections: ['sideways']}), TypeError);
    assert.throws(() => new GestureRecognizer({allowedDirections: 'up'}), TypeError);
});


test('throwing action callback cannot leak a claimed gesture to GNOME', () => {
    const errors = [];
    const gestures = [];
    const recognizer = new GestureRecognizer({
        onGesture: gesture => runSafely(
            () => { throw new Error('window action failed'); },
            error => errors.push(error.message),
        ),
    });

    const claimed = swipe(recognizer, {dy: -10});
    assert.equal(errors.length, 1);
    assert.deepEqual(errors, ['window action failed']);
    assert.ok(claimed.slice(2).every(Boolean),
        'events from classification through END remain claimed');

    // The failed callback must not poison the recognizer's next stream.
    recognizer.onGesture = gesture => gestures.push(gesture);
    const next = swipe(recognizer, {dy: 10});
    assert.ok(next.slice(2).every(Boolean));
    assert.equal(gestures.length, 1);
    assert.equal(gestures[0].direction, Direction.DOWN);
});

test('diagnostic failure cannot escape a throwing action callback', () => {
    const recognizer = new GestureRecognizer({
        onGesture: () => runSafely(
            () => { throw new Error('action failed'); },
            () => { throw new Error('logger failed'); },
        ),
    });

    const claimed = swipe(recognizer, {dy: -10});
    assert.ok(claimed.slice(2).every(Boolean));
});

test('non-update phases ignore malformed motion deltas', () => {
    const {recognizer} = makeRecognizer();
    const malformed = Symbol('unused');

    assert.doesNotThrow(() => send(recognizer, GesturePhase.BEGIN, 4, malformed, malformed));
    assert.doesNotThrow(() => send(recognizer, GesturePhase.END, 4, malformed, malformed));
    assert.doesNotThrow(() => send(recognizer, GesturePhase.CANCEL, 4, malformed, malformed));
});
