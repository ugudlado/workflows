# Schedules in "Work": design

M, 2026-12-29: scheduled tasks "under any project as required from chat or ui in pi roam"; after a look at 37 plugins: "go with recommendation", a small one of our own.

## What it is

The page "Work" learns to start a thread later or again and again. A schedule belongs to a project or to none, and starts either the Thermoloop workflow `task` or a new chat with a prompt.

**One plugin, not a second one.** A schedule is a New thread with a time: it needs the same project picker, models, text field, list and routes (about 1,500 lines). A second plugin would copy these and add a second page. So the plugin gets a server and a worker facet beside its page. Trade-off: one thing to install and to roll back, but a fault in the new worker facet runs in every chat of the Pi. Its two hooks therefore do nothing when anything goes wrong (below).

## Proven

- A worker hook (`beforeRequest`) adds a hint to the person's newest message; an `afterRun` hook reads a marker from the answer and raises a request, whose card stands in the chat. The marker, an HTML comment, is not drawn. No agent tool is involved.
- Real Claude Code with the flags that Harnesses uses and the hint: Opus and Sonnet, six requests each, all right (create once and repeating, change, pause; no monthly; nothing for an ordinary question).
- Thermoloop's `Runs.start` with the same key twice gives one run; a prompt with the same request id twice is one message.

## Acceptance criteria

1. **New thread** has "Now" and "On a schedule", for a task and for a chat, in any project and without one. On a schedule: once (date, time); on days of the week at a time; every 1, 2, 3, 4, 6, 8 or 12 hours, counted from midnight. Below it stand the next three times, with the zone. The button says "Schedule task" or "Schedule chat".
2. **Schedules** is a row on top of the list with the next time, or how many stopped by themselves. It opens the page of all schedules, by next time: project, name, when, next, how the last one went, and a switch. An empty page says how to make one, on the page and in a chat.
3. **One schedule** shows its text, when, next three times, and its last starts, each a link to its thread. It can be run now, changed, switched off and on, and deleted. Delete asks first; its threads stay.
4. **From a chat** a person says it in their own words. A card shows exactly what will be kept: name, project, task or chat, the whole text, when, the next time with its zone. "Schedule it" keeps it, "Change" opens New thread with it filled in and closes the card, "Not now" drops it. The same for change (old and new side by side), pause, resume, run now and delete, for the schedules of that chat's project. A card closes by itself after 24 hours. It works in a chat on Claude Code.
5. **Who.** Only an owner of the Pi can make, change or start one, by a press on the page or a card. An agent can only cause a card. A chat that a schedule started, a run of a workflow and a subagent get no hint, and a marker in their answer does nothing.
6. **Time.** The zone is the browser's at the press and is kept with the schedule. When the clocks jump, a time that does not exist runs right after the jump; one that exists twice runs once.
7. **The server was down.** One start for all times missed, if the last of them is at most 24 hours ago; else it is listed as missed. A single one has the same rule, and is off afterwards.
8. **No pile-up.** A schedule has at most one open start: queued, starting, working, or waiting for the person (a plan to approve, a question). A time that comes round meanwhile is listed as "Skipped: the last one waits for you" (or "still works"), and "Run now" is off with the same words. A single time that finds an open thread is not skipped but waits for it, up to a day. A thread whose state cannot be read counts as open, never as ended or failed; only one that is gone counts as ended. Its row then says that the last thread cannot be read, so the person can open or delete it.
9. **One start at a time.** A small server has memory for few agents. So a queued start waits while a thread of any schedule works; it goes when that one ends, waits for a person, or has worked for 2 hours. After an approval two can work at once. A start queued for over 24 hours is listed as missed. What a person starts by hand is not held back.
10. **A crash or restart** starts nothing twice and loses no time that was due, within the 24 hours of criteria 7 and 9.
11. **Limits.** At least one hour between two starts; at most 20 that are on. After 3 failures in a row it stops itself, and says so on its row. Also when its project is gone, or the person is no longer an owner.
12. **In the list** a scheduled thread stands like every other, with "Scheduled" in its line. "Recent" shows only the newest thread of each schedule; the older ones are on its page and in the search.
13. Without Thermoloop, schedules of chats still work; a task says why it cannot start.
14. The picture check of the page (contrast, names, 44 px, no sideways scroll) passes for each new state, wide and phone, light and dark. All tests that the page has now still pass.

## Permissions of a scheduled thread

