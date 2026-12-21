// Shared helpers for the JusCode / T3 Code workflows in this folder. The loader ignores
// subfolders, so this file is only ever imported. Changing it needs a server restart
// (`juscode service restart`); the workflow files themselves reload when relinked.
//
// T3's functions are read at call time (T3.step, not a top-level `const { step } = T3`), so a
// cached copy of this module never holds on to an old server load.
import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const LOGS = path.join(os.homedir(), ".t3/workflow-logs/dev");
const PATH = [
  path.join(os.homedir(), ".local/share/mise/shims"),
  "/opt/homebrew/bin",
  process.env.PATH,
].join(":");

// Shared rules, "Models": Opus drives, Sonnet executes, Fable reviews.
export const OPUS = { instanceId: "claudeAgent", model: "claude-opus-5-5" };
export const SONNET = { instanceId: "claudeAgent", model: "claude-sonnet-5-5" };
export const FABLE = { instanceId: "claudeAgent", model: "claude-fable-5-2" };

// Runs a shell script in `repo`. Output is appended to a log; the result is stdout's last
// line (scripts send everything else to stderr). A non-zero exit fails with the log's tail.
export function sh(repo: string, log: string, script: string) {
  return Effect.tryPromise({
    try: () =>
      new Promise<string>((resolve, reject) => {
        fs.mkdirSync(LOGS, { recursive: true });
        const file = path.join(LOGS, `${log}.log`);
        execFile(
          "sh",
          ["-c", script],
          { cwd: repo, env: { ...process.env, PATH }, maxBuffer: 64 << 20 },
          (error, stdout, stderr) => {
            fs.appendFileSync(file, `\n$ ${script}\n${stdout}${stderr}`);
            if (error) reject(new Error(`${error.message}\nLog: ${file}\n${stderr.slice(-3000)}`));
            else resolve(stdout.trim().split("\n").at(-1) ?? "");
          },
        );
      }),
    catch: (e) => (e instanceof Error ? e : new Error(String(e))),
  });
}

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 40)
    .replace(/^-|-$/g, "");

// Every development workflow's input.
export const Task = Schema.Struct({
  project: Schema.String, // absolute path of the repo's main checkout (a JusCode project)
  task: Schema.String, // what to do: your words, or the ticket's text
  ticket: Schema.optional(Schema.String), // tracker key, e.g. JUS-150
  name: Schema.optional(Schema.String), // short name for the branch and worktree
  force: Schema.optional(Schema.Boolean), // go ahead even when the work looks already in flight
});
export type Task = typeof Task.Type;

// <prefix>/<TICKET>-<name>, or <prefix>/<name> without a ticket; the worktree is named alike.
// Both go into shell scripts, so a ticket must look like ABC-123 and the name cannot be empty.
export function names(prefix: string, p: Task) {
  const name = slugify(p.name ?? p.task);
  const ticket = p.ticket?.toUpperCase();
  if (!name) throw new Error('give a "name": the task has no letters or digits to make one from');
  if (ticket && !/^[A-Z]+-\d+$/.test(ticket)) throw new Error(`ticket "${p.ticket}" is not like ABC-123`);
  return {
    repo: path.basename(p.project),
    slug: ticket ? `${ticket.toLowerCase()}-${name}` : name,
    branch: `${prefix}/${ticket ? `${ticket}-` : ""}${name}`,
  };
}

