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
    model,
}) {
    const apiKey = process.env.OPENROUTER_API_KEY?.trim();

    if (!apiKey) {
        throw new Error(
            "OPENROUTER_API_KEY is not set. Add it to Backend/.env."
        );
    }

    const body = {
        // An explicit `model` (used for image analysis — see reportAnalysis.js) wins over the
        // configured text-model chain, since that chain may point at a model with no vision
        // support at all.
        model: model?.trim() ||
               process.env.OPENROUTER_MODEL1?.trim() || 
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
    model,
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
                model,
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