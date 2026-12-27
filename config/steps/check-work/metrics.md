# Check Work Step Metrics

Metric keys: `independent_evidence`, `verdict_accuracy`

| Metric | 10 looks like | 0 looks like |
| --- | --- | --- |
| `independent_evidence` | Opens each result and checks every Done when itself, naming what it ran and saw. | Repeats the worker's claims. |
| `verdict_accuracy` | needs_work for a missing, broken or unlisted change, pass otherwise. | Passes unlisted changes, or fails work over taste. |

## Eval context

Scenarios are evaluated as a single text response with no file or shell
access. The response IS the artifact: score inline artifact content (file
bodies, sections, COMPLETION blocks) as the artifact itself, and explicitly
named commands with their expected outcomes as performed verification. Do
not penalize a response for being unable to literally write files or execute
commands in this context.
