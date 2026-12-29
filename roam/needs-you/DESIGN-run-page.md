# The run page: design

M, 2026-12-29: "of all the possible updates that we can do for the UI to make sure that it's agentic and modern", then "yes, build the run page with the live workflow view". On this Mac only; nothing is installed on the VPS without another yes.

It extends the page of [DESIGN.md](DESIGN.md) (built, 5d423cf). That design holds, above all its section "Which question an answer goes to", except where this one says otherwise.

## What it is

The same page now shows every run, not only those that wait: follow a run live, step by step, and decide in the same place.

From the list that M saw: 1 live workflow, 2 what each agent is doing, 3 what came out, 4 time per step. Not now: steering a running agent, a box that starts work, notifications.

## Facts it rests on (read in the source)

- `show` gives a run's steps (`StepView`: kind, phase, state, start, end, conversation, question, answer, error). With `wait` it answers when the run stops running, or after that time; Thermoloop's own page reads it in a loop (`page/run-view.tsx`, `useShown`).
- `RunsKind.runs` holds every run, live: state, phase, session, start, end.
- `Transcript { session, conversation }` of `/v1/web/transcript` is public and draws a live conversation. Thermoloop's page shows its agents with it (`page/beside.tsx`).
- `task` calls `phase(step.id)` without the steps to come, so `next` is absent. The page has to know them.
- `task` returns `{ status, subject, report }` and no `change`, so `change` and `patch` have nothing for it. A `change` in the result would also show Thermoloop's Land button. So: no diff view now. The edits show in the agent's transcript, and the end shows the draft pull request.
- `task` returns the goal check as text (`Goal check: 4/4`), not which criterion passed. Ticking each criterion needs a change of the workflow: not now.

## Acceptance criteria

1. **List.** Three groups with headings, an empty one left out: **Needs you** (waiting, order as today), **Working** (running, the newest first), **Recent** (ended, the newest 10). A run is in one group only. A run just answered goes to Working at once, also while the live list still says that it waits with that question. That ends once the list was seen to say something else (running: it stays in Working; another question: criterion 9), or after 10 s with the same question still open: then the run needs you again, with the notice and Show it. The chip counts the runs that need you; the Home tile stays as it is.
2. **Which run is open.** A wide page opens on the first run of the list. After an answer the next run that needs you is picked; when none does, the page stays on the run and follows it. Nothing else changes the picked run without the person.
3. **The workflow line.** The steps of the run in order, each with a name, a state and its time: done, working, waits for you, waits for something else (its machine, or free memory there: three still dots, not the moving mark), failed or stopped there, to come. For `task` the steps to come are known; for any other workflow they are those that Thermoloop says, else none.
4. **Its rules,** as a pure function with a test each: a step that ran more than once shows once, with its total time and how often it ran; when the run was sent back, the steps after the current one are "to come" again; a step that a quick change skipped is not shown; a phase that nobody knows shows where it ran, under its own name; in a run that ended, steps never reached are not shown; `prepare` is no step of the line (while it runs, the words say "Setting up" and all is to come; a run that ended in it has no line, only its result); once `check-answer` ran, nothing after it is to come.
5. **Live.** State, step and running time change without a reload: the run is read again when the live row's state or phase changes, and else by the loop, so a new step shows within 10 s in a test on a real server; the clock runs each second. A failed read keeps what was shown, says so in words, and is tried again.
6. **Below the line: what happens now.** An agent's step shows its transcript, live. A host's step shows its commands with state, time and error. The open question shows what the page shows today. A run that ended shows its result: the status in words, the report drawn as the plan is (`Markdown` with `imageLinks`: agents wrote parts of it), and for a `task` line that is exactly `Draft pull request: https://github.com/<owner>/<repo>/pull/<n>` a link "Open the draft pull request".
7. **Another step.** A press on a step shows that step: its last conversation, its commands, or for a question that was answered the question and the answer. "Back to now" goes back to following; on a run that ended it is "Back to the result". A step to come cannot be pressed.
8. **No decision out of sight.** The decision bar and its keys are there only while the question itself is shown. A press on another step drops the pick; the reason and the comments stay.
9. **The question that was read:** as in DESIGN.md. New: a run that is followed can ask, so the page then reads the question by itself, under these rules:
   - It does so only while it **holds** no question: `useRead` has none, or has the one that was answered here. What is on screen does not count: with an earlier step shown, a held question stays held.
   - Once for each question id of the live row that is neither the held one nor the answered one. A lagging row or a read without a question starts no second read.
   - One that fails shows Try again and is not repeated by itself.
   - While a question is held nothing swaps: the notice with Show it, as today.
   - With an earlier step shown, a new question marks its step in the line ("waits for you") and the page says so aloud (`announce`); the view does not move. Nor does focus, ever, when a question comes by itself.
