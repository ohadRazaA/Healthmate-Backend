// const OPENROUTER_API_URL = "https://openrouter.ai/api/v1/chat/completions";
// const DEFAULT_MODEL = "cohere/north-mini-code:free";

// /**
//  * Error thrown specifically when the model ran out of tokens (finish_reason === "length")
//  * before producing any content — almost always because reasoning consumed the whole budget.
//  * Callers (or callOpenRouter's own retry) can detect this via `error.code`.
//  */
// class OpenRouterTruncatedError extends Error {
//     constructor(message) {
//         super(message);
//         this.name = "OpenRouterTruncatedError";
//         this.code = "TRUNCATED_NO_CONTENT";
//     }
// }

// /**
//  * Single attempt at calling OpenRouter. No retry logic here — see callOpenRouter for that.
//  */
// async function requestOnce({ messages, temperature, maxTokens, responseFormat, reasoning }) {
//     const apiKey = process.env.OPENROUTER_API_KEY?.trim();
//     if (!apiKey) {
//         throw new Error("OPENROUTER_API_KEY is not set. Add it to Backend/.env to enable AI features.");
//     }

//     const body = {
//         model: process.env.OPENROUTER_MODEL?.trim() || DEFAULT_MODEL,
//         messages,
//         temperature,
//         max_tokens: maxTokens,
//     };

//     if (reasoning) {
//         body.reasoning = { enabled: true, max_tokens: Math.floor(maxTokens * 0.4) };
//     } else {
//         body.reasoning = { enabled: false, exclude: true };
//     }

//     if (responseFormat) {
//         body.response_format = responseFormat;
//     }

//     const response = await fetch(OPENROUTER_API_URL, {
//         method: "POST",
//         headers: {
//             "Content-Type": "application/json",
//             Authorization: `Bearer ${apiKey}`,
//         },
//         body: JSON.stringify(body),
//     });

//     if (!response.ok) {
//         const errText = await response.text().catch(() => "");
//         throw new Error(`OpenRouter API error (${response.status}): ${errText || response.statusText}`);
//     }

//     const data = await response.json();
//     const choice = data?.choices?.[0];
//     const content = choice?.message?.content;

//     if (!content) {
//         const reasoningLen =
//             choice?.message?.reasoning?.length ??
//             choice?.message?.reasoning_details?.length ??
//             0;
//         const finishReason = choice?.finish_reason;
//         console.error(
//             `OpenRouter returned empty content (finish_reason=${finishReason}, ` +
//             `reasoning_chars=${reasoningLen}, usage=${JSON.stringify(data?.usage)}, maxTokens=${maxTokens}). ` +
//             `This usually means max_tokens was exhausted by reasoning before any content was produced.`
//         );

//         if (finishReason === "length") {
//             throw new OpenRouterTruncatedError(
//                 "OpenRouter ran out of tokens before producing a reply (reasoning likely used the whole budget)."
//             );
//         }
//         throw new Error("OpenRouter API returned an empty response.");
//     }

//     return content;
// }

// /**
//  * Calls the OpenRouter chat-completions endpoint and returns the assistant's text reply.
//  * Automatically retries once with a larger token budget if the first attempt is truncated
//  * before producing any content (see OpenRouterTruncatedError).
//  *
//  * @param {Object} params
//  * @param {Array}  params.messages       OpenAI-style messages array (system/user/assistant).
//  * @param {number} [params.temperature]  Sampling temperature.
//  * @param {number} [params.maxTokens]    Max output tokens.
//  * @param {Object} [params.responseFormat] Optional — many reasoning models (e.g. tencent/hy3) do not
//  *   support json_object; omit and rely on the system prompt + safeParseJson instead.
//  * @param {boolean} [params.reasoning]   Enable reasoning mode (default false).
//  * @param {number}  [params.maxRetries]  How many extra attempts to make on truncation (default 1).
//  * @returns {Promise<string>} raw text content of the model's reply
//  */
// export async function callOpenRouter({
//     messages,
//     temperature = 0.3,
//     maxTokens = 1500,
//     responseFormat,
//     reasoning = false,
//     maxRetries = 1,
// }) {
//     let attempt = 0;
//     let currentMaxTokens = maxTokens;
//     // eslint-disable-next-line no-constant-condition
//     while (true) {
//         try {
//             return await requestOnce({
//                 messages,
//                 temperature,
//                 maxTokens: currentMaxTokens,
//                 responseFormat,
//                 reasoning,
//             });
//         } catch (error) {
//             const canRetry = error?.code === "TRUNCATED_NO_CONTENT" && attempt < maxRetries;
//             if (!canRetry) {
//                 throw error;
//             }
//             attempt += 1;
//             // Roughly double the budget each retry so both reasoning and content have room.
//             currentMaxTokens = currentMaxTokens * 2;
//             console.warn(
//                 `OpenRouter attempt ${attempt} truncated with no content — retrying with ` +
//                 `maxTokens=${currentMaxTokens}.`
//             );
//         }
//     }
// }


const OPENROUTER_API_URL = "https://openrouter.ai/api/v1/chat/completions";
const DEFAULT_MODEL = "cohere/north-mini-code:free";

class OpenRouterTruncatedError extends Error {
    constructor(message) {
        super(message);
        this.name = "OpenRouterTruncatedError";
        this.code = "TRUNCATED_NO_CONTENT";
    }
}

async function requestOnce({
    messages,
    temperature,
    maxTokens,
    responseFormat,
    reasoning,
}) {
    const apiKey = process.env.OPENROUTER_API_KEY?.trim();

    if (!apiKey) {
        throw new Error(
            "OPENROUTER_API_KEY is not set. Add it to Backend/.env."
        );
    }

    const body = {
        model: process.env.OPENROUTER_MODEL1?.trim() || 
               process.env.OPENROUTER_MODEL2?.trim() ||
               process.env.OPENROUTER_MODEL3?.trim() ||
               process.env.OPENROUTER_MODEL4?.trim(),
        messages,
        temperature,
        max_tokens: maxTokens,
    };

    // Cohere North reasoning
    if (reasoning) {
        body.reasoning = {
            enabled: true,
        };
    }

    if (responseFormat) {
        body.response_format = responseFormat;
    }

    const response = await fetch(OPENROUTER_API_URL, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${apiKey}`,
            "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
    });

    if (!response.ok) {
        const err = await response.text().catch(() => "");
        throw new Error(
            `OpenRouter API error (${response.status}): ${err || response.statusText}`
        );
    }

    const data = await response.json();

    const choice = data?.choices?.[0];

    const content = choice?.message?.content;

    if (!content) {
        if (choice?.finish_reason === "length") {
            throw new OpenRouterTruncatedError(
                "Model exhausted token budget before producing output."
            );
        }

        throw new Error("OpenRouter returned an empty response.");
    }

    return content
}

export async function callOpenRouter({
    messages,
    temperature = 0.3,
    maxTokens = 1500,
    responseFormat,
    reasoning = false,
    maxRetries = 1,
}) {
    let attempt = 0;
    let currentMaxTokens = maxTokens;

    while (true) {
        try {
            return await requestOnce({
                messages,
                temperature,
                maxTokens: currentMaxTokens,
                responseFormat,
                reasoning,
            });
        } catch (err) {
            const retry =
                err?.code === "TRUNCATED_NO_CONTENT" &&
                attempt < maxRetries;

            if (!retry) throw err;

            attempt++;
            currentMaxTokens *= 2;

            console.warn(
                `Retry ${attempt}: increasing max_tokens to ${currentMaxTokens}`
            );
        }
    }
}