The same as if the person had started it by hand:
- **Task:** plan by Opus, reviews by Fable, build by Sonnet, or the picked models. The plan waits for approval, unless the change is small and clear (at most 3 files and 40 lines, the workflow's own rule). In a project it ends in a draft pull request, never in a merge.
- **Chat:** the project's own model and access, which can include running commands. **Nobody watches it.** The form and the card say so. There is no "read only" switch: Claude Code would have to be told by the chat's own tools, and a switch that does not hold is worse than none.

## How it works

| File | What |
| --- | --- |
| `when.ts` | the kinds of `when`, their check and their words. Pure, page and server |
| `times.ts` | the next time after a time in a zone, with `Temporal` (server only). After PedroKlein's Routines `schedule.ts` (MIT; notice kept) |
| `schedules.ts` | the contract: `Schedules` (served with `admitOwner`, whatever a request allows: the live list, `next`, `add`, `change`, `turn`, `run`, `remove`, `confirm`, `zone`), `Hints` (a session's worker only, read only), the request `Proposal` |
| `store.ts` | the tables `schedules` and `starts` (the newest 100 of each schedule), one transaction a method. `tx.rows` reads what was committed, without the writes of the same transaction |
| `clock.ts` | every 10 seconds, on a timer that ends with its server object (`self.onLive`), so an update of the plugin leaves no second clock: follow what is open, decide what is due, start one |
| `starts.ts` | starts and follows a task or a chat, as the person of the schedule |
| `hint.ts` | the text of the hint, and reading the marker: strict JSON and schema, anything else is no marker. Pure |
| `server.ts`, `worker.ts` | the facets |
| `schedules-page.tsx`, `when-field.tsx`, `proposal-card.tsx` | the page; controls are Elanor's (`SegmentedControl`, `Dropdown`, `Switch`, `Modal`, `Button`); a date and a time are the browser's own inputs, since Elanor has none. The list is at `schedules/all`, so a run named `schedules` still opens |

**The clock.** What is due is decided in one transaction: it writes the start (`waiting`, `skipped` or `missed`) and moves `next` past now. Then the oldest waiting start is started with a key made from the schedule and its due time. After a crash the start is still `waiting` or `starting`, and is tried again with the same key. For a task that gives the same run. For a chat, a crash between making it and noting it can leave one empty chat; the prompt is sent once, in the noted one.

**Bounds of the marker** (over them it is no marker, never cut): name 80 characters on one line without `<` or `>`, text 2,000 characters, one marker an answer. The same rule for a name holds on the page, since names stand in later hints.

**How a thread went.** A task: Thermoloop's `list`, which wakes no session, and `show` for one that is not among the newest 100 ("no run <key>" is gone; any other error is unread). A chat: its summary, as the list reads it, and its open requests. Only failures count towards the three; "stopped" does not.

**Tasks.** The page works out the roles and the model as New thread does, and the schedule keeps them. A schedule so keeps the models it was made with, also when the standard changes later. The folder is read anew at each start.

**The hint.** `beforeRequest` asks the server for the hint of its session: the rules (never say that it is scheduled, only that a card follows; no monthly), the date, time and zone, and the schedules of that project (id, name, when). It gets none for a session that is not a direct child of a project or of Pi, or that a schedule started; the hook adds it for the main conversation only. The server's own answer "none" is kept for the life of the worker, so runs ask once; a timeout or an error is not kept. The time in the hint is that of the person's message, so it does not change between the steps of one answer. No answer in 2 seconds, or an error: the message goes as it was, and so do the later steps of its answer, without asking again. The zone is the one that the page reported last, and the server's before that; the card shows the full date and the zone of the browser before anything is kept. It stands in the message and not in the prompt, since Harnesses hands only messages on.

**The card.** `afterRun` takes a marker only from the end of the final answer, and only where a hint is given; it asks the server again. Then it raises `Proposal` and ends; it does not wait and does not tell the agent. The card is what the server made of the marker (`Hints.proposed`), so what stands on it is what is kept. The press calls `Schedules.confirm` as the signed-in person, which does what the request says, with its id as key, and then closes it. The server checks again: the caller is an owner; the request is an open `Proposal` of a session that gets a hint; the schedule is of that chat's project, is what the card shows, and has not changed since; a single date is not past. The next time is worked out anew. So no schedule exists that a person's own session did not write. An agent that was misled by a file it read can cause a card and nothing else; the card shows the whole text.

## What it does not do

- No cron field, no "monthly", no "every second week" (each can be added as one more kind of `when`), no starts from events, webhooks or GitHub.
- No spending limit: Claude Code on a plan reports a cost of 0. The limits are criteria 8, 9 and 11.
- No start while the server is off. Criterion 7 covers what was missed.
- No message outside Pi Roam (Slack, mail). A thread that needs the person stands under "Needs you", as now.
- No agent tool. Thermoloop's `start` and `answer` stay off.

## Weighed

- **A second plugin:** isolates faults, but copies the form, the models and the list, and has a page of its own beside "Work".
- **PedroKlein's Routines with an add-on:** it starts prompts, has no tasks and no way from a chat on Claude Code; the add-on would be most of this.
- **The person confirms in words ("yes") instead of a card:** the agent would then decide what a yes is.
- **Queue instead of skip** when the last one still runs: queued starts are what piles up.
- **The hint only when the message has words like "every" or "at 9":** saves about 350 tokens a message, and misses "keep an eye on this".
