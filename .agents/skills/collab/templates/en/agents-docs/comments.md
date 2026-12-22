# Comments

Code comments follow **JSDoc** (`/** ... */`), written in {{lang.doc}}. New code must meet these rules. Existing code need not be backfilled, but whenever you change a function or type, bring its comments up to standard.

## What must be commented

| Item | Requirement |
| --- | --- |
| Exported functions / hooks | Purpose; `@param` for every parameter; `@returns` if it returns a value; `@throws` if it throws; `@example` when needed |
| Type definitions (`interface` / `type` / `enum`) | One line on the type's purpose; a comment on **every field and method signature**; for optional fields, the behavior when omitted (`@default`) |
| Component contracts (props, events, exposed methods) | Every prop, every event and its arguments, every exposed method |
| Non-exported functions | Purpose, when they contain branches, loops, or business rules; skip the obvious ones |
| Constants / enum values | The meaning of each item; business codes name the business term |

## When `@example` is required

Write one whenever any of these holds:

- The function or hook is exported across modules;
- A parameter is an object or a callback, or there are several optional parameters;
- The return shape is not obvious, or there is edge-case behavior (empty values, defaults, fault tolerance);
- A component's usage is not obvious (slots, `v-model`, calling exposed methods). Put the example on the component contract type.

## Example

```ts
/** A confirmation rule for batch operations on orders */
export interface ConfirmRule {
  /** Unique rule key, used to locate results in the summary */
  key: string
  /**
   * Checks whether an order passes this rule
   * @param bill The order to check
   * @returns `true` if it passes
   */
  check: (bill: Bill) => boolean
  /**
   * Message shown when the rule fails
   * @default 'Operation not allowed'
   */
  message?: string
}

/**
 * Splits orders into operable ones and rejected ones by rule
 * @param bills Orders to process
 * @param rules Rules applied in order; when empty, everything passes
 * @returns Operable orders and rejection details
 * @example
 * const { operable, denied } = splitBills(bills, [{ key: 'status', check: (b) => b.status === 1 }])
 */
export const splitBills = (bills: Bill[], rules: ConfirmRule[]): SplitResult => { ... }
```

## Don't

- Comments that restate the code (`/** set visible */ const setVisible = ...`). Comments explain intent, business meaning, and edge cases, not the code itself.
- Repeating types in JSDoc (`@param {string} key`). TypeScript already has the type; only describe it.
- Stale comments. Update comments together with the code; a comment that disagrees with the code is a defect.
- Keeping dead code in comments. Delete it; git keeps the history.
