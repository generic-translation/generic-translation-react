import { createElement, Fragment, type ReactElement, type ReactNode } from "react";
import {
  formatCurrency,
  formatDateTime,
  formatNum,
  formatRelativeTime,
  formatRelativeTimeFromDate,
} from "@generic-translation/core";
import { mark } from "./markers";
import { PLURAL_KEYS } from "./jsx";

export interface LocaleInfo {
  locale: string;
  defaultLocale: string;
}

export interface VarProps {
  /** Variable name used in the message (`{name}`). Auto-assigned (`v0`, `v1`, …) when omitted. */
  name?: string;
  /** The dynamic content. May also be passed as `value`. */
  children?: ReactNode;
  value?: ReactNode;
}

export interface NumProps {
  name?: string;
  /** The number to format. May also be passed as `value`. */
  children?: number | string | bigint;
  value?: number | string | bigint;
  /** Extra `Intl.NumberFormat` options. */
  options?: Intl.NumberFormatOptions;
  /** Override the locale(s) used when rendered standalone. */
  locales?: string | string[];
}

export interface CurrencyProps extends NumProps {
  /** ISO 4217 currency code. Must be a string literal for the CLI to pick it up. Defaults to `"USD"`. */
  currency?: string;
}

export interface DateTimeProps {
  name?: string;
  children?: Date | number | string;
  value?: Date | number | string;
  /** `Intl.DateTimeFormat` options. Defaults to `{ dateStyle: "medium" }`. */
  options?: Intl.DateTimeFormatOptions;
  locales?: string | string[];
}

export interface RelativeTimeProps {
  /** Either a date to compare with `now`… */
  date?: Date | number | string;
  /** …or an explicit amount plus `unit` (e.g. `value={-3} unit="day"`). */
  value?: number;
  unit?: Intl.RelativeTimeFormatUnit;
  /** Reference point for `date`. Pass it explicitly to keep server and client output identical. */
  now?: Date;
  options?: Intl.RelativeTimeFormatOptions;
  locales?: string | string[];
}

export interface PluralProps {
  /** The number that selects the branch. */
  n: number;
  name?: string;
  zero?: ReactNode;
  one?: ReactNode;
  two?: ReactNode;
  few?: ReactNode;
  many?: ReactNode;
  other?: ReactNode;
  /** Used as the `other` branch when no `other` prop is given. */
  children?: ReactNode;
}

export interface BranchProps {
  /** The value that selects the branch. */
  branch: string | number | boolean | null | undefined;
  name?: string;
  /** Fallback (`other`) content. */
  children?: ReactNode;
  /** Every other prop is a branch: `<Branch branch={role} admin={…} guest={…}>fallback</Branch>`. */
  [key: string]: ReactNode;
}

function withLocales(locales: string | string[] | undefined, info: LocaleInfo): string[] {
  const own = locales === undefined ? [] : Array.isArray(locales) ? locales : [locales];
  return [...own, info.locale, info.defaultLocale];
}

function pick<T>(value: T | undefined, children: T | undefined): T | undefined {
  return value !== undefined ? value : children;
}

function text(node: string): ReactElement {
  return createElement(Fragment, null, node);
}

/** Choose the branch a standalone `<Plural>` shows (same rules as ICU `plural` with `=0` for `zero`). */
export function selectPlural(props: PluralProps, locale: string): ReactNode {
  const fallback = props.other !== undefined ? props.other : props.children;
  const n = Number(props.n);
  if (Number.isNaN(n)) return fallback;
  if (n === 0 && props.zero !== undefined) return props.zero;
  let category = "other";
  try {
    category = new Intl.PluralRules(locale).select(n);
  } catch {
    // unknown locale: keep "other"
  }
  if (category !== "zero" && (PLURAL_KEYS as readonly string[]).includes(category)) {
    const branch = (props as unknown as Record<string, ReactNode>)[category];
    if (branch !== undefined) return branch;
  }
  return fallback;
}

export function selectBranch(props: BranchProps): ReactNode {
  const key = props.branch === undefined || props.branch === null ? "" : String(props.branch);
  const reserved = key === "branch" || key === "name" || key === "children" || key === "other";
  if (key && !reserved && Object.prototype.hasOwnProperty.call(props, key) && props[key] !== undefined) {
    return props[key];
  }
  return props.children !== undefined ? props.children : props.other;
}

/**
 * Build the variable/formatting components around a way of reading the active locale
 * (a context hook on the client, the request store on the server).
 *
 * Inside `<T>` these components are never rendered: `<T>` reads their props and renders the
 * translated message itself. The implementations below are what you get when they are used
 * standalone, or when `<T>` has to fall back to rendering its children untouched.
 */
export function createComponents(useLocaleInfo: () => LocaleInfo) {
  function Var(props: VarProps): ReactElement {
    return createElement(Fragment, null, pick(props.value, props.children));
  }

  function Num(props: NumProps): ReactElement | null {
    const info = useLocaleInfo();
    const value = pick(props.value, props.children);
    if (value === undefined || value === null) return null;
    return text(formatNum(Number(value), { ...props.options, locales: withLocales(props.locales, info) }));
  }

  function Currency(props: CurrencyProps): ReactElement | null {
    const info = useLocaleInfo();
    const value = pick(props.value, props.children);
    if (value === undefined || value === null) return null;
    return text(
      formatCurrency(Number(value), props.currency || "USD", {
        ...props.options,
        locales: withLocales(props.locales, info),
      }),
    );
  }

  function DateTime(props: DateTimeProps): ReactElement | null {
    const info = useLocaleInfo();
    const value = pick(props.value, props.children);
    if (value === undefined || value === null) return null;
    const options = props.options ?? { dateStyle: "medium" as const };
    return text(formatDateTime(value, { ...options, locales: withLocales(props.locales, info) }));
  }

  function RelativeTime(props: RelativeTimeProps): ReactElement | null {
    const info = useLocaleInfo();
    const locales = withLocales(props.locales, info);
    if (props.date !== undefined && props.date !== null) {
      const date = props.date instanceof Date ? props.date : new Date(props.date);
      return text(formatRelativeTimeFromDate(date, { ...props.options, locales, now: props.now }));
    }
    if (typeof props.value === "number") {
      return text(formatRelativeTime(props.value, props.unit ?? "second", { ...props.options, locales }));
    }
    return null;
  }

  function Plural(props: PluralProps): ReactElement {
    // Standalone, the branches hold source-language content, so source-language plural rules apply.
    const info = useLocaleInfo();
    return createElement(Fragment, null, selectPlural(props, info.defaultLocale));
  }

  function Branch(props: BranchProps): ReactElement {
    return createElement(Fragment, null, selectBranch(props));
  }

  return {
    Var: mark(Var, "var", "Var"),
    Num: mark(Num, "num", "Num"),
    Currency: mark(Currency, "currency", "Currency"),
    DateTime: mark(DateTime, "datetime", "DateTime"),
    RelativeTime: Object.assign(RelativeTime, { displayName: "RelativeTime" }),
    Plural: mark(Plural, "plural", "Plural"),
    Branch: mark(Branch, "branch", "Branch"),
  };
}
