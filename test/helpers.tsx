import type { ReactNode } from "react";
import { hashSourceSync } from "@generic-translation/core";
import { serializeChildren } from "@generic-translation/react";

/** Build a translation map from `[sourceJsxOrIcuString, translation, context?]` rows. */
export function translations(...rows: [ReactNode, string, string?][]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const [source, translation, context] of rows) {
    const serialized = serializeChildren(source, context);
    if (!serialized) throw new Error("source is not serializable");
    map[serialized.hash] = translation;
  }
  return map;
}

/** Hash of a `t()` / dictionary ICU string. */
export function h(source: string, context?: string): string {
  return hashSourceSync(context ? { source, context } : { source });
}
