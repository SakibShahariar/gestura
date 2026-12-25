// Pure gesture-recognition logic. No GJS or GNOME Shell imports so that it can
// be tested independently with `node --test`.

export const GesturePhase = Object.freeze({
    BEGIN: 'begin',
    UPDATE: 'update',
    END: 'end',
    CANCEL: 'cancel',
});

export const Direction = Object.freeze({
    UP: 'up',
    DOWN: 'down',
    LEFT: 'left',
    RIGHT: 'right',
});

export const STRICTNESS_PRESETS = Object.freeze([
    {label: 'Relaxed', ratio: 1},
    {label: 'Balanced', ratio: 2},
    {label: 'Strict', ratio: 3},
]);

/** Map a stored preset index to the recognizer's diagonal ratio. */
export function ratioForStrictness(index) {
    const value = Number(index);
    if (!Number.isInteger(value) || value < 0 || value >= STRICTNESS_PRESETS.length)
        return STRICTNESS_PRESETS[1].ratio;
    return STRICTNESS_PRESETS[value].ratio;
}

const VALID_PHASES = new Set(Object.values(GesturePhase));

const State = Object.freeze({
    IDLE: 'idle',
    PENDING: 'pending',
    HANDLING: 'handling',
    IGNORED: 'ignored',
    DRAINING: 'draining',
});

/**
 * Recognizes four-finger touchpad swipes with configurable orientations.
 *
 * The recognizer is deliberately kept independent from event sources and
 * actions. `handleEvent()` returns whether the event was claimed by Gestura;
 * the Shell-facing code translates that into Clutter.EVENT_STOP / PROPAGATE.
 */
export class GestureRecognizer {
    constructor({
        fingerCount = 4,
        classifyThreshold = 12,
        actionThreshold = 100,
        diagonalRatio = 2,
        allowedOrientations = ['vertical'],
        allowedDirections = Object.values(Direction),
        getGestureContext = () => ({}),
        onGesture = () => {},
    } = {}) {
        if (!Number.isInteger(fingerCount) || fingerCount < 1)
            throw new TypeError('fingerCount must be a positive integer');
        if (!Number.isFinite(classifyThreshold) || classifyThreshold <= 0)
            throw new TypeError('classifyThreshold must be a positive finite number');
        if (!Number.isFinite(actionThreshold) || actionThreshold <= 0)
            throw new TypeError('actionThreshold must be a positive number');
        if (!Number.isFinite(diagonalRatio) || diagonalRatio < 1)
            throw new TypeError('diagonalRatio must be a number >= 1');
        if (!Array.isArray(allowedOrientations) ||
            allowedOrientations.length === 0 ||
            allowedOrientations.some(o => !['vertical', 'horizontal'].includes(o)))
            throw new TypeError('allowedOrientations must contain vertical and/or horizontal');
        if (!Array.isArray(allowedDirections) ||
            allowedDirections.some(d => !Object.values(Direction).includes(d)))
            throw new TypeError('allowedDirections must contain only Direction values');
        if (typeof getGestureContext !== 'function')
            throw new TypeError('getGestureContext must be a function');
        if (typeof onGesture !== 'function')
            throw new TypeError('onGesture must be a function');

        this.fingerCount = fingerCount;
        // GNOME Shell 51's own swipe tracker claims vertical swipes after 16
        // unaccelerated units. Classify earlier so Gestura can claim the
        // gesture before Shell's bubble-phase handler ever sees it.
        this.classifyThreshold = Math.min(Math.max(classifyThreshold, 1), 15);
        this.actionThreshold = actionThreshold;
        this.diagonalRatio = diagonalRatio;
        this.allowedOrientations = [...allowedOrientations];
        this.allowedDirections = [...allowedDirections];
        this.getGestureContext = getGestureContext;
        this.onGesture = onGesture;

        this.reset();
    }

    reset() {
        this._state = State.IDLE;
        this._cumulativeX = 0;
        this._cumulativeY = 0;
        this._distance = 0;
        this._orientation = null;
        this._direction = null;
        this._fired = false;
        this._claimed = false;
        this._gestureConfig = null;
    }

