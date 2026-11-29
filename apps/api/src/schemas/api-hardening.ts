import type { CorsOptions } from "cors";
import type { ErrorRequestHandler } from "express";
import type { Options } from "express-rate-limit";

/**
 * Parse the comma-separated CORS allowlist. Whitespace and empty entries are
 * ignored; an empty or missing value yields an empty set, which fails closed.
 */
export function parseAllowedOrigins(raw: string | undefined): Set<string> {
    return new Set(
        (raw ?? "")
            .split(",")
            .map((origin) => origin.trim())
            .filter((origin) => origin.length > 0),
    );
}

/**
 * Exact-match origin validator. Only a configured origin is reflected back to
 * the browser; everything else resolves to `false`, which makes the `cors`
 * middleware omit Access-Control-Allow-Origin entirely.
 */
export function createCorsOriginValidator(
    allowedOrigins: ReadonlySet<string>,
): (
    origin: string | undefined,
    callback: (error: Error | null, allowed?: string | false) => void,
) => void {
    return (origin, callback) => {
        if (!origin || allowedOrigins.has(origin)) {
            callback(null, origin || false);
            return;
        }
        callback(null, false);
    };
}

export function createCorsOptions(allowedOrigins: ReadonlySet<string>): CorsOptions {
    return { origin: createCorsOriginValidator(allowedOrigins) };
}

export const REQUEST_BODY_TOO_LARGE_MESSAGE = "Request body too large";

/** Only body-parser's oversized-payload error is rewritten. */
export function isPayloadTooLargeError(error: unknown): boolean {
    return (
        typeof error === "object" &&
        error !== null &&
        "type" in error &&
        (error as { type?: unknown }).type === "entity.too.large"
    );
}

/**
 * Error middleware dedicated to oversized JSON bodies. All other errors are
 * forwarded untouched to the existing global error handler.
 */
export const payloadTooLargeErrorHandler: ErrorRequestHandler = (error, _req, res, next) => {
    if (!isPayloadTooLargeError(error)) {
        next(error);
        return;
    }

    res.status(413).json({ error: REQUEST_BODY_TOO_LARGE_MESSAGE });
};

/**
 * Fixed window for authenticated execution creation, independent of the
 * public route (D-11). Header emission stays off so frozen success-response
 * shapes are unchanged; only an exceeded window produces a structured 429.
 */
export const authenticatedExecutionRateLimit: Partial<Options> = {
    windowMs: 60_000,
    max: 120,
    message: { error: "Too many execution requests. Please wait a moment." },
    legacyHeaders: false,
    standardHeaders: false,
};
