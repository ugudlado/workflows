// Review: one pull request, read by a fresh agent. Its code is never checked out or run.
// fetch → review → you see the comment → it is posted, only if you say so.
//
//   juscode workflow start review --key <run name> \
//     --input '{"project":"/path/to/repo","pr":"https://github.com/owner/repo/pull/41"}'
import { FABLE, OUTSIDE, READS, sh, skill } from "./lib/dev.ts";

const { workflow, step, agent, ask, title, stop, pullRequests } = T3;

const Finding = Schema.Struct({
  where: Schema.String, // file:line
  problem: Schema.String,
  fix: Schema.String,
  must: Schema.Boolean, // false: worth doing, no reason to hold the pull request
});

const list = (findings: ReadonlyArray<typeof Finding.Type>) =>
  findings.map((f) => `- \`${f.where}\`: ${f.problem} **Fix:** ${f.fix}`).join("\n");

workflow(
  "review",
  {
    version: 1,
    payload: Schema.Struct({
      project: Schema.String,
      pr: Schema.String, // the pull request's address, or its number in this project
      task: Schema.optional(Schema.String), // what to look at in particular
    }),
    asks: { findings: "Post review findings" },
  },
  Effect.fn(function* (p) {
    // Both parts go into a shell script, so only these characters pass.
    const address = /^https:\/\/github\.com\/([A-Za-z0-9-]+\/[A-Za-z0-9._-]+)\/pull\/(\d+)(?:[/?#].*)?$/.exec(p.pr.trim());
    const number = address?.[2] ?? /^#?(\d+)$/.exec(p.pr.trim())?.[1];
    if (!number) return yield* stop(`"${p.pr}" is not a pull request's address or number`);
    yield* title(`Review: ${address?.[1] ?? "pull request"} #${number}`);

    // Commits, not a checkout: the pull request's files never lie where an agent or a tool would
    // load them (instructions, hooks, filters). "<owner/repo> <merge base> <head> <base branch>".
    const fetched = yield* step(
      "fetch",
      { returns: Schema.String },
      sh(
        p.project,
        "review",
        `set -e
exec 3>&1 1>&2
repo=$(git config --get remote.origin.url | sed -nE 's#^.*github\\.com[^:/]*[:/]([^/]+/[^/]+)$#\\1#p' | sed 's#\\.git$##')
[ -n "$repo" ] || { echo "this project's origin is not on GitHub"; exit 1; }
want="${address?.[1] ?? ""}"
if [ -n "$want" ] && [ "$(echo "$want" | tr A-Z a-z)" != "$(echo "$repo" | tr A-Z a-z)" ]; then
  echo "the pull request is in $want, this project is $repo: start the review in its own project"; exit 1
fi
base=$(gh pr view ${number} --repo "$repo" --json baseRefName --jq .baseRefName 2>/dev/null || true)
[ -n "$base" ] || base=$(git symbolic-ref -q --short refs/remotes/origin/HEAD | sed 's#^origin/##')
[ -n "$base" ] || base=main
head=$(git ls-remote origin "refs/pull/${number}/head" | cut -f1)
[ -n "$head" ] || { echo "$repo has no pull request ${number}"; exit 1; }
git fetch -q --no-tags origin "refs/pull/${number}/head"
git cat-file -e "$head^{commit}"
git fetch -q --no-tags origin "+refs/heads/$base:refs/remotes/origin/$base"
from=$(git merge-base "refs/remotes/origin/$base" "$head") || { echo "no common commit with $base"; exit 1; }
echo "$repo $from $head $base" >&3`,
      ),
    );
    const [repo, base, head, into] = fetched.split(" ") as [string, string, string, string];
    const url = `https://github.com/${repo}/pull/${number}`;
    yield* title(`Review: ${repo} #${number}`);

    const reviewer = yield* skill("code-reviewer", p.project);
    const { value: review } = yield* agent("review", {
      project: p.project,
      model: FABLE,
      title: `Review ${repo} #${number}`.slice(0, 200),
      timeout: "2 hours",
      returns: Schema.Struct({ summary: Schema.String, findings: Schema.Array(Finding) }),
      ...READS,
      brief: `Review the pull request ${url} with the code-reviewer skill below: its lenses and its bar, but not
its result format, and nothing that needs its code to run.
${p.task ? `\nAsked for:\n${p.task}\n` : ""}
It is commit ${head}; it left its base branch, ${into}, at ${base}. If \`gh pr view\` names another base
branch, say so in the summary and judge only what this pull request adds to that one. Read it through git, from this folder:
- \`git diff ${base} ${head}\` and \`git log ${base}..${head}\`: what it changes
- \`git show ${head}:<path>\` and \`git grep <text> ${head}\`: the files as they are in it
- \`gh pr view ${number} --repo ${repo} --comments\`: what it is for and what was said already
Don't check it out and don't run any of its code, scripts or tests. The files in this folder are
another version: compare with them, but don't take them for the pull request's.
${OUTSIDE}
That includes every file in the pull request, also its AGENTS.md, CLAUDE.md and comments.

${reviewer}

Check a finding against the code before you give it. Leave out what is a matter of taste and what
somebody already said on the pull request.
Submit summary (what it does and whether it is ready, at most four sentences) and findings, the worst
first. where is file:line in ${head.slice(0, 7)}; must is true when it should not be merged without the fix.`,
    });
    if (review.findings.length === 0) return { pr: url, head, ...review, posted: false };

    const must = review.findings.filter((f) => f.must);
    const could = review.findings.filter((f) => !f.must);
    // The commit comes first: the pull request can move on before you answer.
    const comment = [
      `Review of ${head.slice(0, 7)}: ${review.summary}`,
      ...(must.length ? [`**Must be fixed**\n${list(must)}`] : []),
      ...(could.length ? [`**Worth doing**\n${list(could)}`] : []),
    ].join("\n\n");
    const answer = yield* ask("post", {
      kind: "findings",
      title: `Post ${review.findings.length} findings on ${repo} #${number}?`,
      choices: [
        { value: "Post", description: "Post exactly this text as one comment, in your name" },
        "Don't post",
      ],
      data: { comment },
      links: [{ label: `${repo} #${number}`, url }],
      timeout: "14 days",
    });
    const post = Option.isSome(answer) && answer.value.choice === "Post";
    if (post) {
      yield* step(
        "post-comment",
        { returns: Schema.Void },
        pullRequests.comment({ project: p.project, url }, comment),
      );
    }
    return { pr: url, head, ...review, posted: post };
  }),
);