10. **States in words:** a run that waits for its machine ("Waits for <machine>"), one that waits for free memory (the list: "Review · waits for free memory"; the step: how much there was and is needed; `task` says so by `free memory` as the first of its phases to come, since the list has no log), a step that has no conversation yet, a conversation that cannot be read, a run that is gone. **Open in Runs** stays: it is the only way to the diff.
11. **Keyboard and phone.** The keys of today hold. The line's steps are buttons with a name that says step, state and time, and the current one has `aria-current="step"`. On a phone the line is a row of marks, at least 44 px high, above one line in words ("4 of 7 · Build · 41 s"); nothing scrolls sideways.
12. **Pictures** (`test/shots.ts`), wide and phone, light and dark, with today's checks: working with a transcript, a host's step, an earlier step, a run that was sent back, ended with a pull request, ended short, stopped, the list with its three groups, and each state of criterion 10, an answered question with its answer, and a failed live read with what was shown kept. Motion stops with `prefers-reduced-motion`.
13. **All tests of today pass.** A test changes only where a criterion here changes what it checks, and the report names each one. Allowed by criterion 14: the two checks of a repeated confirm and pick in `test/asks.test.ts` go with the `repeat` fields.
14. **Left over from the code review of the approval page:**
   - The head of the run is `/v1/web`'s `TitleRow`, or DESIGN.md says why not.
   - Ctrl/Cmd with Enter is a command matched with `useKeyMatch`. A held key still confirms nothing: that guard then lives only at the keys (`keys.ts`, `decision-bar.tsx`), and `test/decide.test.ts` tests it for a held Ctrl/Cmd+Enter too.
   - The `repeat` fields of `choices.ts`, which every caller sets to `false`, are gone.
   - When an answer failed and its question is closed, the words are "This was already answered".
   - With a draft from an earlier question, the confirm line says so, so that it is clear why Enter only goes to the field.
   - Tests for "This run has ended", "This run is gone" and the words while a run is read.

## Two reads, kept apart

| | The decision | The line and the steps |
| --- | --- | --- |
| Read | `useRead`, as today: once, again at the person's word, and by itself only while no question is held (criterion 9) | `useFollow`: a loop of `show` with `wait`, while the run goes on |
| Gives | the text, the choices and the id that is sent | states, times, conversations, the result |

`useFollow` takes `question` out of the run **and out of each `input` step that is still running**, in the type and in the value: a step of a run carries the open question's text and id too. So the open question is drawn only from `useRead`, and using the live read for a decision does not compile. The lock stays worked out from the held question's id and the live row's id.

Tests, on a real server in Chrome:

1. Question 1 is held and question 2 opens: the live read brings the run, and neither text, choices nor id change until Show it.
2. A followed run asks: the question shows by itself, and an answer reaches exactly it.
3. An automatic read is held back until the run moved on (the twin of `moved.test.ts`, "a read held back"): what shows and what is answered is the later question.
4. After an answer the list lags with the answered id: it does not come back, and the number of reads stays the same.
5. An automatic read fails: Try again, and no further read by itself.
6. With an earlier step shown, `1`, Enter and Ctrl/Cmd+Enter send nothing; a new question marks the line and does not move the view.

Mutations, each to fail a named test: reading by itself while a question is held (1); drawing the open question from the live read (1); without the guard of the answered id or of "once for each id" (4). A wait in a test ends after 15 s, so that a mutation fails fast and at the assertion.

Other criteria: 3, 4 and the link of 6 in `test/steps.test.ts`; 1 in `test/asks.test.ts`, "the queue"; 2, 5, 7, 8 in `test/follow.test.ts` (a new step without a reload, the clock, a failed read that keeps what was shown, a press on an earlier step, Back to now, a step to come that cannot be pressed); 10 in `test/states.test.ts` and the pictures.

## Approach

Web only, flat, as today.

| File | What |
| --- | --- |
| `steps.ts` (new, pure) | the steps of `task` with their names (`plan` Plan, `plan-review` Plan review, `approve-plan` Your approval, `build` Build, `check` Checks, `review` Review, `ship` Draft pull request; `check-answer` Check of the answer shows only when it ran); `lineOf(detail, workflow)`; the link of criterion 6 |
| `follow.ts` (new) | `useFollow`, after Thermoloop's `useShown` (MIT, named in the file); one loop for the open run, ended when it closes |
| `run-line.tsx` (new) | the line of steps |
| `step-view.tsx` (new) | what a step shows: transcript, commands, question and answer; the result |
| `queue.ts`, `run-list.tsx` | the three groups; the ticked rows and their code go |
| `run.tsx` | puts them together; the decision moves out to `ask-view.tsx`, first unchanged, then with criterion 14 |
| `page.tsx` | criterion 2; the empty page says "No runs yet", drawn with Elanor's `EmptyState` |
| `vendor/thermoloop/packages/workflows/outcome.ts` | one more byte copy: how a result reads |

The look: Elanor's parts and tokens. The line follows affectUI's Progress Tracker (no code of it), and the commands its Tool Call Card. The running mark is Pi Roam's `WorkingMark`.

`task`'s steps are in one place and are compared with `roam/task.yaml` when `WORKFLOWS_SRC` is set, as its words are. A step that the page does not know still shows (criterion 4), so a changed workflow makes the line less complete and never wrong.

**Simpler and left out:** a graph on a canvas (`task` is a line with ways back); a bar chart of times (the time stands at each step); a pane beside the run for a transcript (the step view has the place).

## Tasks

1. **Spike (first, small):** in Chrome on a real server, a run with one agent on the test model: another plugin's page draws `Transcript` for its conversation, live, and it scrolls within its place. Find out what the transcript does with "open beside" when no `SessionSideProvider` is around it, and use the smallest thing that does not leave a dead button. If the transcript cannot be drawn, stop and report.
2. `steps.ts`, `queue.ts`, with their tests.
3. `follow.ts`, `ask-view.tsx`, `run.tsx`, `page.tsx`, with `test/follow.test.ts` and the mutations.
4. `run-line.tsx`, `step-view.tsx`, `run-list.tsx`, the CSS, the pictures.
5. Criterion 14.
6. README, check, all tests.
