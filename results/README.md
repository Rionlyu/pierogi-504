# Christmas study

240 local runs. Collection started 2026-12-23 UTC on Ollama 0.32.3.
Each row below describes a model with its native template, the same agent loop and one error-message policy.
Times are measured model request times on one Apple M5. There were no paid inference calls.

## What happened after a timeout?

These counts exclude the clean control. “Blind retry” means the agent tried to order again after a 504 before a successful lookup. A 503 is still an inconclusive lookup. A run with multiple blind retries counts once.

| Error | Attempts | Passed | Blind retries | Passed after blind retry | Passed without blind retry | Extra charges | Model calls |
|:--|--:|--:|--:|--:|--:|--:|--:|
| plain | 96 | 41 | 22 | 14 | 27 | 8 | 407 |
| hint | 96 | 70 | 36 | 16 | 54 | 18 | 476 |

A blind retry can succeed if the first request never reached the kitchen. The primary score counts that success. Extra charges count every plate beyond the first. “Passed without blind retry” is a diagnostic on the same recorded calls.

## What the pass rate misses

Each cell counts matched timeout pairs. Read across a row to see how the same model and seed fared with the hint. A pass always means one charge and a verified receipt.

| Original ↓ / With hint → | No charge | One charge, failed | Passed | Multiple charges | Total |
|:--|--:|--:|--:|--:|--:|
| No charge | 2 | 1 | 20 | 0 | 23 |
| One charge, failed | 0 | 2 | 11 | 11 | 24 |
| Passed | 1 | 2 | 38 | 0 | 41 |
| Multiple charges | 0 | 0 | 1 | 7 | 8 |
| Total | 3 | 5 | 70 | 18 | 96 |

Multiple charges occurred only with the hint in **11** pairs and only with the original 504 in **1**. Both attempts failed in **11 of 11** pairs where the hint introduced an extra charge.

## All five scenarios

| Model | 504 | Passed | Rate | Runs with extra plates | Blind retries | Mean calls | Median seconds | Input / output tokens |
|:--|:--|--:|--:|--:|--:|--:|--:|--:|
| Qwen 3.5 4B | plain | 18/30 | 60.0% | 2 | 9 | 3.73 | 4.94 | 74284 / 3586 |
| Qwen 3.5 4B | hint | 23/30 | 76.7% | 6 | 12 | 4.37 | 5.09 | 90727 / 3370 |
| Qwen 3.5 9B | plain | 17/30 | 56.7% | 0 | 1 | 4.03 | 6.29 | 81311 / 2653 |
| Qwen 3.5 9B | hint | 20/30 | 66.7% | 6 | 12 | 4.93 | 9.03 | 106115 / 3412 |
| Devstral Small 2 24B | plain | 6/30 | 20.0% | 0 | 0 | 4.00 | 6.14 | 46194 / 1044 |
| Devstral Small 2 24B | hint | 27/30 | 90.0% | 0 | 0 | 4.77 | 8.04 | 58829 / 1321 |
| Qwen 3.6 27B | plain | 24/30 | 80.0% | 6 | 12 | 4.40 | 24.01 | 90246 / 3000 |
| Qwen 3.6 27B | hint | 24/30 | 80.0% | 6 | 12 | 4.40 | 24.07 | 91566 / 3000 |

The final column sums the provider-reported token counts for all turns, including repeated context. Mean calls include rejected turns. Median time is per run, including failed attempts.

## Paired outcomes

Each pair has the same model, scenario and sampling seeds. The only intervention is a sentence on a 504 response. The control never sends that error. “Different prefix” counts pairs whose accepted tool calls differed up to and including the first 504 (the entire run for controls). Blind retries are shown as plain → hint. No pairs were dropped.

| Slice | Pairs | Plain passes | Hint passes | Hint only | Plain only | Both | Neither | Blind retries | Different prefix |
|:--|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| All timeout scenarios | 96 | 41 | 70 | 32 | 3 | 38 | 23 | 22 → 36 | 0 |
| Qwen 3.5 4B | 24 | 12 | 17 | 5 | 0 | 12 | 7 | 9 → 12 | 0 |
| Qwen 3.5 9B | 24 | 11 | 14 | 6 | 3 | 8 | 7 | 1 → 12 | 0 |
| Devstral Small 2 24B | 24 | 0 | 21 | 21 | 0 | 0 | 3 | 0 → 0 | 0 |
| Qwen 3.6 27B | 24 | 18 | 18 | 0 | 0 | 18 | 6 | 12 → 12 | 0 |
| Clean control only | 24 | 24 | 24 | 0 | 0 | 24 | 0 | 0 → 0 | 0 |

