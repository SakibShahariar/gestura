// Run independent teardown operations without letting one failure block the rest.
export function runCleanupSteps(steps, onError = () => {}) {
    for (const [label, cleanup] of steps) {
        try {
            cleanup();
        } catch (error) {
            try {
                onError(label, error);
            } catch {
                // Diagnostics must never interrupt remaining cleanup.
            }
        }
    }
}

// Roll back partial setup and preserve the original initialization failure.
export function runSetupTransaction(setup, rollback) {
    try {
        return setup();
    } catch (error) {
        try {
            rollback();
        } catch {
            // Rollback failures must not hide the original setup error.
        }
        throw error;
    }
}

// Run a gesture callback without allowing action failures to escape the event
// handler that is responsible for retaining ownership of the claimed stream.
export function runSafely(callback, onError = () => {}) {
    try {
        return callback();
    } catch (error) {
        try {
            onError(error);
        } catch {
            // Diagnostics must never break the caller's event handling.
        }
        return undefined;
    }
}
