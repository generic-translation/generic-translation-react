# @loqua/react

> **Not on npm yet.** The `@loqua/*` packages are built and verified for publishing but have not been published to the npm registry yet, so the `npm install` / `npx @loqua/cli` commands below will not work until they are. The command-line tool is the `@loqua/cli` package (the unscoped name `loqua` is taken on npm by an unrelated project); once installed it provides a `loqua` binary. Until release, clone [JacobFV/loqua](https://github.com/JacobFV/loqua) with `--recurse-submodules`, run `pnpm run bootstrap`, and link the packages (for example `pnpm add link:/path/to/loqua/packages/react`) or run the CLI with `node /path/to/loqua/packages/cli/dist/cli.js`.

React and Next.js bindings for [Loqua](https://loqua-web.jacobfv123.workers.dev): translate JSX
with `<T>`, ICU strings with `useLoqua()`, dictionary entries with `useDictionary()`, and format
numbers, currencies and dates in the visitor's locale.

```bash
pnpm add @loqua/react @loqua/core
```

Peer dependencies: `react >= 18` (and `react-dom`), optionally `next >= 14`.

| Entry point                    | Use it in                                                                 |
|--------------------------------|---------------------------------------------------------------------------|
| `@loqua/react`                 | Client components / any React app (Vite, CRA, Remix, Next client comps)    |
| `@loqua/react/server`          | React Server Components and other server code (framework-agnostic)         |
| `@loqua/react/next`            | Next.js App Router: everything from `/server` plus Next integration        |
| `@loqua/react/next/config`     | `next.config.*` only (`withLoqua`) — no React imports                      |
| `@loqua/react/next/middleware` | `middleware.ts` only (`createLoquaMiddleware`) — edge-safe                 |

## Quick start (any React app)

```tsx
import { LoquaProvider, T, Var, Num, Plural, LocaleSelector, useLoqua } from "@loqua/react";

createRoot(root).render(
  <LoquaProvider
    defaultLocale="en"
    locales={["es", "fr", "ja"]}
    loadTranslations={(locale) => fetch(`/_loqua/${locale}.json`).then((r) => r.json())}
  >
    <App />
  </LoquaProvider>,
);

function App({ user, count }) {
  const t = useLoqua();
  return (
    <>
      <LocaleSelector />
      <T>
        Hello <b><Var name="user">{user.name}</Var></b>!{" "}
        <Plural n={count} one={<>You have one message.</>}>
          You have <Num>{count}</Num> messages.
        </Plural>
      </T>
      <input placeholder={t("Search {n, plural, one {# item} other {# items}}", { n: count })} />
    </>
  );
}
```

Run `npx @loqua/cli translate` (the Loqua CLI) to extract every `<T>`, `t("…")` and dictionary entry and to
write `public/_loqua/{locale}.json`, or publish to the Loqua CDN and pass `projectId` instead of
`loadTranslations`.

## Serialization

This section is the normative description of how `<T>` children become a message. The Loqua CLI
derives the same `JsxNode` tree statically from source code, and both call `serializeJsx()` from
`@loqua/core`, so runtime and build time produce byte-identical messages and hashes.

### Pipeline

1. Map the children of `<T>` to a `JsxNode[]` (rules below).
2. `const { message } = serializeJsx(nodes)` (from `@loqua/core`).
3. `hash = hashSourceSync({ source: message, context })` — `context` is the `context` prop of
   `<T>` (omitted when absent or `""`). `id` is never part of the hash. `dataFormat` is `"ICU"`.
4. Look up `translations[hash]`. If missing, the active locale needs no translation (same
   language as `defaultLocale`), or the translation is invalid / not `messagesCompatible` with
   the source, render the source message instead.

### JSX → `JsxNode` mapping

"Children" below always means the children *as written in JSX*; a children list is mapped item by
item and the results concatenated.

| JSX child                                                                 | `JsxNode`                                                                                       |
|---------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------|
| JSXText                                                                   | `{ type: "text", value: cleanJsxText(raw) }` after decoding HTML entities (Babel semantics). Text that cleans to `""` is dropped. |
| `{"lit"}`, `{'lit'}`, `` {`lit`} `` (no substitutions)                     | `{ type: "text", value: "lit" }` — the literal value, **not** whitespace-cleaned (`{" "}` is a space). |
| `{null}`, `{undefined}`, `{true}`, `{false}`, `{/* comment */}`            | nothing                                                                                         |
| `<>…</>`, `<Fragment>…</Fragment>`, `<React.Fragment>…</React.Fragment>` **without** `key` | transparent: its children are mapped in place                                     |
| `<Var name?>…</Var>`                                                       | `{ type: "var", kind: "var", name? }`                                                           |
| `<Num name?>…</Num>`                                                       | `{ type: "var", kind: "num", name? }`                                                           |
| `<Currency name? currency="EUR">…</Currency>`                              | `{ type: "var", kind: "currency", name?, currency }` — `currency` defaults to `"USD"`           |
| `<DateTime name?>…</DateTime>`                                             | `{ type: "var", kind: "datetime", name? }`                                                      |
| `<Plural n={…} name? zero? one? two? few? many? other?>children</Plural>`  | `{ type: "plural", name?, branches }` (see below)                                               |
| `<Branch branch={…} name? key1={…} key2={…}>children</Branch>`             | `{ type: "branch", name?, branches, fallback }` (see below)                                     |
| any other element: intrinsic (`<b>`, `<a href>`, `<br/>`), any component (including `<RelativeTime>`, `<LocaleSelector>`, a nested `<T>`), a fragment **with** `key` | `{ type: "element", children: map(children) }` — self-closing or all-empty children give `children: []` (serialized `<N/>`) |
| any other `{expression}` (identifiers, calls, numbers like `{5}`, arrays, `.map(...)`, template literals with `${}`) | **error**: wrap it in `<Var>` / `<Num>` / … The runtime logs a dev console error and renders the children untranslated; the CLI reports it and skips the `<T>`. |

Details:

- **Names.** `name` is emitted only when it is a non-empty string literal. Otherwise it is left
  out and `serializeJsx` assigns `v0`, `v1`, … (for `var`), `n` (for `plural`) or `branch` (for
  `branch`). The CLI must treat a non-literal `name={…}` as an error.
- **Var/Num/Currency/DateTime children are never mapped.** Their children (or `value` prop) are
  the runtime value; only `name` and (for `Currency`) the string-literal `currency` prop matter.
  `options` / `locales` props do not change the message.
- **`<Plural>`.** For each of `zero`, `one`, `two`, `few`, `many` whose prop is present, that prop's
  value is mapped as a children list: a JSX element/fragment value is mapped like a child
  (a fragment is transparent), a string attribute (`one="item"`) or string-literal expression
  becomes a text node (attribute strings are not whitespace-cleaned; entities are decoded).
  `branches.other` is the `other` prop if present, otherwise the element's children (so
  `<Plural n={c} one="one item" />` has `other: []`). The `n` prop never appears in the tree.
- **`<Branch>`.** Every attribute except `branch`, `name`, `children`, `other`, `key` and `ref`
  is a branch, in the order written; each value is mapped like a Plural branch. `fallback` is
  the element's children when it has any, otherwise the `other` prop, otherwise `[]`. Spread
  attributes (`{...props}`) on `Branch`/`Plural` are an error for the CLI.
- **Recognising Loqua components.** The CLI recognises `Var`, `Num`, `Currency`, `DateTime`,
  `Plural`, `Branch` (and `T`) by their import from `@loqua/react`, `@loqua/react/server` or
  `@loqua/react/next`, following local renames (`import { Var as V }`) and namespace imports
  (`<L.Var>`). The runtime recognises them by a static marker, whichever entry point they came from.
- **Order.** Tag numbers (`<0>`, `<1>`, …) are assigned depth-first, parent before children, in
  *emission order*; auto names (`v0`, `v1`, …) share one counter in the same order. Emission order
  is document order except that a `<Plural>`'s branches are visited `zero, one, two, few, many,
  other` (regardless of the order the props were written) and a `<Branch>`'s keys in written order
  followed by the fallback. This is exactly the order `serializeJsx` writes.

### Example

```tsx
<T context="inbox">
  Hi <b><Var name="user">{name}</Var></b>,{" "}
  <Plural n={count} one={<>one <i>new</i> message</>}>
    <Num>{count}</Num> new messages
  </Plural>{" "}
  <Branch branch={plan} pro={<>Thanks for being <a href="/pro">Pro</a>!</>}>
    <a href="/upgrade">Upgrade</a>
  </Branch>
</T>
```

serializes to (note that a line break between JSX children disappears, hence the `{" "}`)

```
Hi <0>{user}</0>, {n, plural, one {one <1>new</1> message} other {{v0, number} new messages}} {branch, select, pro {Thanks for being <2>Pro</2>!} other {<3>Upgrade</3>}}
```

### Rendering

The (translated or source) message is rendered with `renderMessage` from `@loqua/core`:

- tag `<N>` → the N-th original element, `cloneElement`-ed with the translated children (an element
  that had no children keeps its own props/children);
- `{name}` of a `<Var>` → its raw React node;
- `{name, number}` / `::currency/…` / `{name, date, …}` → formatted with `Intl` in the current
  locale (falling back to `defaultLocale`); when `<Num>`/`<Currency>`/`<DateTime>` carry an
  `options` prop, the value is pre-formatted with those options instead;
- `plural` / `select` pick the branch from the `n` / `branch` values using the target locale's
  plural rules.

Translators may reorder tags and variables freely; they must keep the same set of variable names
and tag numbers (`messagesCompatible`), or the source is shown.

## Client API (`@loqua/react`)

### `<LoquaProvider>`

| Prop | Type | Description |
|------|------|-------------|
| `locale` | `string?` | Locale to render. Give it (with `translations`) when server-rendering so hydration matches. Without it the provider starts in `defaultLocale` and, after mount, switches to the saved (`loqua-locale` cookie, then `localStorage`) or browser language. |
| `defaultLocale` | `string` | Locale your source is written in (default `"en"`). |
| `locales` | `string[]` | Target locales (the default locale is added automatically). |
| `translations` | `Record<hash, string>?` | Initial translation map for `locale`. |
| `loadTranslations` | `(locale) => Promise<Record<string,string>>` | Loads a locale's map on switch. |
| `projectId` / `baseUrl` | `string?` | Without `loadTranslations`, maps come from the Loqua CDN (`fetchCdn`). |
| `devApiKey` | `string?` | **Development only.** Missing strings are batched (50 ms debounce, ≤ 50 per request) and translated on demand through `POST /v1/projects/:id/translate`. Ignored, with a loud console error, when `NODE_ENV === "production"`. |
| `dictionary` | nested JSON | Source dictionary for `useDictionary()`. |
| `onLocaleChange` | `(locale) => void` | Called after a switch is applied. |
| `detectLocale` | `boolean` | Default `true` (only when `locale` is not given). |
| `updateHtmlAttributes` | `boolean` | Keep `<html lang dir>` in sync (default `true`). |
| `localeNavigation` | `{ localePrefix }` | For URL-routed apps: switching sets the cookie and navigates to the localized URL. The Next.js provider sets it for you. |

Switching (`setLocale`) persists the choice in the `loqua-locale` cookie and `localStorage`,
loads the new map first, then re-renders (no flash of source text).

### `<T context? id?>`

Translates its children as one message (see [Serialization](#serialization)). Outside a
provider, or with no translation, it renders the source.

### Variables and formatting

- `<Var name? value?>node</Var>` — any dynamic content, inserted untouched.
- `<Num name? options? locales?>{n}</Num>` — `Intl.NumberFormat`.
- `<Currency name? currency="EUR" options?>{n}</Currency>`.
- `<DateTime name? options?>{date}</DateTime>` — medium date by default.
- `<RelativeTime date={d} now={now} />` or `<RelativeTime value={-3} unit="day" />` — standalone only (inside `<T>` it is an opaque element).
- `<Plural n={n} zero? one? two? few? many? other?>other</Plural>` and
  `<Branch branch={key} {...branches}>fallback</Branch>` — inside `<T>` they become ICU
  `plural`/`select`; standalone they pick a branch (source-language plural rules).

All formatting components work standalone too, formatting in the current locale.

### Hooks

| Hook | Returns |
|------|---------|
| `useLoqua()` | `t(message, values?)` — `message` is an ICU string literal; `values.$context` disambiguates (part of the hash), `$id` is metadata. Falls back to the formatted source. |
| `useDictionary()` | `d(id, values?)` — `id` is a dot path into the provider's dictionary. Leaves are `"message"` or `["message", { "context": "…" }]`. Unknown ids return the id. |
| `useLocale()` | Current locale. |
| `useSetLocale()` | `(locale) => Promise<void>`. |
| `useLocales()` | All locales, default first. |
| `useLocaleProperties(locale?)` | `LocaleProperties` from core (names in the current locale). |
| `useLocaleDirection(locale?)` | `"ltr"` / `"rtl"`. |
| `useLoquaContext()` | Raw context (`locale`, `translations`, `isLoading`, …). |

### `<LocaleSelector>`

A `<select>` listing `locales` in their own language (`names` overrides labels, `showEmoji`
prefixes flags, `onChange(locale)` is called after a switch). All other `<select>` props pass through.

### Misc

`serializeChildren(children, context?)` → `{ message, hash } | null` (handy for tests and for
cross-checking the CLI), `localizePath(pathname, locale, { locales, defaultLocale, localePrefix })`.

## Server API (`@loqua/react/server`)

RSC-safe (no client hooks). Translation maps are loaded per locale from, in order:
`configureLoqua({ loadTranslations })`, `public/_loqua/{locale}.json` (`translationsDir`,
relative to `process.cwd()` unless absolute), then the CDN when `projectId` is set. Loads are cached (60 s; 0 in development)
and never throw.

| Export | Description |
|--------|-------------|
| `T` | `async` Server Component version of `<T>` (props `context`, `id`, `locale?`). |
| `Var`, `Num`, `Currency`, `DateTime`, `RelativeTime`, `Plural`, `Branch` | Server implementations (same props). |
| `getLoqua(locale?)` | `Promise<t>` — same `t()` as `useLoqua()`. |
| `getDictionary(locale?)` | `Promise<d>`. Dictionary from `configureLoqua({ dictionary })` or the JSON file at `LOQUA_DICTIONARY_PATH`. |
| `getLocale()` | Request locale: `setRequestLocale()` value → registered resolver (Next: middleware header, then cookie) → `defaultLocale`. |
| `setRequestLocale(locale)` | Pin the locale for the current request (request-scoped via React `cache`). |
| `getRequestLocale()` | Synchronous variant of `getLocale()` without the resolver. |
| `getTranslations(locale?)` | The translation map. |
| `tx(content, { locale?, context?, dataFormat?, values? })` | Runtime translation through the API with `LOQUA_API_KEY` (published map consulted first; cached; falls back to source). |
| `Tx` | Like `<T>`, but translates missing messages on demand via the API while rendering. |
| `configureLoqua(config)` | `projectId`, `apiKey`, `baseUrl`, `defaultLocale`, `locales`, `loadTranslations`, `translationsDir`, `dictionary`, `cacheTtlMs`. Unset values come from env: `LOQUA_PROJECT_ID`, `LOQUA_API_KEY`, `LOQUA_API_URL`, `LOQUA_DEFAULT_LOCALE`, `LOQUA_LOCALES` (and the `NEXT_PUBLIC_LOQUA_*` variables set by `withLoqua`). |
| `getLoquaConfig()`, `loadDictionary()`, `registerLocaleResolver(fn)` | Lower-level helpers. |

## Next.js (`@loqua/react/next`)

```js
// next.config.mjs
import { withLoqua } from "@loqua/react/next/config";
export default withLoqua({ reactStrictMode: true }, { localePrefix: "as-needed" });
```

`withLoqua(nextConfig, opts?)` reads `loqua.config.json` (or `opts.configPath`) and exposes
`NEXT_PUBLIC_LOQUA_PROJECT_ID`, `NEXT_PUBLIC_LOQUA_DEFAULT_LOCALE`, `NEXT_PUBLIC_LOQUA_LOCALES`,
`NEXT_PUBLIC_LOQUA_BASE_URL` and `NEXT_PUBLIC_LOQUA_LOCALE_PREFIX` via `env`. It sets
`LOQUA_DICTIONARY_PATH` for the server process only. It **never** forwards `LOQUA_API_KEY`, and it
throws if your own `env` would inline it (or any `lq-api-…` value). Options override the file:
`projectId`, `baseUrl`, `defaultLocale`, `locales`, `dictionary`, `localePrefix`. Function configs
are supported.

```ts
// middleware.ts
import { createLoquaMiddleware } from "@loqua/react/next/middleware";
export default createLoquaMiddleware({ locales: ["es", "fr"], defaultLocale: "en", localePrefix: "as-needed" });
export const config = { matcher: ["/((?!api|_next|_loqua|.*\\..*).*)"] };
```

Locale resolution: URL prefix → `loqua-locale` cookie → `Accept-Language` → `defaultLocale`.

| `localePrefix` | `/about` | `/fr/about` | `/en/about` (default) |
|---|---|---|---|
| `"always"` | redirect to `/{detected}/about` | serve | serve |
| `"as-needed"` (default) | detected ≠ default: redirect `/{detected}/about`; else rewrite to `/en/about` | serve | redirect `/about` |
| `"never"` | rewrite to `/{detected}/about` | redirect `/about` (cookie set to `fr`) | redirect `/about` |

The chosen locale is set in the `loqua-locale` cookie and forwarded as the `x-loqua-locale`
request header. Options: `localeDetection` (default `true`), `localeSegment` (default `true`:
rewrite to `/{locale}/…` for an `app/[locale]` segment; `false` only sets header/cookie),
`ignore(pathname)`.

```tsx
// app/[locale]/layout.tsx
import { LoquaProvider, T, getLocale } from "@loqua/react/next";

export default async function Layout({ children, params }) {
  const { locale } = await params;
  return (
    <html lang={locale}>
      <body>
        <LoquaProvider locale={locale}>{children}</LoquaProvider>
      </body>
    </html>
  );
}
```

`@loqua/react/next` exports everything from `@loqua/react/server`, plus `getLocale()` (middleware
header → cookie → default), the server `LoquaProvider` (resolves the locale, loads the map from
`public/_loqua/{locale}.json` or the CDN and the dictionary, and renders the client provider with
`localeNavigation`), `LocaleSelector`, `withLoqua`, `loquaEnv`, `readLoquaConfig`,
`createLoquaMiddleware`, `localizePath`. In client components keep importing from `@loqua/react`.

## Fallbacks

- Missing translation, same-language locale, unparsable or incompatible translation → source.
- Children that cannot be serialized → dev console error, children rendered untranslated.
- Missing values render as the literal `{name}` placeholder (core behaviour); an empty `<Var>`
  renders nothing.
- Failed loads log a warning and render source content; nothing throws during render.

## SSR and hydration

Pass `locale` and `translations` to `LoquaProvider` on both server and client (the Next.js
provider does this for you). Locale detection and `<html lang dir>` updates only happen in effects,
so the server HTML and the first client render are identical.

## Development

```bash
pnpm install && pnpm build && pnpm test
pnpm example:build   # builds examples/vite-app
```

## License

MIT © Loqua contributors
