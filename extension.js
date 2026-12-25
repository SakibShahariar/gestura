import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {actionForDirection} from './actionDispatch.js';
import {runCleanupSteps, runSafely, runSetupTransaction} from './cleanup.js';
import {feedbackFor} from './actionFeedback.js';
import {
    Direction,
    GesturePhase,
    GestureRecognizer,
    ratioForStrictness,
} from './gestureRecognizer.js';
import {WindowActions} from './windowActions.js';
import {WindowHistory} from './windowHistory.js';
import {WindowTracker} from './windowTracker.js';

const ELIGIBLE_TYPES = [
    Meta.WindowType.NORMAL,
    Meta.WindowType.DIALOG,
    Meta.WindowType.MODAL_DIALOG,
];

export default class GesturaExtension extends Extension {
    enable() {
        this._settings = null;
        this._history = null;
        this._actions = null;
        this._tracker = null;
        this._recognizer = null;
        this._gestureOwned = false;
        this._gestureEvent = {
            phase: null,
            fingerCount: 0,
            dx: 0,
            dy: 0,
            time: 0,
        };
        this._eventId = null;
        this._settingsId = null;
        this._strictnessId = null;
        this._workspaceMoveId = null;
        this._minimizeId = null;
        this._restoreId = null;

        runSetupTransaction(() => {
            this._settings = this.getSettings();
            this._gestureOwned = false;

            this._history = new WindowHistory({
                isStale: window => this._isStale(window),
            });
            this._actions = new WindowActions({
                history: this._history,
                isEligible: window => this._isMinimizable(window),
                isWorkspaceMoveEligible: window => this._isSupportedWindow(window),
            });
            this._tracker = new WindowTracker({
                display: global.display,
                history: this._history,
                isEligible: window => this._isMinimizable(window),
            });
            this._tracker.start();
            this._recognizer = new GestureRecognizer({
                actionThreshold: this._settings.get_int('action-threshold'),
                diagonalRatio: ratioForStrictness(
                    this._settings.get_int('diagonal-strictness')),
                allowedOrientations: this._allowedOrientations(),
                allowedDirections: this._allowedDirections(),
                getGestureContext: () => ({
                    focusRestoredWindow: this._settings.get_boolean('focus-restored-window'),
                    showOsd: this._settings.get_boolean('show-osd'),
                }),
                onGesture: ({direction, distance, time, configuration}) =>
                    runSafely(
                        () => this._onGesture(direction, distance, time, configuration),
                        error => console.error(
                            `Gestura: action failed for swipe ${direction}: ${error}`),
                    ),
            });

            this._settingsId = this._settings.connect('changed::action-threshold', () => {
                this._recognizer.actionThreshold =
                    this._settings.get_int('action-threshold');
            });
            this._strictnessId = this._settings.connect('changed::diagonal-strictness', () => {
                this._recognizer.diagonalRatio = ratioForStrictness(
                    this._settings.get_int('diagonal-strictness'));
            });
            this._workspaceMoveId = this._settings.connect('changed::enable-workspace-move', () => {
                this._recognizer.allowedOrientations = this._allowedOrientations();
                this._recognizer.allowedDirections = this._allowedDirections();
            });
            this._minimizeId = this._settings.connect('changed::enable-minimize', () => {
                this._recognizer.allowedDirections = this._allowedDirections();
            });
            this._restoreId = this._settings.connect('changed::enable-restore', () => {
                this._recognizer.allowedDirections = this._allowedDirections();
            });

            // Capture phase runs before GNOME Shell's own swipe trackers, which
            // listen on the stage's bubble-phase `'event::touchpad'` signal.
            this._eventId = global.stage.connect(
                'captured-event::touchpad', this._onTouchpadEvent.bind(this));
        }, () => this.disable());
    }

    disable() {
        const settings = this._settings;
        const steps = [];

        const stageId = this._eventId;
        this._eventId = null;
        if (stageId)
            steps.push(['stage event handler', () => global.stage.disconnect(stageId)]);

        for (const [property, label] of [
            ['_settingsId', 'action-threshold settings handler'],
            ['_strictnessId', 'strictness settings handler'],
            ['_workspaceMoveId', 'workspace-move settings handler'],
            ['_minimizeId', 'minimize settings handler'],
            ['_restoreId', 'restore settings handler'],
        ]) {
            const id = this[property];
            this[property] = null;
            if (id && settings)
                steps.push([label, () => settings.disconnect(id)]);
        }

        steps.push(
            ['gesture recognizer', () => this._recognizer?.reset()],
            ['window tracker', () => this._tracker?.stop()],
            ['window history', () => this._history?.reset()],
        );

        runCleanupSteps(steps, (label, error) => {
            console.error(`Gestura: cleanup failed for ${label}: ${error}`);
        });

        this._gestureOwned = false;
        this._recognizer = null;
        this._gestureEvent = null;
        this._tracker = null;
        this._history = null;
        this._actions = null;
        this._settings = null;
    }

