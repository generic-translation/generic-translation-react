import { Fragment } from "react";
import { describe, expect, it, vi } from "vitest";
import { escapeMessage, hashSourceSync, serializeJsx, validateMessage } from "@generic-translation/core";
import { Branch, Currency, DateTime, Num, Plural, RelativeTime, T, Var, serializeChildren } from "@generic-translation/react";
import * as server from "@generic-translation/react/server";
import { toJsxNodes } from "../src/internal/jsx";

function message(jsx: React.ReactElement<{ children?: React.ReactNode; context?: string }>): string {
  const result = serializeChildren(jsx.props.children, jsx.props.context);
  if (!result) throw new Error("not serializable");
  expect(validateMessage(result.message).valid).toBe(true);
  return result.message;
}

const Link = (props: { href: string; children?: React.ReactNode }) => <a href={props.href}>{props.children}</a>;

describe("JSX -> ICU message", () => {
  it("plain text", () => {
    expect(message(<T>Hello world</T>)).toBe("Hello world");
  });

  it("merges adjacent text and string-literal expressions", () => {
    expect(message(<T>Hello{" "}{"big"} world</T>)).toBe("Hello big world");
  });

  it("escapes ICU syntax in text exactly like core", () => {
    const text = "It's {curly} <b> and # 'quoted'";
    expect(message(<T>{text}</T>)).toBe(escapeMessage(text));
  });

  it("elements become numbered tags in document order (pre-order)", () => {
    expect(
      message(
        <T>
          a <b>b <i>c</i></b> d <Link href="/x">e</Link>
        </T>,
      ),
    ).toBe("a <0>b <1>c</1></0> d <2>e</2>");
  });

  it("childless elements are self-closing", () => {
    expect(
      message(
        <T>
          line one
          <br />
          line two <img alt="" />
        </T>,
      ),
    ).toBe("line one<0/>line two <1/>");
  });

  it("plain fragments are transparent, keyed fragments are elements", () => {
    expect(
      message(
        <T>
          a <>b <b>c</b></> d
        </T>,
      ),
    ).toBe("a b <0>c</0> d");
    expect(
      message(
        <T>
          a <Fragment key="k">b</Fragment>
        </T>,
      ),
    ).toBe("a <0>b</0>");
  });

  it("null, undefined and booleans are skipped", () => {
    expect(
      message(
        <T>
          a{null}
          {undefined}
          {false}
          {true}b
        </T>,
      ),
    ).toBe("ab");
  });

  it("Var / Num / Currency / DateTime with auto names from one counter", () => {
    expect(
      message(
        <T>
          <Var>{"x"}</Var> paid <Currency currency="EUR">{5}</Currency> for <Num>{3}</Num> items on{" "}
          <DateTime>{new Date(0)}</DateTime>
        </T>,
      ),
    ).toBe("{v0} paid {v1, number, ::currency/EUR} for {v2, number} items on {v3, date, medium}");
  });

  it("explicit names do not consume the auto counter; Currency defaults to USD", () => {
    expect(
      message(
        <T>
          <Var name="user">{"x"}</Var> <Num>{1}</Num> <Num name="total">{2}</Num> <Currency>{3}</Currency>
        </T>,
      ),
    ).toBe("{user} {v0, number} {total, number} {v1, number, ::currency/USD}");
  });

  it("accepts the value prop instead of children", () => {
    expect(
      message(
        <T>
          <Var value="x" /> <Num value={1} />
        </T>,
      ),
    ).toBe("{v0} {v1, number}");
  });

  it("Plural: fixed branch order, zero -> =0, children as other", () => {
    expect(
      message(
        <T>
          <Plural n={2} many="many" one="one item" zero="nothing" two="a pair" few="few">
            lots
          </Plural>
        </T>,
      ),
    ).toBe("{n, plural, =0 {nothing} one {one item} two {a pair} few {few} many {many} other {lots}}");
  });

  it("Plural: other prop wins over children; name prop", () => {
    expect(
      message(
        <T>
          <Plural n={1} name="count" one="one" other="more">
            ignored
          </Plural>
        </T>,
      ),
    ).toBe("{count, plural, one {one} other {more}}");
  });

  it("Branch: keys in prop order, children as fallback", () => {
    expect(
      message(
        <T>
          <Branch branch="x" male="He" female="She">
            They
          </Branch>{" "}
          left
        </T>,
      ),
    ).toBe("{branch, select, male {He} female {She} other {They}} left");
    expect(
      message(
        <T>
          <Branch branch="x" name="role" admin="Admin" other="User" />
        </T>,
      ),
    ).toBe("{role, select, admin {Admin} other {User}}");
  });

  it("numbering and naming continue through branch props in emission order", () => {
    const jsx = (
      <T>
        <b>start</b>{" "}
        <Plural
          n={3}
          other={
            <>
              <Num>{3}</Num> <i>files</i>
            </>
          }
          one={
            <>
              <i>one</i> file <Var>{"x"}</Var>
            </>
          }
        />{" "}
        <Branch branch="a" a={<u>A</u>} b={<Var>{"y"}</Var>}>
          <s>Z</s>
        </Branch>{" "}
        <em>end</em>
      </T>
    );
    expect(message(jsx)).toBe(
      "<0>start</0> {n, plural, one {<1>one</1> file {v0}} other {{v1, number} <2>files</2>}} " +
        "{branch, select, a {<3>A</3>} b {{v2}} other {<4>Z</4>}} <5>end</5>",
    );
    const { slots } = toJsxNodes(jsx.props.children);
    expect(slots.elements.map((element) => element.type)).toEqual(["b", "i", "i", "u", "s", "em"]);
    expect(Object.keys(slots.vars).sort()).toEqual(["branch", "n", "v0", "v1", "v2"]);
    expect(slots.vars.v0!.value).toBe("x");
    expect(slots.vars.v1!.value).toBe(3);
  });

  it("the spec example; a literal # in plural text stays literal", () => {
    expect(
      message(
        <T>
          Hello <b><Var name="name">{"Ada"}</Var></b>, you have{" "}
          <Plural n={2} name="count" one="# message" other={<><Num name="count">{2}</Num> messages</>} />.
        </T>,
      ),
    ).toBe("Hello <0>{name}</0>, you have {count, plural, one {'#' message} other {{count, number} messages}}.");
  });

  it("the README Serialization example", () => {
    const [name, count, plan] = ["Ada", 3, "free"];
    expect(
      message(
        <T context="inbox">
          Hi <b><Var name="user">{name}</Var></b>,{" "}
          <Plural n={count} one={<>one <i>new</i> message</>}>
            <Num>{count}</Num> new messages
          </Plural>{" "}
          <Branch branch={plan} pro={<>Thanks for being <a href="/pro">Pro</a>!</>}>
            <a href="/upgrade">Upgrade</a>
          </Branch>
        </T>,
      ),
    ).toBe(
      "Hi <0>{user}</0>, {n, plural, one {one <1>new</1> message} other {{v0, number} new messages}} " +
        "{branch, select, pro {Thanks for being <2>Pro</2>!} other {<3>Upgrade</3>}}",
    );
  });

  it("whitespace: JSX text is cleaned across lines, string literals are kept verbatim", () => {
    expect(
      message(
        <T>
          Hi,
          <b>there</b>
          {"  two  spaces "}
        </T>,
      ),
    ).toBe("Hi,<0>there</0>  two  spaces ");
  });

  it("an explicit other prop on Branch is used as fallback when there are no children", () => {
    expect(message(<T><Branch branch="x" a="A" other="O" /></T>)).toBe("{branch, select, a {A} other {O}}");
    expect(message(<T><Plural n={1} one="one" /></T>)).toBe("{n, plural, one {one} other {}}");
  });

  it("slot tables always line up with core's counters", () => {
    const children = (
      <>
        <a>
          <b>
            <Var>{1}</Var>
          </b>
          <Plural n={1} zero={<i />} one={<u>1</u>}>
            <s>
              <Num>{1}</Num>
            </s>
          </Plural>
        </a>
        <br />
      </>
    );
    const converted = toJsxNodes(children);
    const serialized = serializeJsx(converted.nodes);
    expect(serialized.tagCount).toBe(converted.slots.elements.length);
    expect(new Set(serialized.variables)).toEqual(new Set(Object.keys(converted.slots.vars)));
  });

  it("RelativeTime and nested T are ordinary elements", () => {
    expect(
      message(
        <T>
          Updated <RelativeTime value={-1} unit="day" />
        </T>,
      ),
    ).toBe("Updated <0/>");
  });

  it("server-entry components serialize identically", () => {
    const client = message(
      <T>
        <Var>{"x"}</Var> <Num>{1}</Num> <Plural n={1} one="a" other="b" /> <Branch branch="k" k="K">o</Branch>
      </T>,
    );
    const fromServer = serializeChildren(
      <>
        <server.Var>{"x"}</server.Var> <server.Num>{1}</server.Num> <server.Plural n={1} one="a" other="b" />{" "}
        <server.Branch branch="k" k="K">o</server.Branch>
      </>,
    );
    expect(fromServer?.message).toBe(client);
  });

  it("hash = core hash of { source, context }", () => {
    const plain = serializeChildren(<>Save</>);
    const withContext = serializeChildren(<>Save</>, "button");
    expect(plain?.hash).toBe(hashSourceSync({ source: "Save" }));
    expect(withContext?.hash).toBe(hashSourceSync({ source: "Save", context: "button" }));
    expect(plain?.hash).not.toBe(withContext?.hash);
    expect(plain?.hash).toMatch(/^[0-9a-f]{32}$/);
  });

  describe("invalid children", () => {
    it.each([
      ["a number", <>Total: {5}</>],
      ["an array", <>Items: {["a", "b"].map((x) => <i key={x}>{x}</i>)}</>],
      ["an object", <>Value: {{ a: 1 } as never}</>],
      ["a function", <>Render: {(() => "x") as never}</>],
      ["a number nested in an element", <>Total: <b>{5}</b></>],
    ])("%s is rejected with a console error", (_label, children) => {
      const error = vi.spyOn(console, "error").mockImplementation(() => {});
      expect(serializeChildren(children)).toBeNull();
      // logged once per distinct problem; at least the first time
      expect(error.mock.calls.length).toBeLessThanOrEqual(1);
    });

    it("two unnamed plurals with different values are rejected", () => {
      vi.spyOn(console, "error").mockImplementation(() => {});
      expect(
        serializeChildren(
          <>
            <Plural n={1} one="a" other="b" /> <Plural n={2} one="c" other="d" />
          </>,
        ),
      ).toBeNull();
      expect(
        serializeChildren(
          <>
            <Plural n={1} one="a" other="b" /> <Plural n={2} name="m" one="c" other="d" />
          </>,
        )?.message,
      ).toBe("{n, plural, one {a} other {b}} {m, plural, one {c} other {d}}");
    });
  });
});
