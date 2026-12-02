// Double-tap forward to run: two presses of forward close together start a run, which lasts until
// forward is let go. Plain JS with no Game imports, so it runs in Node tests.

export const DOUBLE_TAP = 0.3 // seconds: the longest gap between the two taps

export function createRun()
{
    return { lastTap: -Infinity, running: false }
}

/** Forward went down at time `now` (seconds). Returns true if this tap started a run. `window` is the longest gap that counts as a double tap. */
export function pressForward(run, now, window = DOUBLE_TAP)
{
    const double = now - run.lastTap <= window
    run.lastTap = double ? -Infinity : now // a third quick tap starts counting afresh
    if(double)
        run.running = true
    return double
}

/** Forward was let go: the run ends. */
export function releaseForward(run)
{
    run.running = false
}