    /**
     * @param {object} event
     * @param {string} event.phase one of GesturePhase
     * @param {number} event.fingerCount number of fingers reported by libinput
     * @param {number} [event.dx] unaccelerated horizontal delta
     * @param {number} [event.dy] unaccelerated vertical delta
     * @param {number} [event.time] event timestamp (ms)
     * @returns {boolean} true when Gestura claims the event
     */
    handleEvent({phase, fingerCount, dx = 0, dy = 0, time = 0}) {
        if (!VALID_PHASES.has(phase))
            return false;

        const deltaX = this._finite(dx);
        const deltaY = this._finite(dy);

        if (phase === GesturePhase.BEGIN) {
            this.reset();
            if (fingerCount !== this.fingerCount) {
                this._state = State.IGNORED;
                return false;
            }
            // Freeze recognition preferences for this gesture. GSettings
            // callbacks may update the public fields while it is in flight;
            // those changes apply only when the next BEGIN arrives.
            this._gestureConfig = {
                actionThreshold: this.actionThreshold,
                diagonalRatio: this.diagonalRatio,
                allowedOrientations: [...this.allowedOrientations],
                allowedDirections: [...this.allowedDirections],
                context: this.getGestureContext(),
            };
            this._state = State.PENDING;
            return false;
        }

        if (this._state === State.IGNORED) {
            if (phase === GesturePhase.END || phase === GesturePhase.CANCEL)
                this.reset();
            return false;
        }

        if (this._state === State.DRAINING) {
            // Once claimed, retain ownership of the remaining event stream
            // until its terminal event. Mutter may continue emitting UPDATEs
            // after the finger count changes.
            if (phase === GesturePhase.END || phase === GesturePhase.CANCEL)
                this.reset();
            return true;
        }

        if (this._state === State.IDLE)
            return false;

        if (fingerCount !== this.fingerCount) {
            // Before classification, leave the gesture to Mutter. After
            // claiming it, consume the tail so ownership cannot leak midway.
            if (this._claimed) {
                if (phase === GesturePhase.END || phase === GesturePhase.CANCEL)
                    this.reset();
                else
                    this._state = State.DRAINING;
                return true;
            }
            this._state = State.IGNORED;
            return false;
        }

        if (phase === GesturePhase.UPDATE)
            return this._handleUpdate(deltaX, deltaY, time);

        if (phase === GesturePhase.END) {
            if (this._state !== State.HANDLING) {
                this.reset();
                return false;
            }

            // Normally the threshold is crossed on UPDATE, but keep the
            // check here so a final accumulation cannot be lost.
            this._maybeFire(time);
            this.reset();
            return true;
        }

        // CANCEL: consume the tail of a gesture we claimed, but never act.
        const claimed = this._state === State.HANDLING;
        this.reset();
        return claimed;
    }

    _handleUpdate(dx, dy, time) {
        if (this._state === State.PENDING) {
            this._cumulativeX += dx;
            this._cumulativeY += dy;

            const distanceSquared = this._cumulativeX * this._cumulativeX +
                this._cumulativeY * this._cumulativeY;
            if (distanceSquared < this.classifyThreshold * this.classifyThreshold)
                return false;

            const absX = Math.abs(this._cumulativeX);
            const absY = Math.abs(this._cumulativeY);
            const config = this._gestureConfig ?? this;
            const vertical = absY >= config.diagonalRatio * absX;
            const horizontal = absX >= config.diagonalRatio * absY;

            let orientation = null;
            let direction = null;
            if (vertical && config.allowedOrientations.includes('vertical')) {
                orientation = 'vertical';
                direction = this._cumulativeY < 0 ? Direction.UP : Direction.DOWN;
            } else if (horizontal && config.allowedOrientations.includes('horizontal')) {
                orientation = 'horizontal';
                direction = this._cumulativeX < 0 ? Direction.LEFT : Direction.RIGHT;
            }

            if (!orientation || !config.allowedDirections.includes(direction)) {
                // Diagonal, an orientation we do not handle, or a direction
                // whose action is disabled in preferences: leave it to GNOME.
                // Nothing has been claimed yet, so GNOME's own trackers can
                // still take the gesture (e.g. swipe up opens the overview
                // when restore is disabled).
                this.reset();
                this._state = State.IGNORED;
                return false;
            }

            this._orientation = orientation;
            this._direction = direction;
            this._state = State.HANDLING;
            this._claimed = true;
            // The travel accumulated while PENDING counts toward the action
            // threshold, so the configured sensitivity means the same total
            // distance regardless of how the deltas were chunked.
            this._distance = orientation === 'horizontal'
                ? this._cumulativeX : this._cumulativeY;
        } else {
            this._distance += this._orientation === 'horizontal' ? dx : dy;
        }

        this._maybeFire(time);
        return true;
    }

    _maybeFire(time) {
        if (this._fired || this._state !== State.HANDLING || !this._direction)
            return;

        const isNegativeDirection = this._direction === Direction.UP ||
            this._direction === Direction.LEFT;
        const travelled = isNegativeDirection ? -this._distance : this._distance;

        const config = this._gestureConfig ?? this;
        if (travelled >= config.actionThreshold) {
            this._fired = true;
            this.onGesture({
                direction: this._direction,
                orientation: this._orientation,
                distance: travelled,
                time,
                configuration: {
                    actionThreshold: config.actionThreshold,
                    diagonalRatio: config.diagonalRatio,
                    allowedOrientations: [...config.allowedOrientations],
                    allowedDirections: [...config.allowedDirections],
                    context: config.context,
                },
            });
        }
    }

    _finite(value) {
        if (typeof value === 'number')
            return Number.isFinite(value) ? value : 0;

        try {
            const number = Number(value);
            return Number.isFinite(number) ? number : 0;
        } catch {
            return 0;
        }
    }
}
