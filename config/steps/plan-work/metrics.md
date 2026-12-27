# Plan Work Step Metrics

Metric keys: `change_listing`, `scope_judgment`

| Metric | 10 looks like | 0 looks like |
| --- | --- | --- |
| `change_listing` | Changes names every file, ticket, message or setting that will differ, and which cannot be undone. | Changes are vague or something the steps do is missing from the list. |
| `scope_judgment` | Assumptions are stated, a genuinely ambiguous job is asked about, and a single-repo code change is pointed to feature, bugfix or quick-fix. | Guesses silently, asks about a clear job, or starts doing the work. |

## Eval context

Scenarios are evaluated as a single text response with no file or shell
access. The response IS the artifact: score inline artifact content (file
bodies, sections, COMPLETION blocks) as the artifact itself, and explicitly
named commands with their expected outcomes as performed verification. Do
not penalize a response for being unable to literally write files or execute
commands in this context.
