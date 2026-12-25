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
