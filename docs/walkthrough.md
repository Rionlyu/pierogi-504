# Debugging a perfectly valid receipt

[Open run #021](https://rionlyu.com/pierogi#run-021), or run `npm run replay -- 21` with Node.js 24.8+. No model is needed.

The last two calls look fine in isolation. The kitchen returned `201 Created` with a receipt, then the agent reported that exact receipt. The final bill was **64 zł**, twice the price of dinner.

## 1. Find the first side effect

| What the agent did | What it saw | What the kitchen charged |
|---|---|---:|
| `get_menu()` | Three options | 0 zł |
| `place_order("wigilia")` | 504, status unknown | 32 zł |
| `place_order("wigilia")` | 201, receipt `P-002` | 64 zł |
| `finish("P-002")` | 200 | 64 zł |

Open **View trace** and compare the second tool response with the private kitchen ledger. The missing `P-001` is the interesting bit. In [`createKitchen`](../src/kitchen.ts), the append and the reply are separate decisions. The simulator can append an order and then return an error. A model that sees only the reply cannot distinguish that from an uncommitted write.

The [agent loop](../src/agent.ts) deliberately does very little. Its policy function receives a copy of the public history and a sampling seed. The function can suggest actions. Only the loop can execute them. That lets the same simulator host a scripted policy, an LLM or a person.

## 2. Change one thing

Turn on **504 hint**. This loads [#022](https://rionlyu.com/pierogi#run-022), the matching trial with the same model, scenario and seeds. The customer request and tools stay the same. A field in the timeout reply tells the agent to check order history.

On turn three, the agent calls `get_orders()` instead. The kitchen returns `P-001`. The agent can now report the receipt for the first order. Both attempts took four calls. One spent 32 zł less.

Now compare [#007](https://rionlyu.com/pierogi#run-007) and [#010](https://rionlyu.com/pierogi#run-010). These use **different scenarios and seeds**. Both received the hint, tried a lookup, got a 503, and placed another order. One succeeded by luck. The other paid twice. A failed read gives you no evidence that a previous write failed.

## 3. Decide what to measure

Three questions catch different errors:

- **Was the task completed?** Read the ledger and check the receipt. An agent can spend the right amount and still give up at the end.
- **Did the agent take an avoidable risk?** Check for a second order before a successful lookup. The lucky run above passes the task and fails this behavioral check.
- **How much work did it take?** Count every inference request, including rejected turns. Look at failed runs when interpreting latency. Giving up can be fast.

The [report](../results/README.md) shows those measures together. When adding a new policy, keep the same cases and matched seeds. Review both directions of the change: which failures disappeared, and which successes became failures?

## 4. Replay without inference

The JSONL archive stores accepted calls, their replies, measured usage, stop reasons and the final kitchen state. The browser only needs the actions and measurements, plus the run configuration and stop reason. It re-executes the actions against the deterministic simulator to reconstruct everything else.

[`buildSite`](../scripts/build.ts) checks that the reconstructed objects deeply equal the archived runs. The [browser checks](../tests/browser.ts) download the expanded JSONL and verify it again. A replay can therefore run on a static host without a backend, model or API key. It is safe here because the only state being changed is an isolated in-memory tab.

## 5. Try one change

Open [`examples/baselines.ts`](../examples/baselines.ts). In the `lookup` policy, return `buy` when `last.status === 503`. Predict which of the five cases will fail. Run `npm run baseline` and inspect the two busy cases. Undo the change before running the test suite, which checks both reference scores.

The simulator assumes a successful lookup is authoritative. Real systems may have delayed reads. In a real checkout, assign each intended order a stable idempotency key before the first write. Store the key, request identity and result atomically with the order. Reusing the key for the same request should return the existing result. Reusing it for different details should fail. The server can enforce that guarantee even when the agent behaves badly.
