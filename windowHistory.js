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

        const index = this._windows.indexOf(window);
        if (index !== -1)
            this._windows.splice(index, 1);

        this._windows.push(window);
        if (this._windows.length > this.limit)
            this._windows.shift();
        return true;
    }

    remove(window) {
        const index = this._windows.indexOf(window);
        if (index === -1)
            return false;

        this._windows.splice(index, 1);
        return true;
    }

    /** Return the newest valid entry without consuming it. */
    peek() {
        while (this._windows.length > 0) {
            const window = this._windows[this._windows.length - 1];
            if (!this.isStale(window))
                return window;
            this._windows.pop();
        }
        return null;
    }

    /** Consume and return the newest still-eligible window. */
    pop() {
        const window = this.peek();
        if (!window)
            return null;
        return this._windows.pop();
    }
}
