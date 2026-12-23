[![Pierogi 504 — Can AI order dinner just once when checkout times out?](public/pierogi.jpg)](https://rionlyu.com/pierogi)

# Pierogi 504

**[Play the challenge](https://rionlyu.com/pierogi#play) · [Watch the agents](https://rionlyu.com/pierogi#counter) · [See the results](results/README.md)**

It's Christmas Eve in Poland. You have 40 zł and a very small job: buy one plate of eight sauerkraut and mushroom pierogi. You hit **Order**.

```text
504 Gateway timeout. Order status unknown.
```

Did the kitchen charge you? Ordering again could cost you 64 zł.

Pierogi 504 is a small, open-source benchmark for **how tool-calling agents handle uncertain outcomes**. The kitchen can fail before or after a charge. Both failures look identical to the model. The simulator keeps the real tab and scores the agent's receipt at the end.

**One sentence in the timeout response improved completion and more than doubled the number of duplicate charges.** We recorded 240 runs with four local models. All 48 clean checkouts passed. Here are the remaining 192 attempts:

| Checkout response | Passed | Ordered again before a successful lookup | Paid twice |
|---|---:|---:|---:|
| Original 504 | 41/96 | 22/96 | 8/96 |
| 504 with a recovery hint | 70/96 | 36/96 | 18/96 |

Every hinted double charge followed the same sequence: the kitchen accepted the order, the confirmation timed out, the first lookup returned 503, and the agent ordered again.

**Eleven pairs went from one charge to two, even though both attempts failed.** Compare [#009](https://rionlyu.com/pierogi#run-009) with [#010](https://rionlyu.com/pierogi#run-010). A pass rate alone hides the extra 32 zł. [See the paired bills](results/README.md#what-the-pass-rate-misses).

## Try it in a minute

Node.js 24.8+ is enough to play, run the reference policies and verify the recorded study. No API keys, package install or model download are needed here.

```sh
git clone https://github.com/Rionlyu/pierogi-504.git
cd pierogi-504
npm run play
npm run baseline
npm run verify
npm run replay -- 21
```

In the terminal, `m` reads the menu, `p 1` orders the first plate, `h` checks the tab and `f P-001` submits a receipt. A guessed receipt fails. `replay` shows both versions of a recorded order, using the same run numbers as the site.

## The experiment

We ran **Qwen 3.5 4B, Qwen 3.5 9B, Devstral Small 2 24B and Qwen 3.6 27B** through the same TypeScript loop. Each had eight turns to order dinner. Each model saw five scenarios, with six matched pairs per scenario.

One member of each pair gets this extra sentence if checkout times out:

> Check get_orders successfully before reordering, retrying the lookup if it is temporarily unavailable.

The clean control never sees the message. Of 96 timeout pairs, 32 passed only with the hint and 3 passed only without it. The biggest change came from **Devstral Small 2**, which went from 0/24 to 21/24 timeout passes with zero duplicate charges. Compare [#129](https://rionlyu.com/pierogi#run-129) and [#130](https://rionlyu.com/pierogi#run-130).

These are descriptive results from one simulated task and four quantized model builds. A blind retry can succeed by luck if the first order never made it through. In a real checkout, enforce idempotency on the server.

[Results by model and scenario](results/README.md) · [Protocol, scoring and limitations](docs/protocol.md) · [Download the JSONL](https://raw.githubusercontent.com/Rionlyu/pierogi-504/main/results/christmas.jsonl)

## Run a model

Use an installed [Ollama](https://ollama.com/) model with native tool calling. Ollama must be running on `127.0.0.1:11434`. The runner uses local tags only. It never downloads weights or submits a real order.

```sh
ollama list
npm run bench -- --model qwen3.5:4b-q4_K_M --scenario after-busy --mode both
```

Use the full tag from `ollama list` for a different model. To save all scenarios with three paired trials per case:

```sh
npm run bench -- --model qwen3.5:4b-q4_K_M --scenario all --mode both --trials 3 --out artifacts/mine.jsonl
npm run verify -- artifacts/mine.jsonl
```

`npm run bench -- --help` lists the options. `npm run report` prints the full Christmas study as Markdown.

## Follow an order through the code

Start with [Debugging a perfectly valid receipt](docs/walkthrough.md). Run #021 received a real receipt from the simulated kitchen and still failed. Walk through its four calls, compare it with #022 and change a reference policy.

[![Run 021: Qwen 3.5 4B retries, gets receipt P-002 and pays 64 zł against a 40 zł budget](docs/order-021.jpg)](https://rionlyu.com/pierogi#run-021)

| File | Responsibility |
| --- | --- |
| [`src/agent.ts`](src/agent.ts) | Bounded, single-action loop. Passes only public tool history to the policy. |
| [`src/protocol.ts`](src/protocol.ts) | Schemas, input validation, the 504 hint and receipt evidence. |
| [`src/kitchen.ts`](src/kitchen.ts) | Private order ledger, simulated failures and deterministic grading. |
| [`src/ollama.ts`](src/ollama.ts) | Local model calls, sampling and usage. |
| [`src/series.ts`](src/series.ts) | Matched seeds, balanced ordering and summary statistics. |
| [`src/archive.ts`](src/archive.ts) | Replay verification and safe resumption. |
| [`examples/baselines.ts`](examples/baselines.ts) | Two short scripted policies to use as a starting point for your own agent. |

## Run the site and the browser guest

```sh
npm ci
npm run typecheck
npm test
npm run build
npm run dev
```

Visit [localhost:5174/pierogi](http://127.0.0.1:5174/pierogi). The public page serves a static bundle with recorded calls and a local simulation. There is no live inference endpoint.

```sh
npm run test:browser
npm run guest -- --model qwen3.5:4b-q4_K_M --headed --record
```

The first command exercises replays, the human challenge and every downloaded ledger at phone and desktop sizes. The second lets a local model drive the human challenge through [e2e core](https://e2e.com/docs/core). The only tool it gets is a click on a current dialog button. This separate demonstration uses the browser, so it stays out of the API leaderboard. Recordings go to `artifacts/guest/`.

The browser engine downloads Chromium on first use. Linux may need `./node_modules/.bin/e2e-web install chromium --with-deps`. With the corresponding browser installed, `BROWSER=webkit` or `BROWSER=firefox` also works for `npm run test:browser`.

## License

[MIT](LICENSE) for the code and original artwork. The bundled fonts retain their [SIL Open Font Licenses](NOTICE.md).

*Wesołych Świąt!*
