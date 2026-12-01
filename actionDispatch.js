// Maps a recognized gesture direction to the action it should trigger,
// given the user's enable/disable preferences. Pure logic, deliberately
// separate from the Shell-facing code in extension.js so the mapping can
// be unit-tested without GNOME Shell.

import {Direction} from './gestureRecognizer.js';

/**
 * @param {string} direction one of Direction
 * @param {object} [enabled] which actions are enabled in preferences;
 * defaults mirror the GSettings schema defaults
 * @returns {string|null} 'minimize', 'restore', 'workspace-left',
 * 'workspace-right', or null when the direction's action is disabled
 * or the direction is unknown
 */
export function actionForDirection(direction, {
    minimize = true,
    restore = true,
    workspaceMove = false,
} = {}) {
    switch (direction) {
    case Direction.DOWN:
        return minimize ? 'minimize' : null;
    case Direction.UP:
        return restore ? 'restore' : null;
    case Direction.LEFT:
        return workspaceMove ? 'workspace-left' : null;
    case Direction.RIGHT:
        return workspaceMove ? 'workspace-right' : null;
    default:
        return null;
    }
}
