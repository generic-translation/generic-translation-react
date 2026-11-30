import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, resolve } from "node:path";
import type { LocalePrefix } from "./internal/routing";

export interface WithGenericTranslationOptions {
  /** Path to the config file. Default: `generic-translation.config.json` in the working directory. */
  configPath?: string;
  /** Override values from the config file. */
  projectId?: string;
  baseUrl?: string;
  defaultLocale?: string;
  locales?: string[];
  /** Path of the dictionary file (default: the config's `dictionary`). */
  dictionary?: string;
  /** Must match the `localePrefix` given to `createGenericTranslationMiddleware`. Default `"as-needed"`. */
  localePrefix?: LocalePrefix;
}

export interface GenericTranslationFileConfig {
  projectId?: string;
  baseUrl?: string;
  defaultLocale?: string;
  locales?: string[];
  dictionary?: string;
  [key: string]: unknown;
}

type NextConfigObject = Record<string, unknown> & { env?: Record<string, string | undefined> };
type NextConfigFunction = (phase: string, context: unknown) => NextConfigObject | Promise<NextConfigObject>;

/** Read `generic-translation.config.json` (returns `{}` when it does not exist). Throws on invalid JSON. */
export function readGenericTranslationConfig(configPath?: string): GenericTranslationFileConfig {
  const file = resolve(process.cwd(), configPath ?? "generic-translation.config.json");
  if (!existsSync(file)) return {};
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as GenericTranslationFileConfig) : {};
  } catch (error) {
    throw new Error(`[generic-translation] could not parse ${file}: ${(error as Error).message}`);
  }
}

const SECRET_PATTERN = /^(?:gt|lq)-api-/;

/** The public (browser-safe) environment Generic Translation needs. Never contains an API key. */
export function genericTranslationEnv(options: WithGenericTranslationOptions = {}): Record<string, string> {
  const file = readGenericTranslationConfig(options.configPath);
  const projectId = options.projectId ?? file.projectId ?? process.env.GENERIC_TRANSLATION_PROJECT_ID;
  const baseUrl = options.baseUrl ?? file.baseUrl ?? process.env.GENERIC_TRANSLATION_API_URL;
  const defaultLocale = options.defaultLocale ?? file.defaultLocale ?? "en";
  const locales = options.locales ?? file.locales ?? [];
  const env: Record<string, string> = {
    NEXT_PUBLIC_GENERIC_TRANSLATION_DEFAULT_LOCALE: defaultLocale,
    NEXT_PUBLIC_GENERIC_TRANSLATION_LOCALES: locales.join(","),
    NEXT_PUBLIC_GENERIC_TRANSLATION_LOCALE_PREFIX: options.localePrefix ?? "as-needed",
  };
  if (projectId) env.NEXT_PUBLIC_GENERIC_TRANSLATION_PROJECT_ID = projectId;
  if (baseUrl) env.NEXT_PUBLIC_GENERIC_TRANSLATION_BASE_URL = baseUrl;
  return env;
}

function apply(config: NextConfigObject, options: WithGenericTranslationOptions): NextConfigObject {
  const env = genericTranslationEnv(options);

  // Server-only settings go to this process's environment, never into `env` (which Next inlines
  // into browser bundles).
  for (const [key, value] of Object.entries(env)) process.env[key] ??= value;
  const dictionary = options.dictionary ?? readGenericTranslationConfig(options.configPath).dictionary;
  if (dictionary) {
    const path = isAbsolute(dictionary) ? dictionary : resolve(process.cwd(), dictionary);
    if (existsSync(path)) process.env.GENERIC_TRANSLATION_DICTIONARY_PATH ??= path;
  }

  const existing = config.env ?? {};
  for (const [key, value] of Object.entries(existing)) {
    if (key === "GENERIC_TRANSLATION_API_KEY" || (typeof value === "string" && SECRET_PATTERN.test(value))) {
      throw new Error(
        `[generic-translation] next.config "env.${key}" would inline a Generic Translation API key into browser bundles. ` +
          "Remove it: set GENERIC_TRANSLATION_API_KEY as a real server environment variable instead.",
      );
    }
  }
  return { ...config, env: { ...env, ...existing } };
}

/**
 * Wrap your Next.js config:
 *
 *     // next.config.mjs
 *     import { withGenericTranslation } from "@generic-translation/react/next/config";
 *     export default withGenericTranslation({ reactStrictMode: true });
 *
 * Reads `generic-translation.config.json` and exposes `projectId`, `locales`, `defaultLocale` (and `baseUrl`)
 * to the app as `NEXT_PUBLIC_GENERIC_TRANSLATION_*` variables. `GENERIC_TRANSLATION_API_KEY` is never forwarded.
 */
export function withGenericTranslation<C extends object | ((phase: string, context: any) => any)>(
  nextConfig?: C,
  options: WithGenericTranslationOptions = {},
): C {
  if (typeof nextConfig === "function") {
    const fn = nextConfig as unknown as NextConfigFunction;
    const wrapped: NextConfigFunction = async (phase, context) => apply((await fn(phase, context)) ?? {}, options);
    return wrapped as unknown as C;
  }
  return apply((nextConfig ?? {}) as NextConfigObject, options) as unknown as C;
}
