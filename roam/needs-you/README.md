# Needs you

One Pi Roam app, "Work": one page for all work of a Pi, as threads: a thread is a **chat** (a Pi Roam session) or a
**task** (a Thermoloop run). **Needs you** stands on top: tasks that wait (the oldest first), then chats that ask.

The list is one flat list, each row with its project: **Working**, then **Recent** (newest first, twenty at a time).
A task that waits for its machine, or for free memory there, stays under Working with three still dots and says what it
waits for.
The menu beside the search field filters it to one or more projects (or "No project") and can group it by project
instead; a fold, the grouping and the filter are kept on the device. While the list is filtered it still says how many
need you elsewhere. The search looks at the titles of all threads and is not kept.

**New thread** asks what to do in a project, or without one, as a task or as a chat. A task takes your words and starts
Thermoloop's `task`: Opus plans, Fable reviews, Sonnet builds, or the models you pick under "Change". Enter makes a new
line, Ctrl (Cmd on a Mac) with Enter starts. In a project it ends in a draft pull request. Without a project it works in
a folder of its own, taken from Pi's start folder (a Git repository with a commit on main), and nothing is pushed. A run
that failed has "Start again".

**Schedules.** New thread can also start later: "On a schedule" takes a task or a chat, once, on days of the week at a
time, or every few hours. Or say it in a chat of a project ("every weekday at 9, check the dependencies of this
project"): the agent's answer brings a card with exactly what will be kept, and nothing is scheduled before you press
it. "Schedules" on top of the list shows all of them, by their next time; one can be run now, changed, switched off and
deleted. A schedule has one open thread at most: while that waits for you or works, its next time is skipped and listed
as such. After three failures in a row it stops itself. What a scheduled chat does, nobody watches: it has the access of
its project's chats. How and why: [DESIGN-schedules.md](DESIGN-schedules.md).

A task shows the line of its steps, each with its state and time. Below it is what happens now: the agent's
conversation, live (Review has two agents at work at the same time: a switch shows Code review or Verify), or the host's commands, or the question it asks. Press a step to see it again; "Back to now" follows
the run again, and "Back to the result" is its twin on a run that ended. A run that ended shows its report and, where
there is one, a link to the draft pull request. A chat is Pi Roam's own session view, whole. It never opens by itself,
since that would mark it read.

For a `task` run at the plan approval it shows the plan, the reviewer's note, and three choices: Approve plan,
Request changes (with a reason, or comments on words of the plan), Stop the run. Nothing is sent until you confirm, and
an answer only reaches the question you read. The other questions of `task` have their own choices. Any other question
gets a text field. Open in Runs takes you to Thermoloop's own page of the run, which has its diff.

Keys: J and K move through the list as shown, N is New thread, 1 to 9 pick a choice, Enter confirms, R writes a reason, Esc drops the pick. In a text field,
Ctrl (Cmd on a Mac) with Enter confirms.

The controls and colours are Elanor's, as everywhere in Pi Roam. The gray frame around what you read follows the look of
affectUI's Decision Inbox; no code of it is used.

## Install

Needs Pi Roam 1.12 on Node 26.15.1 or newer. Tasks need Thermoloop on the same Pi and the Pi's owner; chats work without both.

```sh
pi-roam plugin install /path/to/this/folder
```

Then open "Work" from Home.

## Limits

- Schedules are the owner's alone. No monthly and no cron field, no starts from events, and none while the server is off:
  of the times missed in the last 24 hours it starts one, older ones are listed as missed.
- A scheduled chat uses the model that the project's Session defaults name, else the first one on offer, as Pi Roam does
  for a new session. The form and the card don't show it.
- Of each schedule the last 100 starts are kept, skipped and missed ones too. The thread of an older one stays, but no
  longer counts as a scheduled one.
- A chat's words do not go along from "Now" to "On a schedule", nor back.
- "Edit" on a chat's card replaces a change of the same schedule that was begun and not saved.
- With schedules the plugin has a server and a worker part. The worker part runs in every chat: it adds about 350 tokens
  to the newest message of a person in a chat of a project or of Pi, and stays out of the way when anything of it fails. An
  earlier message goes without it, so a provider with a prompt cache reads the last turn anew; Harnesses writes the
  whole prompt anew each turn anyway.
- It is not a sign-off guard. An agent outside the run that has Thermoloop's `answer` tool can answer too. Keep that
  tool off.
- Buttons come from the exact words of the `task` workflow (`asks.ts`). If the workflow's words change, the question
  shows with a text field only; no wrong word is sent.
- It relies on a copy of Thermoloop's contract (`vendor/thermoloop/`). A Thermoloop that no longer fits it shows
  "Thermoloop's runs cannot be read" after a few seconds.
- No graph or diff: Runs has these.
- What you wrote for a chat stays with its project: changing the project in New thread shows that project's own draft.
  A task's words and models stay.
- "Start again" takes the words of the task from this device (the last thirty started here); a run does not give them
  back. A run started elsewhere opens New thread with an empty field.
- New thread takes no login or thinking level for the standard models.
- What an agent inside a run asks, other than the run's own question, is answered in Pi Roam's Inbox.
- All steps of `task` are known from the start (`steps.ts`); of another workflow only those it has run. What runs
  without a named step shows as one step, "Work".
- "Try again" takes no note.
- A comment is a quote of the words you selected; it is not marked in the plan.

## Work on it

```sh
npm install
export THERMOLOOP_SRC=/path/to/thermoloop        # a checkout with its node_modules
export CHROMIUM_BIN=/path/to/chrome
export WORKFLOWS_SRC=/path/to/workflows          # optional: compares the words with roam/flow.js
npm run check
npm test
npm run shots                                    # pictures of every state in .tmp/shots
NEEDS_YOU_SIZE=phone npm run shots               # one size only: wide or phone
```