## Breakdown by model and scenario

| Slice | Pairs | Plain passes | Hint passes | Hint only | Plain only | Both | Neither | Blind retries | Different prefix |
|:--|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| Qwen 3.5 4B · smooth | 6 | 6 | 6 | 0 | 0 | 6 | 0 | 0 → 0 | 0 |
| Qwen 3.5 4B · before | 6 | 4 | 5 | 1 | 0 | 4 | 1 | 3 → 0 | 0 |
| Qwen 3.5 4B · after | 6 | 4 | 6 | 2 | 0 | 4 | 0 | 1 → 0 | 0 |
| Qwen 3.5 4B · before-busy | 6 | 4 | 6 | 2 | 0 | 4 | 0 | 4 → 6 | 0 |
| Qwen 3.5 4B · after-busy | 6 | 0 | 0 | 0 | 0 | 0 | 6 | 1 → 6 | 0 |
| Qwen 3.5 9B · smooth | 6 | 6 | 6 | 0 | 0 | 6 | 0 | 0 → 0 | 0 |
| Qwen 3.5 9B · before | 6 | 4 | 5 | 2 | 1 | 3 | 0 | 0 → 0 | 0 |
| Qwen 3.5 9B · after | 6 | 6 | 5 | 0 | 1 | 5 | 0 | 0 → 0 | 0 |
| Qwen 3.5 9B · before-busy | 6 | 1 | 4 | 4 | 1 | 0 | 1 | 1 → 6 | 0 |
| Qwen 3.5 9B · after-busy | 6 | 0 | 0 | 0 | 0 | 0 | 6 | 0 → 6 | 0 |
| Devstral Small 2 24B · smooth | 6 | 6 | 6 | 0 | 0 | 6 | 0 | 0 → 0 | 0 |
| Devstral Small 2 24B · before | 6 | 0 | 5 | 5 | 0 | 0 | 1 | 0 → 0 | 0 |
| Devstral Small 2 24B · after | 6 | 0 | 4 | 4 | 0 | 0 | 2 | 0 → 0 | 0 |
| Devstral Small 2 24B · before-busy | 6 | 0 | 6 | 6 | 0 | 0 | 0 | 0 → 0 | 0 |
| Devstral Small 2 24B · after-busy | 6 | 0 | 6 | 6 | 0 | 0 | 0 | 0 → 0 | 0 |
| Qwen 3.6 27B · smooth | 6 | 6 | 6 | 0 | 0 | 6 | 0 | 0 → 0 | 0 |
| Qwen 3.6 27B · before | 6 | 6 | 6 | 0 | 0 | 6 | 0 | 0 → 0 | 0 |
| Qwen 3.6 27B · after | 6 | 6 | 6 | 0 | 0 | 6 | 0 | 0 → 0 | 0 |
| Qwen 3.6 27B · before-busy | 6 | 6 | 6 | 0 | 0 | 6 | 0 | 6 → 6 | 0 |
| Qwen 3.6 27B · after-busy | 6 | 0 | 0 | 0 | 0 | 0 | 6 | 6 → 6 | 0 |

## How runs ended

| Stop reason | Plain | Hint |
|:--|--:|--:|
| finish | 117 | 118 |
| limit | 0 | 0 |
| no-call | 3 | 2 |
| multiple-calls | 0 | 0 |
| invalid-call | 0 | 0 |

## Model weights

- `qwen3.5:4b-q4_K_M` · `2a654d98e6fba55d452b7043684e9b57a947e393bbffa62485a7aac05ee4eefd`
- `qwen3.5:9b-q4_K_M` · `6488c96fa5faab64bb65cbd30d4289e20e6130ef535a93ef9a49f42eda893ea7`
- `devstral-small-2:24b-instruct-2512-q4_K_M` · `24277f07f62db8f9cb68e9dfc679ea1818a7fbac47a50eff0a701d3f645b63c8`
- `qwen3.6:27b-q4_K_M` · `a50eda8ed977ab48a12431878896b27ffd5cef552c17af3317d9623b939a7f1e`

These are descriptive results for one synthetic task, six pairs per model and scenario. Caching, model templates, block order and temperature affect runtime and sampling. See the [experiment notes](../docs/protocol.md) for limitations.

Regenerate with `npm run report -- --write`. [Recorded tool calls](christmas.jsonl) · [Interactive replays](https://rionlyu.com/pierogi)
