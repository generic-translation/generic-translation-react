import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  Branch,
  Currency,
  DateTime,
  GenericTranslationProvider,
  Num,
  Plural,
  RelativeTime,
  T,
  Var,
  serializeChildren,
} from "@generic-translation/react";
import { translations } from "./helpers";

afterEach(cleanup);

function renderIn(locale: string, map: Record<string, string>, ui: React.ReactNode) {
  return render(
    <GenericTranslationProvider locale={locale} defaultLocale="en" locales={["fr", "es", "ja", "ru", "ar", "de"]} translations={map}>
      <div data-testid="root">{ui}</div>
    </GenericTranslationProvider>,
  );
}

describe("<T> rendering", () => {
  it("renders source content untouched in the default locale", () => {
    const { getByTestId } = renderIn(
      "en",
      {},
      <T>
        Hello <b className="x">world</b>!
      </T>,
    );
    expect(getByTestId("root").innerHTML).toBe('Hello <b class="x">world</b>!');
  });

  it("renders a translation onto the original elements", () => {
    const source = (
      <>
        Hello <b className="x">world</b>!
      </>
    );
    const { getByTestId } = renderIn("fr", translations([source, "Bonjour <0>le monde</0> !"]), <T>{source}</T>);
    expect(getByTestId("root").innerHTML).toBe('Bonjour <b class="x">le monde</b> !');
  });

  it("supports translations that reorder tags and variables", () => {
    const source = (name: string) => (
      <>
        Hello <b><Var>{name}</Var></b>, read the <a href="/docs">docs</a> or <i>ask <Var>{<code>us</code>}</Var></i>.
      </>
    );
    expect(serializeChildren(source("x"))?.message).toBe(
      "Hello <0>{v0}</0>, read the <1>docs</1> or <2>ask {v1}</2>.",
    );
    const map = translations([source("x"), "<2>{v1} fragen</2> oder <1>Doku</1> lesen, <0>{v0}</0>!"]);
    const { getByTestId } = renderIn("de", map, <T>{source("Ada")}</T>);
    expect(getByTestId("root").innerHTML).toBe(
      '<i><code>us</code> fragen</i> oder <a href="/docs">Doku</a> lesen, <b>Ada</b>!',
    );
  });

  it("re-nests tags when the translation changes nesting", () => {
    const source = (
      <>
        <b>bold</b> and <i>italic</i>
      </>
    );
    const { getByTestId } = renderIn("fr", translations([source, "<1>italique <0>gras</0></1>"]), <T>{source}</T>);
    expect(getByTestId("root").innerHTML).toBe("<i>italique <b>gras</b></i>");
  });

  it("keeps self-closing elements and component elements working", () => {
    const Badge = ({ children }: { children?: React.ReactNode }) => <span className="badge">{children}</span>;
    const source = (
      <>
        New<br />
        <Badge>beta</Badge>
      </>
    );
    const { getByTestId } = renderIn("fr", translations([source, "<1>bêta</1><0/>Nouveau"]), <T>{source}</T>);
    expect(getByTestId("root").innerHTML).toBe('<span class="badge">bêta</span><br>Nouveau');
  });

  it("formats Num / Currency / DateTime in the current locale", () => {
    const date = new Date(Date.UTC(2024, 0, 15, 12));
    const source = (
      <>
        <Num>{1234567.5}</Num> | <Currency currency="EUR">{1234.5}</Currency> | <DateTime>{date}</DateTime>
      </>
    );
    const map = translations([source, "{v2, date, medium} / {v1, number, ::currency/EUR} / {v0, number}"]);
    const { getByTestId } = renderIn("de", map, <T>{source}</T>);
    const expected = [
      new Intl.DateTimeFormat("de", { dateStyle: "medium" }).format(date),
      new Intl.NumberFormat("de", { style: "currency", currency: "EUR" }).format(1234.5),
      new Intl.NumberFormat("de").format(1234567.5),
    ].join(" / ");
    expect(getByTestId("root").textContent).toBe(expected);
  });

  it("honours Intl options given on Num / DateTime inside T", () => {
    const date = new Date(Date.UTC(2024, 0, 15, 12));
    const source = (
      <>
        <Num options={{ style: "percent", maximumFractionDigits: 1 }}>{0.256}</Num> on{" "}
        <DateTime options={{ year: "numeric", month: "long", timeZone: "UTC" }}>{date}</DateTime>
      </>
    );
    const map = translations([source, "le {v1, date, medium} : {v0, number}"]);
    const { getByTestId } = renderIn("fr", map, <T>{source}</T>);
    expect(getByTestId("root").textContent).toBe(
      `le ${new Intl.DateTimeFormat("fr", { year: "numeric", month: "long", timeZone: "UTC" }).format(date)} : ` +
        new Intl.NumberFormat("fr", { style: "percent", maximumFractionDigits: 1 }).format(0.256),
    );
  });

  describe("Plural", () => {
    const source = (n: number) => (
      <>
        You have{" "}
        <Plural n={n} zero="no messages" one={<b>one message</b>}>
          <Num>{n}</Num> messages
        </Plural>
        .
      </>
    );

    it("selects the branch in the source language", () => {
      for (const [n, text] of [
        [0, "You have no messages."],
        [1, "You have one message."],
        [5, "You have 5 messages."],
      ] as const) {
        const { getByTestId, unmount } = renderIn("en", {}, <T>{source(n)}</T>);
        expect(getByTestId("root").textContent).toBe(text);
        unmount();
      }
    });

    it("uses the target language's plural rules and branches", () => {
      expect(serializeChildren(source(1))?.message).toBe(
        "You have {n, plural, =0 {no messages} one {<0>one message</0>} other {{v0, number} messages}}.",
      );
      const map = translations([
        source(1),
        "У вас {n, plural, =0 {нет сообщений} one {<0>{v0, number} сообщение</0>} few {{v0, number} сообщения} many {{v0, number} сообщений} other {{v0, number} сообщения}}.",
      ]);
      const cases: [number, string][] = [
        [0, "У вас нет сообщений."],
        [1, "У вас <b>1 сообщение</b>."],
        [3, "У вас 3 сообщения."],
        [5, "У вас 5 сообщений."],
        [21, "У вас <b>21 сообщение</b>."],
      ];
      for (const [n, html] of cases) {
        const { getByTestId, unmount } = renderIn("ru", map, <T>{source(n)}</T>);
        expect(getByTestId("root").innerHTML).toBe(html);
        unmount();
      }
    });

    it("renders standalone, outside T", () => {
      const { getByTestId } = renderIn("en", {}, <Plural n={1} one="one" other="many" />);
      expect(getByTestId("root").textContent).toBe("one");
    });
  });

  describe("Branch", () => {
    const source = (role: string | undefined) => (
      <>
        <Branch branch={role} admin={<b>Administrator</b>} guest="Guest">
          Member
        </Branch>{" "}
        area
      </>
    );

    it("selects by value with a fallback, in source and translation", () => {
      const map = translations([
        source("x"),
        "Zone {branch, select, admin {<0>administrateur</0>} guest {invité} other {membre}}",
      ]);
      const cases: [string | undefined, string, string][] = [
        ["admin", "<b>Administrator</b> area", "Zone <b>administrateur</b>"],
        ["guest", "Guest area", "Zone invité"],
        ["unknown", "Member area", "Zone membre"],
        [undefined, "Member area", "Zone membre"],
      ];
      for (const [role, english, french] of cases) {
        const en = renderIn("en", {}, <T>{source(role)}</T>);
        expect(en.getByTestId("root").innerHTML).toBe(english);
        en.unmount();
        const fr = renderIn("fr", map, <T>{source(role)}</T>);
        expect(fr.getByTestId("root").innerHTML).toBe(french);
        fr.unmount();
      }
    });

    it("renders standalone, outside T", () => {
      const { getByTestId } = renderIn("en", {}, <Branch branch="b" a="A" b="B">other</Branch>);
      expect(getByTestId("root").textContent).toBe("B");
    });
  });

  describe("fallbacks", () => {
    it("missing translation -> source", () => {
      const { getByTestId } = renderIn("fr", {}, <T>Hello <b>world</b></T>);
      expect(getByTestId("root").innerHTML).toBe("Hello <b>world</b>");
    });

    it("translation with a syntax error -> source", () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const source = <>Hello <b>world</b></>;
      const { getByTestId } = renderIn("fr", translations([source, "Bonjour <0>le monde"]), <T>{source}</T>);
      expect(getByTestId("root").innerHTML).toBe("Hello <b>world</b>");
    });

    it("translation with different variables or tags -> source", () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      const source = <>Hello <b><Var>{"Ada"}</Var></b></>;
      for (const bad of ["Bonjour {v0}", "Bonjour <0>{nom}</0>", "Bonjour <0>{v0}</0><1/>"]) {
        const { getByTestId, unmount } = renderIn("fr", translations([source, bad]), <T>{source}</T>);
        expect(getByTestId("root").innerHTML).toBe("Hello <b>Ada</b>");
        unmount();
      }
    });

    it("context selects a different translation", () => {
      const map = {
        ...translations([<>Save</>, "Enregistrer"]),
        ...translations([<>Save</>, "Économiser", "money"]),
      };
      const { getByTestId } = renderIn(
        "fr",
        map,
        <>
          <T>Save</T>|<T context="money">Save</T>
        </>,
      );
      expect(getByTestId("root").textContent).toBe("Enregistrer|Économiser");
    });

    it("non-literal children: console error and source rendered untranslated", () => {
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      const count = 7;
      const { getByTestId } = renderIn(
        "fr",
        {},
        <T>
          Count is {count} for <b><Var>{"Ada"}</Var></b> with <Num>{1000}</Num>
        </T>,
      );
      expect(getByTestId("root").innerHTML).toBe(
        `Count is 7 for <b>Ada</b> with ${new Intl.NumberFormat("fr").format(1000)}`,
      );
      expect(error).toHaveBeenCalled();
      expect(String(error.mock.calls[0]?.[0])).toMatch(/wrap dynamic values in <Var>/);
    });

    it("works without any provider", () => {
      const { container } = render(
        <T>
          Hi <b><Var>{"Ada"}</Var></b>, <Num>{2}</Num> <Plural n={2} one="thing" other="things" />
        </T>,
      );
      expect(container.innerHTML).toBe("Hi <b>Ada</b>, 2 things");
    });

    it("an empty Var renders nothing rather than a placeholder", () => {
      const { getByTestId } = renderIn("en", {}, <T>a<Var>{undefined}</Var>b</T>);
      expect(getByTestId("root").textContent).toBe("ab");
    });
  });

  it("standalone formatting components follow the provider locale", () => {
    const { getByTestId } = renderIn(
      "de",
      {},
      <>
        <Num>{1234.5}</Num>|<Currency currency="EUR">{9.5}</Currency>|<RelativeTime value={-3} unit="day" />|
        <DateTime options={{ dateStyle: "long", timeZone: "UTC" }}>{new Date(Date.UTC(2024, 4, 1))}</DateTime>
      </>,
    );
    expect(getByTestId("root").textContent).toBe(
      [
        new Intl.NumberFormat("de").format(1234.5),
        new Intl.NumberFormat("de", { style: "currency", currency: "EUR" }).format(9.5),
        new Intl.RelativeTimeFormat("de").format(-3, "day"),
        new Intl.DateTimeFormat("de", { dateStyle: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 4, 1))),
      ].join("|"),
    );
  });

  it("a RelativeTime inside T keeps rendering itself in the current locale", () => {
    const source = <>Updated <RelativeTime value={-2} unit="hour" /></>;
    const { getByTestId } = renderIn("fr", translations([source, "Mis à jour <0/>"]), <T>{source}</T>);
    expect(getByTestId("root").textContent).toBe(`Mis à jour ${new Intl.RelativeTimeFormat("fr").format(-2, "hour")}`);
  });
});
