import { useContext, type ReactNode, type SelectHTMLAttributes } from "react";
import { getLocaleProperties } from "@generic-translation/core";
import { GenericTranslationContext } from "./context";
import { createComponents } from "./internal/components";
import { translateJsx } from "./internal/translate";
import { useTranslateEnv } from "./hooks";

const components = createComponents(() => {
  const { locale, defaultLocale } = useContext(GenericTranslationContext);
  return { locale, defaultLocale };
});

export const Var = components.Var;
export const Num = components.Num;
export const Currency = components.Currency;
export const DateTime = components.DateTime;
export const RelativeTime = components.RelativeTime;
export const Plural = components.Plural;
export const Branch = components.Branch;

export interface TProps {
  children?: ReactNode;
  /** Disambiguates identical source text; part of the hash. */
  context?: string;
  /** Human-friendly identifier shown in the dashboard. Not part of the hash. */
  id?: string;
}

/**
 * Translate a chunk of JSX. The children are serialized into one ICU message, looked up in the
 * current locale's translations by hash, and rendered back onto the original elements.
 */
export function T({ children, context }: TProps): ReactNode {
  const env = useTranslateEnv();
  return translateJsx(children, context, env);
}
T.displayName = "T";

export interface LocaleSelectorProps
  extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "value" | "onChange" | "children"> {
  /** Restrict or reorder the offered locales. Defaults to all provider locales. */
  locales?: string[];
  /** Override the label of individual locales. */
  names?: Record<string, string>;
  /** Prefix each option with the locale's flag emoji. */
  showEmoji?: boolean;
  /** Called after the user picks a locale (the switch itself is handled for you). */
  onChange?: (locale: string) => void;
}

/** A plain `<select>` that switches the locale. Each language is listed in its own name. */
export function LocaleSelector({ locales, names, showEmoji, onChange, ...rest }: LocaleSelectorProps): ReactNode {
  const ctx = useContext(GenericTranslationContext);
  const options = locales ?? ctx.locales;
  return (
    <select
      aria-label="Language"
      {...rest}
      value={ctx.locale}
      aria-busy={ctx.isLoading || undefined}
      onChange={(event) => {
        const next = event.target.value;
        void ctx.setLocale(next);
        onChange?.(next);
      }}
    >
      {options.map((locale) => {
        let label = names?.[locale];
        let emoji = "";
        if (label === undefined || showEmoji) {
          try {
            const properties = getLocaleProperties(locale, locale);
            label ??= properties.nativeName;
            emoji = properties.emoji;
          } catch {
            label ??= locale;
          }
        }
        return (
          <option key={locale} value={locale} lang={locale}>
            {showEmoji && emoji ? `${emoji} ${label}` : label}
          </option>
        );
      })}
    </select>
  );
}
