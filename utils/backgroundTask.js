// On Vercel, a serverless function's process can be frozen/killed the instant a response is
// sent — any `.then()`/fire-and-forget work started before that is NOT guaranteed to run to
// completion (this is exactly the bug flagged in reportController.js's uploadReport). Vercel's
// fix for this is `waitUntil`: it tells the platform "keep this invocation alive until this
// promise settles, even though you've already sent the response."
//
// We import it dynamically so this file doesn't hard-crash in environments where
// `@vercel/functions` isn't installed (e.g. local `npm run dev` without the package, or other
// hosts). Locally, a plain Node/Express server never freezes between requests, so a bare
// `promise.catch(...)` already runs to completion — the dynamic import failing there is fine,
// we just fall back to letting the promise run normally.
let waitUntilFn = null;
let triedLoadingWaitUntil = false;

async function loadWaitUntil() {
    if (triedLoadingWaitUntil) return waitUntilFn;
    triedLoadingWaitUntil = true;
    try {
        const mod = await import("@vercel/functions");
        waitUntilFn = mod.waitUntil || null;
    } catch {
        waitUntilFn = null;
    }
    return waitUntilFn;
}

/**
 * Runs `promise` in the background safely across both plain Node servers and Vercel functions.
 * Always attach a `.catch()` inside the promise-producing work itself (or here) — an unhandled
 * rejection in background work should never crash the request that already responded.
 */
export async function runInBackground(promise) {
    const safePromise = Promise.resolve(promise).catch((err) => {
        console.error("Background task failed:", err?.message || err);
    });

    const waitUntil = await loadWaitUntil();
    if (waitUntil) {
        waitUntil(safePromise);
    }
    // If waitUntil isn't available we deliberately do nothing else here — the promise is
    // already running; we just can't guarantee completion on serverless without the package.
    return safePromise;
}
