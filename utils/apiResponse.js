// Standard response shape for every controller — fixes the "some return {message,data}, some
// return errors as a string, some as an object" inconsistency that forced fragmented handling on
// the frontend. `extra` lets a handful of endpoints that need one more top-level field (e.g.
// `token` on login, `requiresVerification`, `vitalId` on risk-chat) add it without breaking the
// shape for everyone else.
export const successResponse = (res, statusCode, message, data = null, extra = {}) =>
    res.status(statusCode).json({ success: true, message, data, ...extra });

// `errors` is always either null, a plain string, or a { field: message } object — never mixed
// within the same endpoint — so the frontend can rely on a single shape per error type instead of
// guessing per-controller.
export const errorResponse = (res, statusCode, message, errors = null, extra = {}) =>
    res.status(statusCode).json({ success: false, message, errors, ...extra });
