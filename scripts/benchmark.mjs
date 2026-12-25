#!/usr/bin/env node
// Benchmark realistic gesture recognition, including classification,
// threshold crossing, callback dispatch, and terminal event handling.
// This is a Node.js micro-benchmark, not a GJS-in-Shell measurement.

import {performance} from 'node:perf_hooks';

import {GestureRecognizer, GesturePhase} from '../gestureRecognizer.js';

const WARMUP_GESTURES = 20_000;
const GESTURES_PER_RUN = 200_000;
const EVENTS_PER_GESTURE = 5;
const EVENTS = GESTURES_PER_RUN * EVENTS_PER_GESTURE;
const RUNS = 3;
const LIMIT_US = 2.0;

const begin = {phase: GesturePhase.BEGIN, fingerCount: 4};
const classify = {phase: GesturePhase.UPDATE, fingerCount: 4, dy: -15};
const update = {phase: GesturePhase.UPDATE, fingerCount: 4, dy: -45};
const end = {phase: GesturePhase.END, fingerCount: 4};

let fired = 0;
const recognizer = new GestureRecognizer({
    onGesture: () => fired++,
});

function runGestures(count) {
    for (let i = 0; i < count; i++) {
        recognizer.handleEvent(begin);
        recognizer.handleEvent(classify);
        recognizer.handleEvent(update);
        recognizer.handleEvent(update);
        recognizer.handleEvent(end);
    }
}

runGestures(WARMUP_GESTURES);
const expectedPerRun = WARMUP_GESTURES;
if (fired !== expectedPerRun) {
    console.error(`benchmark setup error: expected ${expectedPerRun} callbacks, got ${fired}`);
    process.exit(1);
}

const samples = [];
for (let i = 0; i < RUNS; i++) {
    const before = fired;
    const start = performance.now();
    runGestures(GESTURES_PER_RUN);
    const elapsed = performance.now() - start;
    const callbacks = fired - before;
    if (callbacks !== GESTURES_PER_RUN) {
        console.error(`benchmark workload error: expected ${GESTURES_PER_RUN} callbacks, got ${callbacks}`);
        process.exit(1);
    }
    samples.push(elapsed * 1000 / EVENTS);
}

samples.sort((a, b) => a - b);
const median = samples[Math.floor(RUNS / 2)];

console.log(`gestureRecognizer (full gesture stream): ${median.toFixed(4)} µs/event ` +
    `(${(1 / median).toFixed(1)}M events/s) ` +
    `[${EVENTS.toLocaleString()} events/run, min ${samples[0].toFixed(4)}, ` +
    `max ${samples.at(-1).toFixed(4)}]`);

if (!Number.isFinite(median) || median > LIMIT_US) {
    console.error(`performance regression: ${median.toFixed(4)} µs/event > ${LIMIT_US} µs/event`);
    process.exit(1);
}
