import { useState } from "react";
import {
  Branch,
  Currency,
  DateTime,
  LocaleSelector,
  Num,
  Plural,
  T,
  Var,
  useDictionary,
  useLocale,
  useLocaleProperties,
  useGenericTranslation,
} from "@generic-translation/react";

const deployedAt = new Date(Date.UTC(2026, 2, 14, 9, 30));

export function App() {
  const t = useGenericTranslation();
  const d = useDictionary();
  const locale = useLocale();
  const { nativeName } = useLocaleProperties();
  const [count, setCount] = useState(2);
  const [plan, setPlan] = useState<"free" | "pro">("free");
  const user = "Ada";

  return (
    <div className="page">
      <header>
        <nav>
          <a href="#home">{d("nav.home")}</a>
          <a href="#pricing">{d("nav.pricing")}</a>
        </nav>
        <label>
          {t("Language", { $context: "label of the language picker" })} <LocaleSelector showEmoji />
        </label>
      </header>

      <main>
        <h1>
          <T>
            Ship your app in <em>every</em> language
          </T>
        </h1>

        {/* Nested elements and a variable */}
        <p>
          <T>
            Welcome back, <strong><Var name="user">{user}</Var></strong>! Read the{" "}
            <a href="https://generic-translation.pages.dev">docs</a> to get started.
          </T>
        </p>

        {/* Plural with a formatted number */}
        <section>
          <p>
            <T>
              You have{" "}
              <Plural n={count} zero="no new messages" one={<b>one new message</b>}>
                <b><Num>{count}</Num></b> new messages
              </Plural>
              .
            </T>
          </p>
          <button onClick={() => setCount((value) => value + 1)}>{t("Add message")}</button>
          <button onClick={() => setCount((value) => Math.max(0, value - 1))}>{t("Remove message")}</button>
          <p>{t("{count, plural, one {# item} other {# items}} in your cart", { count: count * 1500 })}</p>
        </section>

        {/* Branch with a currency */}
        <section>
          <p>
            <T>
              <Branch branch={plan} pro={<>You are on the <b>Pro</b> plan.</>}>
                You are on the free plan. <a href="#upgrade">Upgrade</a> for{" "}
                <Currency currency="USD">{12}</Currency> a month.
              </Branch>
            </T>
          </p>
          <button onClick={() => setPlan((value) => (value === "free" ? "pro" : "free"))}>{t("Switch plan")}</button>
        </section>

        <p>
          <T>
            Last deployed on <DateTime name="date">{deployedAt}</DateTime>.
          </T>
        </p>
      </main>

      <footer>
        {d("footer.note", { language: nativeName })} <code>{locale}</code>
      </footer>
    </div>
  );
}