// Stops the run when the work is already in flight: an open PR or a remote branch that names
// the ticket (without a ticket, the branch), or a ticket that has left its unstarted state.
// It runs before anything is created. It cannot see unpushed work on another machine; the
// ticket's state is the only sign of that. "force": true skips the check.
export const inFlight = Effect.fn(function* (p: Task, branch: string) {
  if (p.force) return;
  const needle = (p.ticket ?? branch).toLowerCase();
  // A ticket is matched as a whole word ("jus-14" must not match "jus-143"), in PR titles and
  // branch names. Without a ticket only the exact branch counts.
  const names = (text: string) =>
    !p.ticket ? text.toLowerCase() === needle :
    new RegExp(`(^|[^a-z0-9])${needle.replace(/[^a-z0-9]/g, "\\$&")}([^a-z0-9]|$)`).test(text.toLowerCase());
  const found = yield* T3.step(
    "in-flight",
    { returns: Schema.Array(Schema.String) },
    Effect.gen(function* () {
      const prs = yield* T3.pullRequests.list({ project: p.project, state: "open", limit: 100 });
      const heads = yield* sh(
        p.project,
        "in-flight",
        `out=$(git ls-remote --heads origin) || exit 1
printf '%s\\n' "$out" | cut -f2 | sed 's#^refs/heads/##' | tr '\\n' ' '`,
      );
      return [
        ...prs
          .filter((pr) => names(pr.headBranch) || (p.ticket !== undefined && names(pr.title)))
          .map((pr) => `open PR ${pr.url} (${pr.headBranch})`),
        ...heads
          .split(" ")
          .filter((head) => head && names(head) && !prs.some((pr) => pr.headBranch === head))
          .map((head) => `remote branch ${head}`),
      ];
    }),
  );
  const hits = [...found];
  if (p.ticket) {
    // Best effort: a project with no tracker, or one that cannot find the ticket, is not a stop.
    const state = yield* T3.step.try(
      "ticket-state",
      { returns: Schema.String },
      Effect.map(T3.issues.list({ project: p.project, state: "all", query: p.ticket, limit: 100 }), (list) => {
        const issue = list.find((i) => i.displayKey.toLowerCase() === needle || i.key.toLowerCase() === needle);
        return issue ? `${issue.state.category}:${issue.state.name}` : "";
      }),
    );
    if (state.outcome === "done" && state.value) {
      const category = state.value.slice(0, state.value.indexOf(":"));
      const name = state.value.slice(category.length + 1);
      if (category === "closed") hits.push(`ticket ${p.ticket} is closed ("${name}")`);
      else if (/progress|review|test|verify/i.test(name)) hits.push(`ticket ${p.ticket} is "${name}"`);
    }
  }
  if (hits.length > 0) {
    return yield* T3.stop(
      `already in flight or finished: ${hits.join("; ")}. Continue that work, or start again with "force": true`,
    );
  }
});

// Creates (or reuses) <repo>/.tmp/worktrees/<slug> on <branch> from the remote's default
// branch, installs dependencies from the lockfile and restores the repo's pinned skills.
// Returns the worktree's absolute path. First it checks that the default branch's
// skills-lock.json pins every skill the workflow's briefs name (`skills`): a missing one fails
// the step before anything is created, so the run can be resumed once the lock is merged.
export const worktree = (repo: string, slug: string, branch: string, skills: ReadonlyArray<string>) =>
  T3.step(
    "worktree",
    { returns: Schema.String },
    sh(
      repo,
      slug,
      `set -e
exec 3>&1 1>&2
git check-ignore -q .tmp/ || { echo "add .tmp/ to .gitignore first"; exit 1; }
git fetch -q origin
base=$(git symbolic-ref -q --short refs/remotes/origin/HEAD || echo origin/main)
lock=$(git show "$base:skills-lock.json" 2>/dev/null || true)
missing=""
for s in ${skills.join(" ")}; do
  printf '%s' "$lock" | grep -q "\\"$s\\"[[:space:]]*:" || missing="$missing $s"
done
[ -z "$missing" ] || { echo "$base's skills-lock.json doesn't pin the skills this workflow uses:$missing. Add them (npx -y skills@1.10.0 add ugudlado/agent-skills --skill <name> -a claude-code codex), merge that, then resume the run."; exit 1; }
wt="$PWD/.tmp/worktrees/${slug}"
if [ -d "$wt" ]; then
  on=$(git -C "$wt" branch --show-current)
  [ "$on" = "${branch}" ] || { echo "$wt exists on branch $on, not ${branch}: remove it or pick another name"; exit 1; }
else
  if git show-ref -q --verify "refs/heads/${branch}"; then git worktree add -q "$wt" "${branch}"
  else git worktree add -q -b "${branch}" "$wt" "$base"; fi
fi
cd "$wt"
if [ -f pnpm-lock.yaml ]; then pnpm install --frozen-lockfile
elif [ -f package-lock.json ]; then npm ci
elif [ -f uv.lock ]; then uv sync; fi
if [ -f skills-lock.json ]; then npx -y skills@1.10.0 install -a claude-code codex -y; fi
echo "$wt" >&3`,
    ),
  );

