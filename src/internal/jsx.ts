import { Fragment, isValidElement, type ReactElement, type ReactNode } from "react";
import type { JsxNode } from "@generic-translation/core";
import { isClientReference, kindOf } from "./markers";

export const PLURAL_KEYS = ["zero", "one", "two", "few", "many"] as const;
const BRANCH_RESERVED = new Set(["branch", "name", "children", "other", "key", "ref"]);

export interface VarSlot {
  kind: "var" | "num" | "currency" | "datetime" | "plural" | "branch";
  /** Runtime value handed to the ICU formatter. */
  value: unknown;
  /** Intl options given on `<Num>` / `<Currency>` / `<DateTime>`; when present the value is pre-formatted with them. */
  options?: Record<string, unknown>;
  currency?: string;
}

export interface Slots {
  /** Index N holds the original React element behind tag `<N>`. */
  elements: ReactElement[];
  /** Whether element N contributed children to the message (`<N>…</N>`) or not (`<N/>`). */
  hasChildren: boolean[];
  vars: Record<string, VarSlot>;
}

export interface Converted {
  nodes: JsxNode[];
  slots: Slots;
  /** Human-readable reasons the children cannot be serialized; empty when valid. */
  problems: string[];
}

type AnyProps = Record<string, unknown>;

function describe(value: unknown): string {
  if (Array.isArray(value)) return "an array (did you map over a list?)";
  if (typeof value === "function") return "a function";
  if (typeof value === "object") return "an object";
  return `${typeof value} ${String(value)}`;
}

/**
 * Convert the React children of `<T>` into the `JsxNode` tree defined by the Generic Translation spec.
 *
 * The walk happens in *emission order* (the order `serializeJsx` writes things out), which is
 * what makes the slot tables line up with tag numbers and auto-assigned variable names:
 * document order, except that `<Plural>` branches are visited zero, one, two, few, many, other
 * and `<Branch>` keys are visited in prop order followed by the fallback.
 */
export function toJsxNodes(children: ReactNode): Converted {
  const slots: Slots = { elements: [], hasChildren: [], vars: {} };
  const problems: string[] = [];
  let autoVar = 0;

  const setVar = (name: string, slot: VarSlot) => {
    const existing = slots.vars[name];
    if (existing && !Object.is(existing.value, slot.value)) {
      problems.push(
        `two different values share the variable name "${name}"; give each <Var>/<Num>/<Plural>/<Branch> a distinct name prop`,
      );
    }
    slots.vars[name] = slot;
  };

  const walk = (value: unknown, topLevelList: boolean): JsxNode[] => {
    const out: JsxNode[] = [];
    // `props.children` is an array when there are several JSX children; an array *inside*
    // that list can only come from a `{expression}`.
    const list = topLevelList && Array.isArray(value) ? value : [value];
    for (const child of list) visit(child, out);
    return out;
  };

  const visit = (child: unknown, out: JsxNode[]): void => {
    if (child === null || child === undefined || typeof child === "boolean") return;
    if (typeof child === "string") {
      out.push({ type: "text", value: child });
      return;
    }
    if (!isValidElement(child)) {
      problems.push(`found ${describe(child)} as a child; wrap dynamic values in <Var>, <Num>, <Currency> or <DateTime>`);
      return;
    }
    const element = child as ReactElement<AnyProps>;
    const props = (element.props ?? {}) as AnyProps;

    if (element.type === Fragment && element.key == null) {
      // Plain fragments are transparent.
      out.push(...walk(props.children, true));
      return;
    }

    const kind = isClientReference(element.type) ? undefined : kindOf(element.type);
    const explicitName = typeof props.name === "string" && props.name !== "" ? props.name : undefined;

    switch (kind) {
      case "var":
      case "num":
      case "currency":
      case "datetime": {
        const name = explicitName ?? `v${autoVar++}`;
        const raw = props.value !== undefined ? props.value : props.children;
        const node: JsxNode = { type: "var", kind };
        if (explicitName) node.name = explicitName;
        const slot: VarSlot = { kind, value: raw };
        if (kind === "currency") {
          const currency = typeof props.currency === "string" && props.currency ? props.currency : "USD";
          node.currency = currency;
          slot.currency = currency;
        }
        if (kind !== "var" && props.options && typeof props.options === "object") {
          slot.options = props.options as Record<string, unknown>;
        }
        setVar(name, slot);
        out.push(node);
        return;
      }
      case "plural": {
        const name = explicitName ?? "n";
        setVar(name, { kind: "plural", value: props.n });
        const branches: Record<string, JsxNode[]> = {};
        for (const key of PLURAL_KEYS) {
          if (props[key] !== undefined) branches[key] = walk(props[key], true);
        }
        branches.other = walk(props.other !== undefined ? props.other : props.children, true);
        const node: JsxNode = { type: "plural", branches };
        if (explicitName) node.name = explicitName;
        out.push(node);
        return;
      }
      case "branch": {
        const name = explicitName ?? "branch";
        setVar(name, { kind: "branch", value: props.branch });
        const branches: Record<string, JsxNode[]> = {};
        for (const key of Object.keys(props)) {
          if (BRANCH_RESERVED.has(key) || props[key] === undefined) continue;
          branches[key] = walk(props[key], true);
        }
        const fallback = walk(props.children !== undefined ? props.children : props.other, true);
        const node: JsxNode = { type: "branch", branches, fallback };
        if (explicitName) node.name = explicitName;
        out.push(node);
        return;
      }
      default: {
        const index = slots.elements.length;
        slots.elements.push(element);
        slots.hasChildren.push(false);
        const inner = walk(props.children, true);
        slots.hasChildren[index] = inner.length > 0;
        out.push({ type: "element", children: inner });
      }
    }
  };

  const nodes = walk(children, true);
  return { nodes, slots, problems };
}