    _onTouchpadEvent(actor, event) {
        if (event.type() !== Clutter.EventType.TOUCHPAD_SWIPE)
            return Clutter.EVENT_PROPAGATE;

        const phase = this._phaseFor(event.get_gesture_phase());
        if (!phase)
            return this._gestureOwned ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE;

        // A fresh BEGIN supersedes any incomplete prior stream.
        if (phase === GesturePhase.BEGIN)
            this._gestureOwned = false;

        // Do not start claiming gestures in overview, lock-screen or modal
        // modes. If Gestura already claimed this stream, however, retain
        // ownership through END/CANCEL even if Shell changes action mode.
        if ((Main.actionMode & Shell.ActionMode.NORMAL) === 0 && !this._gestureOwned) {
            this._recognizer.reset();
            return Clutter.EVENT_PROPAGATE;
        }

        // Only UPDATE carries motion data used by the recognizer. Avoid an
        // unnecessary GI call and returned-pair allocation on BEGIN/END/CANCEL.
        let dx = 0;
        let dy = 0;
        if (phase === GesturePhase.UPDATE)
            [dx, dy] = event.get_gesture_motion_delta_unaccelerated();

        // Reuse one payload object instead of allocating on every input event.
        const gestureEvent = this._gestureEvent;
        gestureEvent.phase = phase;
        gestureEvent.fingerCount = event.get_touchpad_gesture_finger_count();
        gestureEvent.dx = dx;
        gestureEvent.dy = dy;
        gestureEvent.time = event.get_time();
        const claimed = this._recognizer.handleEvent(gestureEvent);

        if (claimed)
            this._gestureOwned = true;

        const owned = this._gestureOwned;
        if (phase === GesturePhase.END || phase === GesturePhase.CANCEL)
            this._gestureOwned = false;

        return claimed || owned ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE;
    }

    _phaseFor(phase) {
        switch (phase) {
        case Clutter.TouchpadGesturePhase.BEGIN:
            return GesturePhase.BEGIN;
        case Clutter.TouchpadGesturePhase.UPDATE:
            return GesturePhase.UPDATE;
        case Clutter.TouchpadGesturePhase.END:
            return GesturePhase.END;
        case Clutter.TouchpadGesturePhase.CANCEL:
            return GesturePhase.CANCEL;
        default:
            return null;
        }
    }

    _onGesture(direction, distance, time, configuration = null) {
        // Use the preferences captured at BEGIN, not values that may have
        // changed while the touchpad gesture was still in progress.
        const allowed = configuration?.allowedDirections ?? this._allowedDirections();
        const action = actionForDirection(direction, {
            minimize: allowed.includes(Direction.DOWN),
            restore: allowed.includes(Direction.UP),
            workspaceMove: allowed.includes(Direction.LEFT) ||
                allowed.includes(Direction.RIGHT),
        });

        if (!action) {
            console.log(`Gestura: swipe ${direction} ignored (disabled in preferences)`);
            return;
        }

        const focusRestoredWindow = configuration?.context?.focusRestoredWindow ??
            this._settings.get_boolean('focus-restored-window');
        const focusWindow = action === 'restore' && focusRestoredWindow
            ? window => window.activate(global.get_current_time())
            : null;

        let performed;
        if (action === 'workspace-left' || action === 'workspace-right') {
            const workspaceDirection = action === 'workspace-left'
                ? Direction.LEFT : Direction.RIGHT;
            performed = this._actions.moveFocusedToWorkspace(
                workspaceDirection, global.display, global.workspace_manager);
        } else if (action === 'minimize') {
            performed = this._actions.minimizeFocused(global.display);
        } else {
            performed = this._actions.restoreLast({focusWindow});
        }

        console.log(`Gestura: swipe ${direction} -> ${action} ` +
            `${performed ? 'performed' : 'no-op'} ` +
            `(distance=${distance.toFixed(1)}, time=${time})`);

        const feedback = feedbackFor(action, performed);
        this._showFeedback(feedback, configuration?.context?.showOsd);
    }

    _allowedOrientations() {
        return this._settings.get_boolean('enable-workspace-move')
            ? ['vertical', 'horizontal']
            : ['vertical'];
    }

    _allowedDirections() {
        const directions = [];
        if (this._settings.get_boolean('enable-minimize'))
            directions.push(Direction.DOWN);
        if (this._settings.get_boolean('enable-restore'))
            directions.push(Direction.UP);
        if (this._settings.get_boolean('enable-workspace-move'))
            directions.push(Direction.LEFT, Direction.RIGHT);
        return directions;
    }

    _showFeedback({iconName, label}, enabled = null) {
        const showOsd = enabled ?? this._settings.get_boolean('show-osd');
        if (!showOsd || !Main.osdWindowManager)
            return;

        try {
            Main.osdWindowManager.showAll(
                Gio.Icon.new_for_string(iconName), label, null, -1);
        } catch (error) {
            console.log(`Gestura: could not show OSD feedback: ${error}`);
        }
    }

    _isSupportedWindow(window) {
        try {
            if (!window || window.is_destroyed?.())
                return false;
            return ELIGIBLE_TYPES.includes(window.get_window_type());
        } catch {
            return false;
        }
    }

    _isMinimizable(window) {
        try {
            return this._isSupportedWindow(window) && window.can_minimize() === true;
        } catch {
            return false;
        }
    }

    _isStale(window) {
        try {
            if (window.is_destroyed?.())
                return true;
            return window.minimized !== true;
        } catch {
            return true;
        }
    }
}