export const cleanup = (repo: string, slug: string, wt: string, branches: ReadonlyArray<string>) =>
  T3.step(
    "cleanup",
    { returns: Schema.Void },
    Effect.asVoid(
      sh(
        repo,
        slug,
        `git worktree remove --force "${wt}" || true
for b in ${branches.join(" ")}; do git branch -D "$b" || true; git push -q origin --delete "$b" || true; done
git worktree prune`,
      ),
    ),
  );

export const context = (wt: string, branch: string, p: Task) =>
  `Your worktree is ${wt} on branch ${branch}: cd there first and change nothing outside it.
The main checkout at ${p.project} stays on its default branch, untouched. Read AGENTS.md and
follow it (commands, rules, merge gate, commit naming). Keep the branch name: the workflow
reviews and cleans up by it.${
    p.ticket ? ` Ticket: ${p.ticket}; read it and its comments in the repo's tracker.` : ""
  }

Task:
${p.task}`;

export const Review = Schema.Struct({
  approve: Schema.Boolean,
  findings: Schema.Array(Schema.String),
});
export const Shipped = Schema.Struct({ pr: Schema.String, summary: Schema.String });

// Fresh-context Fable review, fixed in the builder's thread, at most `rounds` rounds.
// Returns the findings still open.
export const reviewLoop = Effect.fn(function* (
  p: Task,
  wt: string,
  branch: string,
  criteria: ReadonlyArray<string>,
  builder: string,
  rounds: number,
) {
  let open: ReadonlyArray<string> = [];
  for (let i = 1; i <= rounds; i++) {
    const review = yield* T3.agent(`review-${i}`, {
      project: p.project,
      model: FABLE,
      title: `Review ${branch} (${i})`,
      timeout: "1 hour",
      returns: Review,
      brief: `Load the code-reviewer skill and review the uncommitted and committed changes in the
worktree ${wt} (branch ${branch}) against the default branch. Change no files. Acceptance
criteria:
- ${criteria.join("\n- ")}

Submit approve=true only when nothing must change. Each finding is one line: file:line, the
problem, the fix.`,
    });
    open = review.value.findings;
    if (review.value.approve) return [];
    if (i < rounds) {
      yield* T3.agent(`fix-${i}`, {
        thread: builder,
        timeout: "2 hours",
        brief: `Code review found:\n- ${open.join("\n- ")}\n\nFix each one (or say why not), re-run the checks, and reply with what changed.`,
      });
    }
  }
  return open;
});

export const ship = (builder: string, open: ReadonlyArray<string>, extra = "") =>
  T3.agent("ship", {
    thread: builder,
    timeout: "4 hours",
    returns: Shipped,
    brief: `Ship it, following the develop skill's Ship stage: run every check AGENTS.md requires
before a PR (its merge gate), then commit, push and open a PR. Never merge. The body maps each
acceptance criterion to its evidence; a visible change needs screenshots (seeded or test data
only).${extra}
Open review findings for the body's "Open issues": ${open.length ? `\n- ${open.join("\n- ")}` : "none"}.
Submit the PR URL and a two-line summary.`,
  });

// Waits for the PR to merge, then removes the worktree and branches. A closed PR keeps both.
export const afterMerge = Effect.fn(function* (
  repo: string,
  slug: string,
  wt: string,
  pr: string,
  branches: ReadonlyArray<string>,
) {
  const at = yield* T3.pullRequests.wait(
    `merged-${slug}`,
    { project: repo, url: pr },
    { until: "merged", timeout: "30 days" },
  );
  if (Option.isNone(at) || at.value.state !== "merged") {
    return yield* T3.stop(`${pr} was not merged; worktree kept at ${wt}`);
  }
  yield* cleanup(repo, slug, wt, branches);
});
