// LIFO history of windows minimized by Gestura. Pure logic with injectable
// validators so it can be tested without GNOME Shell.

export class WindowHistory {
    constructor({isStale = () => false, limit = 32} = {}) {
        if (!Number.isInteger(limit) || limit < 1)
            throw new TypeError('limit must be a positive integer');
        if (typeof isStale !== 'function')
            throw new TypeError('isStale must be a function');

        this.isStale = isStale;
        this.limit = limit;
        this.reset();
    }

    reset() {
        this._windows = [];
    }

    get size() {
        return this._windows.length;
    }

    push(window) {
        if (!window || this.isStale(window))
            return false;

        this._windows = this._windows.filter(entry => entry !== window);
        this._windows.unshift(window);
        if (this._windows.length > this.limit)
            this._windows.length = this.limit;
        return true;
    }

    remove(window) {
        const before = this._windows.length;
        this._windows = this._windows.filter(entry => entry !== window);
        return this._windows.length !== before;
    }

    /** Return the newest valid entry without consuming it. */
    peek() {
        while (this._windows.length > 0) {
            const window = this._windows[0];
            if (!this.isStale(window))
                return window;
            this._windows.shift();
        }
        return null;
    }

    /** Consume and return the newest still-eligible window. */
    pop() {
        const window = this.peek();
        if (!window)
            return null;
        this._windows.shift();
        return window;
    }
}
