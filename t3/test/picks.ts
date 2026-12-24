// Measures the picking text (../lib/types.ts) with the real model on the labelled requests in
// picks.json. Uses the `claude` CLI and its login; no API key. About a minute.
//
//   node t3/test/picks.ts          every request
//   node t3/test/picks.ts 3 17     only these numbers
//
// Each request is asked once; a miss is asked three more times and counts when at least two of those
// miss too. Exits 1 when any counts. "or" in an example is a second type that is right as well: the
// text leaves it open. A pick that names a second type makes `task` ask the owner; "asks" marks the
// ones where the example sees nothing to ask, which is a nuisance but not a miss.
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import * as os from "node:os";
import { TYPE_NAMES, pickBrief } from "../lib/types.ts";

type Example = { text: string; type: string; or?: string; ticket?: string };
type Pick = { type: string; orElse?: string; why?: string; name?: string; ticket?: string };

const MODEL = "claude-sonnet-5-5"; // SONNET in ../lib/dev.ts, which only loads inside JusCode
const AT_ONCE = 8;

const examples: Example[] = JSON.parse(readFileSync(new URL("./picks.json", import.meta.url), "utf8"));
const only = process.argv.slice(2).map(Number);

const pick = (text: string) =>
  new Promise<Pick>((resolve, reject) => {
    const brief = `${pickBrief(text)}

Reply with one JSON object and nothing else: {"type": string, "why": string, "orElse"?: string, "name": string, "ticket"?: string}`;
    const child = execFile(
      "claude",
      ["-p", "--model", MODEL, "--tools", "", "--strict-mcp-config", "--no-session-persistence"],
      { cwd: os.tmpdir(), timeout: 120_000 },
      (error, stdout) => {
        const json = /\{[\s\S]*\}/.exec(stdout)?.[0];
        if (error || !json) return reject(new Error(`claude: ${error?.message ?? stdout.slice(0, 300)}`));
        try {
          resolve(JSON.parse(json) as Pick);
        } catch (e) {
          reject(e as Error);
        }
      },
    );
    child.stdin?.end(brief);
  });

const right = (example: Example, got: Pick) =>
  (TYPE_NAMES as ReadonlyArray<string>).includes(got.type) &&
  [example.type, example.or].includes(got.type) &&
  (got.ticket || undefined) === example.ticket;
const shown = (got: Pick) =>
  `${got.type}${got.orElse ? ` or ${got.orElse}` : ""}${got.ticket ? ` (${got.ticket})` : ""}`;

const queue = examples
  .map((example, i) => ({ example, number: i + 1 }))
  .filter(({ number }) => only.length === 0 || only.includes(number));
const total = queue.length;
const lines: Array<{ number: number; line: string }> = [];
let failed = 0;
let asked = 0;

await Promise.all(
  Array.from({ length: AT_ONCE }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const { example, number } = next;
      const got = await pick(example.text);
      const needless = got.orElse !== undefined && example.or === undefined;
      if (needless) asked++;
      let verdict = needless ? "asks" : "ok  ";
      let note = shown(got);
      if (!right(example, got)) {
        const again = await Promise.all([1, 2, 3].map(() => pick(example.text)));
        const misses = again.filter((g) => !right(example, g)).length;
        verdict = misses >= 2 ? "MISS" : "ok? ";
        if (misses >= 2) failed++;
        note = `${[got, ...again].map(shown).join(", ")}; expected ${example.type}${example.ticket ? ` (${example.ticket})` : ""}. ${got.why ?? ""}`;
      }
      lines.push({ number, line: `${verdict} ${String(number).padStart(2)}  ${note}  <- ${example.text.slice(0, 70)}` });
    }
  }),
);

for (const { line } of lines.sort((a, b) => a.number - b.number)) console.log(line);
console.log(`\n${total - failed} of ${total} right; ${asked} would ask the owner needlessly. Model: ${MODEL}`);
process.exitCode = failed > 0 ? 1 : 0;
