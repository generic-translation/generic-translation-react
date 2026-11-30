/**
 * Generic Translation's own components are recognised by a static marker rather than by identity,
 * so the client, server and Next entry points can each ship their own implementation
 * and `<T>` still understands all of them.
 */
export type GenericTranslationKind = "var" | "num" | "currency" | "datetime" | "plural" | "branch";

export const MARKER = "__generic_translation" as const;

const CLIENT_REFERENCE = Symbol.for("react.client.reference");

export function mark<C extends object>(component: C, kind: GenericTranslationKind, displayName: string): C {
  (component as Record<string, unknown>)[MARKER] = kind;
  (component as Record<string, unknown>).displayName = displayName;
  return component;
}

export function kindOf(type: unknown): GenericTranslationKind | undefined {
  if (typeof type !== "function") return undefined;
  const fn = type as unknown as Record<string | symbol, unknown>;
  // Client-reference proxies (a "use client" export seen from a server component) throw on
  // arbitrary property reads; they are opaque elements as far as serialization is concerned.
  if (fn.$$typeof === CLIENT_REFERENCE) return undefined;
  const kind = fn[MARKER];
  return typeof kind === "string" ? (kind as GenericTranslationKind) : undefined;
}

export function isClientReference(type: unknown): boolean {
  return typeof type === "function" && (type as unknown as Record<string, unknown>).$$typeof === CLIENT_REFERENCE;
}
