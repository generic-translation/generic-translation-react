# Deviations from SPEC.md

Nothing here contradicts the spec's wire format or hashing. These are choices where the spec is
silent, plus additive API. The exact JSX → `JsxNode` mapping is in README.md, "Serialization".

## Serialization clarifications (the CLI must match these)

1. **Only string literals are text.** `{5}` (number literal), arrays, objects, functions and any
   other non-literal expression inside `<T>` — at any depth, not only directly inside `<T>` — make
   the `<T>` unserializable: dev console error, children rendered untranslated.
2. **Var/Num/Currency/DateTime accept a `value` prop** as an alternative to children. Their
   children are never part of the message. `Currency` without `currency` uses `"USD"`.
3. **Branch keys** are all props except `branch`, `name`, `children`, `other`, `key`, `ref`, in
   written order. The fallback is the children, or the `other` prop when there are no children.
4. **Plural `other`** is the `other` prop, else the children, else `[]` (`other {}`).
5. **Fragments with a `key`** are ordinary elements (tags); without a key they are transparent,
   including `<Fragment>` / `<React.Fragment>`.
6. **Runtime-only check:** two variables that end up with the same name but different runtime
   values (e.g. two unnamed `<Plural>`s, both `n`, with different counts) make the `<T>`
   unserializable at runtime (it cannot be rendered correctly). The CLI cannot see values, so it
   will still extract such a message; give each a `name`.

## Behaviour

7. An empty `<Var>` (value `undefined`) renders nothing instead of the core's literal `{name}`.
8. A standalone `<Plural>` (outside `<T>`) picks its branch with the *default locale's* plural
   rules, because its content is source-language text.
9. Translations are validated with `messagesCompatible` against the source message; incompatible
   or unparsable ones fall back to source (logged once in development).
10. `LoquaProvider.defaultLocale` is optional (defaults to `"en"`). The default locale is always
    added to `locales`.
11. `devApiKey` translation calls `translateMany` (core) in batches of ≤ 50 with a 50 ms debounce;
    in production the key is ignored and a console error is logged.

## Next.js

12. Additional lean entry points `@loqua/react/next/config` (`withLoqua`, no React) and
    `@loqua/react/next/middleware` (`createLoquaMiddleware`, edge-safe). `@loqua/react/next`
    re-exports both, plus everything from `@loqua/react/server`.
13. `withLoqua` exposes `NEXT_PUBLIC_LOQUA_PROJECT_ID`, `NEXT_PUBLIC_LOQUA_DEFAULT_LOCALE`,
    `NEXT_PUBLIC_LOQUA_LOCALES`, `NEXT_PUBLIC_LOQUA_BASE_URL`, `NEXT_PUBLIC_LOQUA_LOCALE_PREFIX`; it
    sets `LOQUA_DICTIONARY_PATH` for the server process only and throws if the user's `env` would
    inline `LOQUA_API_KEY` or an `lq-api-…` value.
14. The middleware forwards the locale in an `x-loqua-locale` request header (read by
    `getLocale()`), sets the `loqua-locale` cookie, and by default rewrites un-prefixed URLs to
    `/{locale}/…` for an `app/[locale]` segment (`localeSegment: false` disables the rewrite).
    With `localePrefix: "never"`, a prefixed URL is redirected to the bare URL and the cookie set.

## Additive exports

- `@loqua/react`: `useLoquaContext`, `LoquaContext`, `serializeChildren`, `localizePath`, types.
- `@loqua/react/server`: `configureLoqua`, `getLoquaConfig`, `getTranslations`, `getRequestLocale`,
  `loadDictionary`, `registerLocaleResolver`; `tx()` also supports `dataFormat: "STRING"`.
- `@loqua/react/next`: `loquaEnv`, `readLoquaConfig`, `localizePath`, `LocaleSelector`.

## Tooling

`pnpm-workspace.yaml` (here and in `examples/vite-app`) only carries `allowBuilds` settings that
pnpm 12 requires; it does not define a workspace.
