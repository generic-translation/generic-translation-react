import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import type { LocalePrefix } from "./internal/routing";

export interface WithLoquaOptions {
  /** Path to the config file. Default: `loqua.config.json` in the working directory. */
  configPath?: string;
  /** Override values from the config file. */
  projectId?: string;
  baseUrl?: string;
  defaultLocale?: string;
  locales?: string[];
  /** Path of the dictionary file (default: the config's `dictionary`). */
  dictionary?: string;
  /** Must match the `localePrefix` given to `createLoquaMiddleware`. Default `"as-needed"`. */
  localePrefix?: LocalePrefix;
}

export interface LoquaFileConfig {
  projectId?: string;
  baseUrl?: string;
  defaultLocale?: string;
  locales?: string[];
  dictionary?: string;
  [key: string]: unknown;
}

type NextConfigObject = Record<string, unknown> & { env?: Record<string, string | undefined> };
type NextConfigFunction = (phase: string, context: unknown) => NextConfigObject | Promise<NextConfigObject>;

/** Read `loqua.config.json` (returns `{}` when it does not exist). Throws on invalid JSON. */
export function readLoquaConfig(configPath?: string): LoquaFileConfig {
  const file = resolve(process.cwd(), configPath ?? "loqua.config.json");
  if (!existsSync(file)) return {};
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as LoquaFileConfig) : {};
  } catch (error) {
    throw new Error(`[loqua] could not parse ${file}: ${(error as Error).message}`);
  }
}

const SECRET_PATTERN = /^lq-api-/;

/** The public (browser-safe) environment Loqua needs. Never contains an API key. */
export function loquaEnv(options: WithLoquaOptions = {}): Record<string, string> {
  const file = readLoquaConfig(options.configPath);
  const projectId = options.projectId ?? file.projectId ?? process.env.LOQUA_PROJECT_ID;
  const baseUrl = options.baseUrl ?? file.baseUrl ?? process.env.LOQUA_API_URL;
  const defaultLocale = options.defaultLocale ?? file.defaultLocale ?? "en";
  const locales = options.locales ?? file.locales ?? [];
  const env: Record<string, string> = {
    NEXT_PUBLIC_LOQUA_DEFAULT_LOCALE: defaultLocale,
    NEXT_PUBLIC_LOQUA_LOCALES: locales.join(","),
    NEXT_PUBLIC_LOQUA_LOCALE_PREFIX: options.localePrefix ?? "as-needed",
  };
  if (projectId) env.NEXT_PUBLIC_LOQUA_PROJECT_ID = projectId;
  if (baseUrl) env.NEXT_PUBLIC_LOQUA_BASE_URL = baseUrl;
  return env;
}

function apply(config: NextConfigObject, options: WithLoquaOptions): NextConfigObject {
  const env = loquaEnv(options);

  // Server-only settings go to this process's environment, never into `env` (which Next inlines
  // into browser bundles).
  for (const [key, value] of Object.entries(env)) process.env[key] ??= value;
  const dictionary = options.dictionary ?? readLoquaConfig(options.configPath).dictionary;
  if (dictionary) {
    const path = isAbsolute(dictionary) ? dictionary : resolve(process.cwd(), dictionary);
    if (existsSync(path)) process.env.LOQUA_DICTIONARY_PATH ??= path;
  }

  const existing = config.env ?? {};
  for (const [key, value] of Object.entries(existing)) {
    if (key === "LOQUA_API_KEY" || (typeof value === "string" && SECRET_PATTERN.test(value))) {
      throw new Error(
        `[loqua] next.config "env.${key}" would inline a Loqua API key into browser bundles. ` +
          "Remove it: set LOQUA_API_KEY as a real server environment variable instead.",
      );
    }
  }
  return { ...config, env: { ...env, ...existing } };
}

/**
 * Wrap your Next.js config:
 *
 *     // next.config.mjs
 *     import { withLoqua } from "@loqua/react/next/config";
 *     export default withLoqua({ reactStrictMode: true });
 *
 * Reads `loqua.config.json` and exposes `projectId`, `locales`, `defaultLocale` (and `baseUrl`)
 * to the app as `NEXT_PUBLIC_LOQUA_*` variables. `LOQUA_API_KEY` is never forwarded.
 */
export function withLoqua<C extends object | ((phase: string, context: any) => any)>(
  nextConfig?: C,
  options: WithLoquaOptions = {},
): C {
  if (typeof nextConfig === "function") {
    const fn = nextConfig as unknown as NextConfigFunction;
    const wrapped: NextConfigFunction = async (phase, context) => apply((await fn(phase, context)) ?? {}, options);
    return wrapped as unknown as C;
  }
  return apply((nextConfig ?? {}) as NextConfigObject, options) as unknown as C;
}
