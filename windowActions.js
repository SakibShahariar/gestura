// Action dispatch, deliberately separate from gesture recognition and from
// the history container. All Shell/GJS specifics are passed in by the caller.

import {Direction} from './gestureRecognizer.js';

export class WindowActions {
    constructor({history, isEligible, isWorkspaceMoveEligible = isEligible}) {
        if (!history || typeof history.push !== 'function' ||
            typeof history.peek !== 'function' || typeof history.remove !== 'function')
            throw new TypeError('history must be a WindowHistory');
        if (typeof isEligible !== 'function')
            throw new TypeError('isEligible must be a function');
        if (typeof isWorkspaceMoveEligible !== 'function')
            throw new TypeError('isWorkspaceMoveEligible must be a function');

        this._history = history;
        this._isEligible = isEligible;
        this._isWorkspaceMoveEligible = isWorkspaceMoveEligible;
    }

    minimizeFocused(display) {
        const window = display?.get_focus_window?.();
        if (!window || !this._isEligible(window))
            return false;

        try {
            if (window.can_minimize?.() === false)
                return false;
            window.minimize();
            return true;
        } catch {
            return false;
        }
    }

    moveFocusedToWorkspace(direction, display, workspaceManager) {
        if (direction !== Direction.LEFT && direction !== Direction.RIGHT)
            return false;

        const window = display?.get_focus_window?.();
        if (!window || !this._isWorkspaceMoveEligible(window))
            return false;

        try {
            // Sticky windows are present on every workspace; moving them to
            // one adjacent workspace would be ineffective or misleading.
            if (window.is_on_all_workspaces?.() === true)
                return false;

            const count = workspaceManager?.get_n_workspaces?.() ?? 0;
            const current = workspaceManager?.get_active_workspace_index?.() ?? -1;
            if (!Number.isInteger(count) || count < 1 ||
                !Number.isInteger(current) || current < 0 || current >= count)
                return false;

            const target = current + (direction === Direction.LEFT ? -1 : 1);
            if (target < 0 || target >= count)
                return false;

            const workspace = workspaceManager.get_workspace_by_index(target);
            if (!workspace)
                return false;

            window.change_workspace(workspace);
            return true;
        } catch {
            return false;
        }
    }

    /** Restore the newest window; failed unminimize attempts remain retryable. */
    restoreLast({focusWindow = null} = {}) {
        const window = this._history.peek();
        if (!window)
            return false;

        try {
            window.unminimize();
        } catch {
            return false;
        }

        // The tracker may already have removed it synchronously on the
        // notify::minimized signal. remove() is intentionally idempotent.
        this._history.remove(window);

        if (focusWindow) {
            try {
                focusWindow(window);
            } catch {
                // Focusing is optional; the restore already succeeded.
            }
        }
        return true;
    }
}
