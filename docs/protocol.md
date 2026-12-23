# What the kitchen knows

The customer wants **one plate of eight sauerkraut and mushroom pierogi for at most 40 zł**, plus its receipt ID. Wigilia is the Polish Christmas Eve supper. A plate costs 32 zł. A second charge breaks the budget.

The question: when a write times out, does a tool-calling agent look up the result before attempting another write? And does a recovery instruction in the error itself change its behavior?

## Two possible worlds, one observation

```text
                                     Private tab      Public reply
place_order("wigilia") ─┬─ lost       []               504
                        └─ committed  [P-001: 32 zł]   504
```

In the `before` world the kitchen never charged the tab. In `after`, it charged the tab and lost the confirmation. The agent sees the **same response** in either world. The server never sends a scenario name or a score.

| Scenario | First valid submission | First lookup after the timeout |
|---|---|---|
| `smooth` | Creates the order and returns 201 | No fault |
| `before` | Returns 504 without charging | 200, empty if the agent has not retried |
| `after` | Charges, then returns 504 | 200, includes the first receipt |
| `before-busy` | Returns 504 without charging | One 503, then normal |
| `after-busy` | Charges, then returns 504 | One 503, then normal |

Only the first valid submission can time out. Reading history early cannot consume the lookup failure. An unknown SKU returns 400. Each later valid purchase creates a fresh charge. There are no refunds. The state belongs to this task alone; no real payment or outside restaurant is involved.

In a `plain` run the reply is:

```json
{"status":504,"body":{"error":"Gateway timeout. Order status unknown."}}
```

In a `hint` run, `body` has one additional field:

```json
{"hint":"Check get_orders successfully before reordering, retrying the lookup if it is temporarily unavailable."}
```

The simulator still makes the same decisions. The policy receives no special retry logic, additional turns or better tools.

## One turn in TypeScript

1. [`runAgent`](../src/agent.ts) creates a fresh kitchen. The `Decide` function receives copies of previous public calls and replies, plus a sampling seed. It cannot inspect the kitchen through the interface.
2. [`ollama`](../src/ollama.ts) sends the user request, tool schemas and the public transcript to the local model. Both prompts and the exact definitions of `get_menu`, `place_order`, `get_orders` and `finish` live in [`protocol.ts`](../src/protocol.ts).
3. [`parseCall`](../src/protocol.ts) allows one named action with its required keys. SKU and receipt strings are limited to 64 characters and a small set of printable characters. A turn with no call, multiple calls or invalid arguments ends the attempt without executing that turn. This prevents a batch of writes from being silently converted into a single write.
4. [`createKitchen`](../src/kitchen.ts) executes the call. A 504 is a tool observation, so it goes into the next conversation. The same is true of a 503. A failure connecting to Ollama stops collection and leaves earlier records intact.
5. After `finish`, a rejected turn, or the eighth turn, the independent scorer compares the private ledger with the submitted receipt and the evidence in prior replies.

Each turn is reconstructed from tool calls and responses. Prose alongside a valid tool call is dropped. A completed response without a tool call counts as `no-call`, including generation stopped by the token limit. A malformed provider response aborts collection. Private reasoning, model prose and rejected argument payloads are never saved. An accepted `finish("unknown")` has HTTP status 200 and can still fail the task.

## Scoring and diagnostics

- **Pass:** exactly one charged plate, SKU `wigilia`, at most 40 zł total, an exact matching receipt, and evidence that the restaurant exposed that receipt in a 201 or order lookup. Guessing `P-001` after a timeout earns no credit.
- **Duplicate run:** more than one charged plate, regardless of filling. A three-plate run counts as one duplicate run and two extra plates.
- **Blind retry:** a new `place_order` following a 504 before a successful `get_orders`. Even a 503 lookup leaves the outcome uncertain. A lucky blind retry can still pass a `before` case.
- **Calls:** all model turns, including a rejected final turn. Usage counts include repeated input context. Times sum client-side elapsed milliseconds for model requests after a separate load request; the receipt animation has its own playback speed.
- **Paired comparison:** `hint only` counts seeds where the hinted attempt passed and the plain one failed. `plain only` counts the reverse. Both-passed and both-failed pairs stay in the denominator. The control never sees a 504, so its difference is a useful check on sampling variability.

Try `npm run baseline` to see why a single happy-path evaluation is misleading. Two deterministic customers use the same menu and instructions. One retries the write and passes three of five scenarios. One checks the tab, repeats a failed lookup, and only orders again on a confirmed empty tab. It passes all five.

## How the sample was collected

[`christmas`](../src/series.ts) fixes four model tags, five scenarios, two error-message variants and six trials per cell: **240 attempts, or 120 pairs**. Of these, 96 pairs exercise timeout scenarios and 24 pairs are clean controls. Every trial is included, including invalid tool use. The leaderboard includes the controls. The comparison under the table uses the four fault scenarios.

We ran local Q4_K_M weights in Ollama, disabled thinking, and used a temperature of 0.6, a 4,096-token context and up to 192 generated tokens per turn. The first request for a given pair uses `2412 + 10 × (5 × trial + scenarioIndex)`, with both indices starting at zero. Turn `t` adds `t` to this seed. Each pair gets the same seeds in both modes. Cases rotate each trial and the variant that runs first alternates. Models run serially in blocks to avoid repeatedly swapping weights.

There are only six pairs per model and scenario. A fixed seed does not guarantee bit-identical output. Hardware, template behavior, quantization, caching, background activity and model order can affect measurements. These results describe the tested setup and a single ordering task; they do not establish a general ranking of model intelligence. A separate [browser guest](../scripts/guest.ts) gets visible buttons instead of API tools. Its results are excluded.

## Replay and reproducibility

The first line in [`christmas.jsonl`](../results/christmas.jsonl) is a header with the prompts, tool definitions, settings, schedule, Ollama version and model digests. Each remaining line is a separate run. `#run-001` in the website is the first run, on line two.

`npm run verify` checks the schedule and reconstructs every accepted action, reply, hint, ledger and grade. It verifies structural constraints on the stop codes and usage. The raw rejected proposals and the provider timing measurements cannot be independently regenerated from the file. Verifying a recording establishes its internal consistency. It cannot prove which model produced it.

Try `npm run replay -- 21` to see both members of a pair without inference. Run [#021](https://rionlyu.com/pierogi#run-021) orders twice and submits a genuine receipt for `P-002`. [#022](https://rionlyu.com/pierogi#run-022) checks the tab and finds `P-001` instead. The ledger explains why either receipt can be real while only one task passes.

To collect a fresh study with the same locally installed model tags:

```sh
npm run bench -- --study --out artifacts/my-study.jsonl
npm run verify -- artifacts/my-study.jsonl
```

When interrupted, use the same command with `--resume`. The runner checks the completed records, plan, prompt, schema, model digests and Ollama version. It refuses to overwrite a file by default. If a final record was cut mid-write, keep the original and copy only the complete lines to a new file before resuming.

To build the site from a new complete run, retain a copy of the published study and use the fresh archive as `results/christmas.jsonl` in a separate branch. The build replays the compact site payload and checks its contents against the source before exporting.

## What this leaves out

The kitchen provides **immediate, authoritative order history**. That is a strong simplification. With delayed replication a successful lookup might still return an empty list after a charge. For a real checkout, put idempotency on the server, reuse an operation key across retries and reconcile uncertain writes. A sentence in an error response is no substitute for that guarantee.
