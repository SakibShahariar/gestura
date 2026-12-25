import assert from 'node:assert/strict';
import test from 'node:test';

import {WindowHistory} from '../windowHistory.js';
import {WindowTracker} from '../windowTracker.js';

class MockWindow {
    constructor({minimized = false} = {}) {
        this.minimized = minimized;
        this._nextId = 0;
        this._handlers = new Map();
    }

    connect(signal, handler) {
        const id = ++this._nextId;
        this._handlers.set(id, {signal, handler});
        return id;
    }

    disconnect(id) {
        this._handlers.delete(id);
    }

    emit(signal, ...args) {
        for (const entry of [...this._handlers.values()]) {
            if (entry.signal === signal)
                entry.handler(this, ...args);
        }
    }

    minimize() {
        this.minimized = true;
        this.emit('notify::minimized');
    }

    unminimize() {
        this.minimized = false;
        this.emit('notify::minimized');
    }

    unmanage() {
        this.emit('unmanaged');
    }
}

class MockDisplay {
    constructor(windows = []) {
        this.windows = [...windows];
        this._nextId = 0;
        this._handlers = new Map();
    }

    connect(signal, handler) {
        const id = ++this._nextId;
        this._handlers.set(id, {signal, handler});
        return id;
    }

    disconnect(id) {
        this._handlers.delete(id);
    }

    list_all_windows() {
        return [...this.windows];
    }

    emit(signal, ...args) {
        for (const entry of [...this._handlers.values()]) {
            if (entry.signal === signal)
                entry.handler(this, ...args);
        }
    }

    create(window) {
        this.windows.push(window);
        this.emit('window-created', window);
    }
}

function makeTracker({windows = [], isEligible = () => true} = {}) {
    const display = new MockDisplay(windows);
    const history = new WindowHistory();
    const tracker = new WindowTracker({display, history, isEligible});
    return {display, history, tracker};
}

test('seeds windows that were already minimized at startup', () => {
    const first = new MockWindow({minimized: true});
    const open = new MockWindow();
    const second = new MockWindow({minimized: true});
    const {history, tracker} = makeTracker({windows: [first, open, second]});

    tracker.start();
    assert.equal(history.size, 2);
    assert.equal(history.pop(), second);
    assert.equal(history.pop(), first);
});

test('reuses signal callbacks across all tracked windows', () => {
    const first = new MockWindow();
    const second = new MockWindow();
    const {tracker} = makeTracker({windows: [first, second]});

    tracker.start();

    const handlerFor = (window, signal) =>
        [...window._handlers.values()].find(entry => entry.signal === signal).handler;

    assert.equal(
        handlerFor(first, 'notify::minimized'),
        handlerFor(second, 'notify::minimized'));
    assert.equal(
        handlerFor(first, 'unmanaged'),
        handlerFor(second, 'unmanaged'));
});

test('tracks new windows and pushes when they are minimized', () => {
    const {display, history, tracker} = makeTracker();
    tracker.start();

    const window = new MockWindow();
    display.create(window);
    assert.equal(history.size, 0);

    window.minimize();
    assert.equal(history.size, 1);
    assert.equal(history.pop(), window);
});

test('removes a window when it is unminimized', () => {
    const {display, history, tracker} = makeTracker();
    tracker.start();

    const window = new MockWindow();
    display.create(window);
    window.minimize();
    window.unminimize();

    assert.equal(history.size, 0);
});

test('re-minimizing moves a window to the top without duplicating it', () => {
    const {display, history, tracker} = makeTracker();
    tracker.start();

    const first = new MockWindow();
    const second = new MockWindow();
    display.create(first);
    display.create(second);
    first.minimize();
    second.minimize();
    first.unminimize();
    first.minimize();

    assert.equal(history.size, 2);
    assert.equal(history.pop(), first);
    assert.equal(history.pop(), second);
});

test('unmanaged windows are removed and their handlers disconnected', () => {
    const {display, history, tracker} = makeTracker();
    tracker.start();

    const window = new MockWindow();
    display.create(window);
    window.minimize();
    window.unmanage();

    assert.equal(history.size, 0);
    window.minimize(); // handler is gone: no effect
    assert.equal(history.size, 0);
});

test('ineligible windows are not tracked', () => {
    const {display, history, tracker} = makeTracker({
        isEligible: () => false,
    });
    tracker.start();

    const window = new MockWindow();
    display.create(window);
    window.minimize();

    assert.equal(history.size, 0);
});

test('stop disconnects all handlers', () => {
    const {display, history, tracker} = makeTracker();
    tracker.start();

    const window = new MockWindow();
    display.create(window);
    tracker.stop();

    display.create(new MockWindow());
    window.minimize();
    assert.equal(history.size, 0);
});

test('startup rolls back display and window handlers when enumeration fails', () => {
    const first = new MockWindow();
    const {display, tracker, history} = makeTracker({windows: [first]});
    const originalList = display.list_all_windows.bind(display);
    display.list_all_windows = () => { throw new Error('enumeration failed'); };

    assert.throws(() => tracker.start(), /enumeration failed/);
    assert.equal(display._handlers.size, 0);
    assert.equal(first._handlers.size, 0);
    assert.equal(history.size, 0);

    display.list_all_windows = originalList;
    tracker.start();
    assert.equal(display._handlers.size, 1);
    assert.equal(first._handlers.size, 2);
    tracker.stop();
});

test('partial window signal connection is rolled back and startup can retry', () => {
    const window = new MockWindow();
    const originalConnect = window.connect.bind(window);
    let fail = true;
    window.connect = (signal, handler) => {
        if (signal === 'unmanaged' && fail)
            throw new Error('connect failed');
        return originalConnect(signal, handler);
    };
    const {tracker, display} = makeTracker({windows: [window]});

    assert.throws(() => tracker.start(), /connect failed/);
    assert.equal(window._handlers.size, 0);
    assert.equal(display._handlers.size, 0);

    fail = false;
    tracker.start();
    assert.equal(window._handlers.size, 2);
    tracker.stop();
});

test('stop continues cleanup when one disconnect throws', () => {
    const first = new MockWindow();
    const second = new MockWindow();
    const {tracker, display, history} = makeTracker({windows: [first, second]});
    tracker.start();
    first.minimize();
    second.minimize();

    const originalDisconnect = first.disconnect.bind(first);
    first.disconnect = id => {
        originalDisconnect(id);
        throw new Error('disconnect failed');
    };
    const originalDisplayDisconnect = display.disconnect.bind(display);
    display.disconnect = id => {
        originalDisplayDisconnect(id);
        throw new Error('display disconnect failed');
    };

    assert.doesNotThrow(() => tracker.stop());
    assert.equal(display._handlers.size, 0);
    assert.equal(first._handlers.size, 0);
    assert.equal(second._handlers.size, 0);
    assert.equal(history.size, 0);
});

test('inputs are validated', () => {
    const history = new WindowHistory();
    const display = new MockDisplay();
    assert.throws(() => new WindowTracker({display: null, history}), TypeError);
    assert.throws(() => new WindowTracker({display, history: null}), TypeError);
    assert.throws(() => new WindowTracker({display, history, isEligible: null}), TypeError);
});
