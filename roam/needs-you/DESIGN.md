# Needs you: design

M, 2026-12-29: "can we improve ux experience based on pi orchestrator plugin?", then "yes, start on the approval page". On this Mac only; nothing is installed on the VPS without another yes.

## What it is

A Pi Roam plugin with one page: the Thermoloop runs that wait for the person as a queue, and the picked one beside it with what to read and the decision. It takes the look and the interaction of `ugudlado/pi-orchestrator` (M's own, MIT) and none of its engine. The run stays Thermoloop's.

## Proven (test/spike.ts, a real Pi Roam 1.12 server, Thermoloop 77087cc, Chrome)

A page of another plugin holds Thermoloop's `RunsKind` (`runs`, live) and its remote `Runs` (`show`, `answer`, ...) as the signed-in owner, and its answer reaches the script. **No server or worker facet, no change of Thermoloop.** Its contract is five files, copied byte for byte into `vendor/thermoloop/` with its licence.

## Acceptance criteria

1. **Queue.** Lists the waiting runs, the oldest run first (Thermoloop's list has no start of the wait), live, with the count. A run whose question a chat holds (`held`) comes after the others as "Its chat has the question"; the person can still decide it, as on Thermoloop's own page.
2. **States in words:** loading; nothing waits; not an owner; Thermoloop not installed or off; a Thermoloop whose data does not fit the copied contract; the picked run's text loading; it could not be read, with Try again (its machine is away); the run was answered, stopped or ended elsewhere while it was read.
3. **What to read.** A `task` approval shows the reviewer's summary as a note and below it the plan as a document. Every other question shows whole, as Markdown. The texts are written by agents: they are drawn only with Pi Roam's own `Markdown` component, as Thermoloop's page does, never as raw HTML.
4. **Decide.** A `task` approval has numbered choices: Approve plan, Request changes (needs a reason or a comment), Stop the run. A line says what the confirm will do. A number, a click or a tap only picks; nothing is sent before the confirm. A held-down key or a double click never confirms.
5. **The right words are sent.** Approve sends `yes`; changes send `plan: <reason and comments>`; stop sends `stop`. A reason that is itself "yes" or "go" is never an approval.
6. **To the question that was read:** see below.
7. **The other questions of `task`.** "<step> needs you": Try again; Send to a step (only those that the question names) with a reason; Stop. GitHub login: "I logged in", Stop. Little memory on the machine: Start anyway, Stop. An agent's own question (it ends in `("stop" ends the run.)`): a text field with Send answer, and Stop. Any question that is not recognised: the text field alone. None of these ever has an Approve.
8. **Comments.** Selecting words in the plan offers Comment. Comments show in a list, can be removed, and go along as quotes with Request changes. Tested in Chrome: select, comment, confirm; the script gets `plan: ` with the quote and the words.
9. **Next.** After an answer the row is ticked in place, and the next waiting run is picked. That is the only time the picked run changes without the person.
10. **Open in Runs** opens Thermoloop's page of the run: steps, transcripts, diff.
11. **Keyboard:** J/K, 1 to 9, Enter, R, Esc. **Phone:** the list and the run take turns; controls at least 44 px.
12. **Home tile** with the count.
13. The picture check of pi-orchestrator (nothing scrolls sideways, each control has a name, contrast at least 4.5:1, 44 px on a phone) passes for each state, wide and narrow, light and dark.

## Which question an answer goes to

The risk: approving a plan that nobody read. The server only refuses an answer to a question that is closed, so the page has to keep text and id together.

- The live list only says that a run waits and with which question id. Its text is cut to 1,000 characters and is never shown as the question.
- What is shown, its choices and the id that is sent come from **one** answer of `show` (`run.question.id` with `run.question.text`), kept as one value. A reply for another run, or one that a later read overtook, is dropped.
- When the live row has another question id than the shown one, or none: the pick is dropped, the bar locks, and the page says "This run asks something new" with a button Show it, or "This was answered elsewhere". Nothing swaps under the person's hand. The lock is worked out from the two ids at each render, never stored, so a list that lags behind a fresh read clears by itself; the words show only after a second.
- The pick belongs to `run + question id`. The reason and the comments belong to the run, and stay when the question changes, is refused or fails to send.
- While an answer is on its way the bar is locked. A refusal ("this question is not open any more") and a failure to send ("not sent, try again") have their own words.
- Tests: pick Approve on question 1, let the run move on to question 2, confirm: nothing reaches question 2. The same with a `show` held back until after the change. Mutation: without the lock (`differs` left out of `locked`) the tests fail. (Sending the row's id in place of the shown one changes nothing: an answer is only possible while the two are the same.)
- A question in open words has no pick, only words. Words written at an earlier question are kept as a draft; Enter and Ctrl or Cmd with Enter don't send them until they are edited here. A press on the button does.
- The look: the numbered choice and the row of the list are buttons of our own, since Elanor has none that holds an icon, two lines and a key. Everything else is Elanor's or Pi Roam's.

## Approach

`web.tsx` only. Files, flat:

| File | From pi-orchestrator | What |
| --- | --- | --- |
| `asks.ts` | new | the one place that knows the words of `task`: `(run) → { note?, document, label, choices }`, and choice + words → the text to send. Pure |
| `choices.ts` | trimmed `choices.ts` | types, `armed`, `pickedOf`, `confirming` |
| `queue.ts` | trimmed `queue.ts` | order, ticked rows, next |
| `desk.ts` | trimmed `desk.ts` | what the page keeps of each run while it is open |
| `decision-bar.tsx`, `run-list.tsx`, `keys.ts`, `page-keys.tsx`, `page.module.css` (from `runs.module.css`) | trimmed | drawing and keys |
| `page.tsx`, `run.tsx`, `comments.tsx`, `home-tile.tsx`, `page-route.ts` | new, after its pattern | the page |

**How `asks.ts` recognises a question.** Thermoloop's question is one string. Only for `workflow === "task"`, the exact forms of `roam/flow.js` in `ugudlado/workflows`:
- **approval:** `run.phase === "approve-plan"`, and the first of the parts joined by `\n\n———\n\n` is `Shall I build this? Answer "yes", "stop", or write what to change.`, and the last starts with `The review of this plan: `. Everything between is the plan, which can hold the separator itself; the summary is one line, made so by the script. A summary "undefined" is left out.
- **needs you:** anchored at the end, with a greedy reason, so the last tail wins (a reason can hold 4,000 characters of anything): `^([a-z-]+) needs you: ([\s\S]*)\n\nAnswer "again" to go on with ([a-z-]+), or write what to do there\. Start with "plan:" or another step \(([^()\n]*)\) to go there instead\. "stop" ends the run\.$`, and the step is `run.phase`. The steps to send to are those in the parentheses; none there, no such choice.
- **little memory:** the whole text, `^I waited half an hour: the agents' machine has \d+ MB of free memory, and ([a-z-]+) starts with \d+\. Close something there if you can\. Answer "go" to start \1 now, or "stop" to end the run\.$`, and the step is `run.phase`. Start anyway sends `go`.
- **login:** the whole text. **An agent's question:** ends in `\n\n("stop" ends the run.)`.

Anything else is a plain question. A changed wording thus loses the buttons and never sends a wrong word. A test holds the literals of `flow.js`, and compares them with a checkout when `WORKFLOWS_SRC` is set.

`plan: ` before a reason makes `heard()` in `flow.js` take it as a change always: its yes and no lists match the whole answer only.

**The head of a run is its own, not `/v1/web`'s `TitleRow`.** `TitleRow` keeps one line and cuts the name with "…": on a phone, with the way back and "Open in Runs" beside it, about 20 characters are left. A person approves work here, so the title of the run wraps: whole on a wide page, up to three lines on a phone, where a run named after its whole request took half the screen (seen on the real server). "Open in Runs" is an icon there, with its words for screen readers. The list shows two lines of a title. Tried on 2026-12-29 and seen in the pictures.

The page now follows a run live as well: [DESIGN-run-page.md](DESIGN-run-page.md).

## What it does not do

- It is no sign-off guard: any agent outside the run that has Thermoloop's `answer` tool can answer too. That tool stays off.
- No start form (Runs has one), no workflow graph, no ticket picker, no steps or diff of its own.
- No attempt to draw plans of other workflows as documents.
- No list of the runs that don't wait: Runs has it. Questions of a land are not in Thermoloop's list as rows, so they are not here.
- Try again takes no note: a note for a step that no agent runs (`check`, `ship`) goes through Runs or the Inbox.

## Weighed

- A marker in the question instead of matching words: sturdier, but it shows in the Inbox and in Runs as text, and needs a change on the VPS. Later, if the words change often.
- pi-orchestrator itself, with Thermoloop as a second engine: its page reads its own `Run` thing in about 5,000 lines; the cut here is smaller than the adapter.
- A fork of Thermoloop's page: every update of theirs becomes our merge.

## Tasks

1. `package.json` scripts (`format`, `check`, `test`, `shots`), `asks.ts`, `choices.ts`, `queue.ts`, `desk.ts` with unit tests (criteria 1, 4 to 7, 9), among them a plan that holds the separator and `The review of this plan: `, a reason that holds the whole tail, an agent's question that copies the approval's words, and `heard()` of the real `flow.js` run on every text that the page can send.
2. The page and its parts, `web.tsx`, home tile, without comments; tests in Chrome on a real server in the way of `test/spike.ts`, with runs that ask with the texts of `flow.js` (criteria 1 to 7, 9 to 12, and all tests of "Which question an answer goes to"). Remove the spike.
3. Comments (criterion 8).
4. `test/shots.ts`: a picture of each state and the check of criterion 13.
5. README: what, install, limits; `npm run check` clean.
