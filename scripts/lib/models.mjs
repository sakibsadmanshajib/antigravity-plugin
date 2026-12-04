/**
 * Canonical model catalog and CLI option validators for Google Antigravity (`agy`).
 *
 * Synced against `agy models` and `agy --help` (2026-12-04).
 *
 * Gemini 4 usage is subsidized more heavily than Claude models in `agy`, so
 * plugin delegations default to `gemini-4-carbon-medium` unless the caller
 * explicitly requests another model or effort tier.
 */

export const DEFAULT_AGY_MODEL = "gemini-4-carbon-medium";
export const DEFAULT_AGY_EFFORT = "medium";

/** Model IDs returned by `agy models` as of 2026-12-04. */
export const AGY_MODELS = Object.freeze([
  // Gemini 4 Neon (flagship reasoning; supports xhigh)
  "gemini-4-neon-low",
  "gemini-4-neon-medium",
  "gemini-4-neon-high",
  "gemini-4-neon-xhigh",
  // Gemini 4 Carbon (balanced daily driver; plugin default at medium)
  "gemini-4-carbon-low",
  "gemini-4-carbon-medium",
  "gemini-4-carbon-high",
  // Gemini 4 Hydrogen (fast / high-volume sweeps; supports xhigh)
  "gemini-4-hydrogen-low",
  "gemini-4-hydrogen-medium",
  "gemini-4-hydrogen-high",
  "gemini-4-hydrogen-xhigh",
  // Gemini Pro Orchestrator
  "gemini-pro-orchestrator",
  "gemini-pro-orchestrator-neon",
  "gemini-pro-orchestrator-argon",
  // Claude 5.5 (available in agy, less subsidized than Gemini 4)
  "claude-opus-5-5-low",
  "claude-opus-5-5-medium",
  "claude-opus-5-5-high",
  "claude-sonnet-5-5-low",
  "claude-sonnet-5-5-medium",
  "claude-sonnet-5-5-high",
]);

/** Valid values for `agy --effort`. */
export const AGY_EFFORTS = Object.freeze([
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
]);

/** Valid values for `agy --output-format`. */
export const AGY_OUTPUT_FORMATS = Object.freeze([
  "text",
  "json",
  "stream-json",
]);

/**
 * Resolve `--model` and `--effort` flags for an `agy` invocation.
 *
 * - Explicit `model` strings pass through untouched so newly added server-side
 *   models work immediately without a plugin update.
 * - Passing `model: null` or `model: ""` explicitly omits `--model`.
 * - Omitting `model` (`undefined`) defaults to a subsidized Gemini 4 model
 *   (`gemini-4-carbon-medium`, or the matching Carbon/Neon tier when `effort`
 *   is set).
 *
 * @param {{ model?: string | null, effort?: string | null }} [input]
 * @returns {{ model?: string, effort?: string }}
 */
export function resolveModelSelection({ model, effort } = {}) {
  let normalizedEffort;
  if (effort !== undefined && effort !== null && String(effort).trim() !== "") {
    normalizedEffort = String(effort).trim().toLowerCase();
    if (!AGY_EFFORTS.includes(normalizedEffort)) {
      throw new RangeError(
        `Invalid --effort "${effort}". Expected one of: ${AGY_EFFORTS.join(", ")}.`,
      );
    }
  }

  if (model === null || model === "") {
    return { model: undefined, effort: normalizedEffort };
  }

  if (typeof model === "string" && model.trim().length > 0) {
    return { model: model.trim(), effort: normalizedEffort };
  }

  // Default to a subsidized Gemini 4 model matching the requested effort tier.
  let defaultModel = DEFAULT_AGY_MODEL;
  if (normalizedEffort === "low" || normalizedEffort === "high") {
    defaultModel = `gemini-4-carbon-${normalizedEffort}`;
  } else if (normalizedEffort === "xhigh" || normalizedEffort === "max") {
    defaultModel = "gemini-4-neon-xhigh";
  }

  return { model: defaultModel, effort: normalizedEffort };
}

/**
 * Validate `agy --output-format` (`text`, `json`, `stream-json`).
 *
 * @param {string | undefined | null} format
 * @returns {string | undefined}
 */
export function normalizeOutputFormat(format) {
  if (format === undefined || format === null || String(format).trim() === "") {
    return undefined;
  }
  const normalized = String(format).trim().toLowerCase();
  if (!AGY_OUTPUT_FORMATS.includes(normalized)) {
    throw new RangeError(
      `Invalid --output-format "${format}". Expected one of: ${AGY_OUTPUT_FORMATS.join(", ")}.`,
    );
  }
  return normalized;
}

const GO_DURATION_RE = /^(?:0|(?:\d+(?:\.\d+)?(?:ns|us|µs|ms|s|m|h))+)$/;

/**
 * Normalize `agy --print-timeout` (Go `time.Duration`, e.g. `10m`, `300s`, `0s`).
 * Bare positive integers are treated as seconds (`300` -> `300s`).
 *
 * @param {string | number | undefined | null} value
 * @returns {string | undefined}
 */
export function normalizePrintTimeout(value) {
  if (value === undefined || value === null || String(value).trim() === "") {
    return undefined;
  }
  const raw = String(value).trim();
  const normalized = /^\d+$/.test(raw) && raw !== "0" ? `${raw}s` : raw;
  if (!GO_DURATION_RE.test(normalized)) {
    throw new RangeError(
      `Invalid --print-timeout "${value}". Expected a Go duration such as 300s, 10m, or 0s.`,
    );
  }
  return normalized;
}
