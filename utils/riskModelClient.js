// Thin client for the standalone FastAPI risk-prediction service (see MODEL/main.py).
// It's a tiny XGBoost model behind /predict — inference itself is fast (well under a second),
// so the real latency risk is Vercel *cold starts* on the model's own deployment, not the
// model call itself. We guard against that with a timeout + a couple of retries.

const DEFAULT_TIMEOUT_MS = 8000;

class RiskModelError extends Error {
    constructor(message, { code, status } = {}) {
        super(message);
        this.name = "RiskModelError";
        this.code = code; // "TIMEOUT" | "HTTP_ERROR" | "NETWORK" | "CONFIG"
        this.status = status;
    }
}

function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function requestOnce(vitalsPayload, timeoutMs) {
    const baseUrl = process.env.RISK_MODEL_URL?.trim()?.replace(/\/+$/, "");
    if (!baseUrl) {
        throw new RiskModelError(
            "RISK_MODEL_URL is not set. Add the Vercel-deployed model URL to Backend/.env.",
            { code: "CONFIG" }
        );
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const response = await fetch(`${baseUrl}/predict`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(vitalsPayload),
            signal: controller.signal,
        });

        if (!response.ok) {
            const errText = await response.text().catch(() => "");
            throw new RiskModelError(`Model API error (${response.status}): ${errText || response.statusText}`, {
                code: "HTTP_ERROR",
                status: response.status,
            });
        }

        return await response.json();
    } catch (err) {
        if (err.name === "AbortError") {
            throw new RiskModelError("Risk model request timed out.", { code: "TIMEOUT" });
        }
        if (err instanceof RiskModelError) throw err;
        throw new RiskModelError(`Could not reach risk model: ${err.message}`, { code: "NETWORK" });
    } finally {
        clearTimeout(timer);
    }
}

/**
 * Calls the risk-prediction model with retries on transient failures (timeout, network error,
 * or 5xx — a cold-starting Vercel function often serves a 502/503 for the first request or two).
 * Does NOT retry on 4xx (a validation error on our payload will fail identically every time).
 *
 * @param {Object} vitalsPayload  { age, sex, weight, systolic, diastolic, sugar, bmi }
 * @returns {Promise<{prediction:number, level:string, message:string}>}
 */
export async function predictRisk(vitalsPayload, { maxRetries = 2, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
    let attempt = 0;
    // eslint-disable-next-line no-constant-condition
    while (true) {
        try {
            return await requestOnce(vitalsPayload, timeoutMs);
        } catch (err) {
            const retryable = err.code === "TIMEOUT" || err.code === "NETWORK" || (err.status && err.status >= 500);
            if (!retryable || attempt >= maxRetries) throw err;
            attempt += 1;
            await sleep(400 * attempt); // 400ms, 800ms, ...
            console.warn(`Risk model attempt ${attempt} failed (${err.code}), retrying...`);
        }
    }
}

export { RiskModelError };
