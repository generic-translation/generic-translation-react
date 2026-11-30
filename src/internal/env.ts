/** True unless a bundler/runtime says we are in production. Safe when `process` is absent. */
export function isDev(): boolean {
  try {
    return process.env.NODE_ENV !== "production";
  } catch {
    return false;
  }
}

export function isProduction(): boolean {
  try {
    return process.env.NODE_ENV === "production";
  } catch {
    return false;
  }
}

const seen = new Set<string>();

/** Log each distinct message a single time (dev diagnostics must not flood the console on re-render). */
export function logOnce(level: "error" | "warn", message: string): void {
  if (seen.has(message)) return;
  if (seen.size > 500) seen.clear();
  seen.add(message);
  // eslint-disable-next-line no-console
  console[level](message);
}

export function devError(message: string): void {
  if (isDev()) logOnce("error", `[generic-translation] ${message}`);
}

export function devWarn(message: string): void {
  if (isDev()) logOnce("warn", `[generic-translation] ${message}`);
}
