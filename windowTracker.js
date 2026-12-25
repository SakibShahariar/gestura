// Keeps the minimized-window history in sync with Mutter.

export class WindowTracker {
    constructor({display, history, isEligible = () => true}) {
        if (!display || typeof display.connect !== 'function' ||
            typeof display.disconnect !== 'function' ||
            typeof display.list_all_windows !== 'function')
            throw new TypeError('display must support connect/disconnect/list_all_windows');
        if (!history || typeof history.push !== 'function' ||
            typeof history.remove !== 'function')
            throw new TypeError('history must support push/remove');
        if (typeof isEligible !== 'function')
            throw new TypeError('isEligible must be a function');

        this._display = display;
        this._history = history;
        this._isEligible = isEligible;
        this._windows = new Map();
        this._displayId = null;

        // GObject signal emitters pass themselves as the first callback
        // argument. Bind once per tracker instead of allocating closures for
        // every window we track.
        this._onWindowCreated = this._onWindowCreated.bind(this);
        this._onMinimizedChanged = this._onMinimizedChanged.bind(this);
        this._onUnmanaged = this._onUnmanaged.bind(this);
    }

    start() {
        if (this._displayId !== null)
            return;

        const displayId = this._display.connect(
            'window-created', this._onWindowCreated);
        try {
            const windows = this._display.list_all_windows();
            for (const window of windows)
                this._track(window, true);
            this._displayId = displayId;
        } catch (error) {
            // Roll back every connection made during this startup attempt.
            this._cleanupTrackedWindows();
            try {
                this._display.disconnect(displayId);
            } catch {
                // Preserve the original startup failure.
            }
            this._displayId = null;
            throw error;
        }
    }

    stop() {
        if (this._displayId !== null) {
            const id = this._displayId;
            this._displayId = null;
            try {
                this._display.disconnect(id);
            } catch {
                // Continue cleaning up window handlers and history.
            }
        }
        this._cleanupTrackedWindows();
    }

    _cleanupTrackedWindows() {
        for (const [window, ids] of this._windows) {
            this._disconnectWindow(window, ids);
            try {
                this._history.remove(window);
            } catch {
                // One bad history entry must not block other cleanup.
            }
        }
        this._windows.clear();
    }

    _onWindowCreated(display, window) {
        try {
            this._track(window, false);
        } catch (error) {
            // A window-created callback must not break tracking of later
            // windows. The failed window remains untracked.
            console.error(`Gestura: could not track new window: ${error}`);
        }
    }

    _track(window, seed) {
        if (!window || this._windows.has(window) || !this._isEligible(window))
            return;

        let minimizedId = null;
        let unmanagedId = null;
        let tracked = false;
        try {
            minimizedId = window.connect(
                'notify::minimized', this._onMinimizedChanged);
            unmanagedId = window.connect(
                'unmanaged', this._onUnmanaged);
            const ids = {minimizedId, unmanagedId};
            this._windows.set(window, ids);
            tracked = true;

            if (seed && this._isMinimized(window))
                this._history.push(window);
        } catch (error) {
            if (tracked)
                this._windows.delete(window);
            for (const id of [minimizedId, unmanagedId]) {
                if (id === null)
                    continue;
                try {
                    window.disconnect(id);
                } catch {
                    // Preserve the original connection/seed failure.
                }
            }
            throw error;
        }
    }

    _disconnectWindow(window, ids) {
        for (const id of [ids.minimizedId, ids.unmanagedId]) {
            try {
                window.disconnect(id);
            } catch {
                // Attempt the remaining disconnect even if one fails.
            }
        }
    }

    _onMinimizedChanged(window) {
        if (this._isMinimized(window))
            this._history.push(window);
        else
            this._history.remove(window);
    }

    _onUnmanaged(window) {
        const ids = this._windows.get(window);
        if (!ids)
            return;
        this._windows.delete(window);
        this._disconnectWindow(window, ids);
        try {
            this._history.remove(window);
        } catch {
            // The window is already detached from the tracker.
        }
    }

    _isMinimized(window) {
        try {
            return window.minimized === true;
        } catch {
            return false;
        }
    }
}
