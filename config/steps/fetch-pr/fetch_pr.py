"""fetch-pr: bring one pull request's commits into the project, for review-pr to read through git.

Commits, not a checkout: the pull request's files never lie where an agent or a tool would load them
(instructions, hooks, filters). The request names the pull request by its address, or by number for the
project's own repo. Uses the pack's GitHub token when there is one (lib/forge/github.py); a public repo
needs none. Writes pr-info.json: {repo, number, url, head, base, base_branch}.

Env (from the driver): REPO_ROOT, STATE_YAML_PATH, ORCHESTRATOR_ARTIFACTS_DIR, and on a re-run after a
question ORCHESTRATOR_USER_ANSWER.
"""

from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "lib" / "forge"))
import github  # noqa: E402


def named(text: str) -> tuple[str | None, str] | None:
    """(owner/name or None, number) of the pull request `text` names."""
    m = re.search(re.escape(github.web_base()) + r"/([\w.-]+/[\w.-]+)/pull/(\d+)", text)
    if m:
        return m.group(1), m.group(2)
    m = re.search(r"\b(?:PR|pull request)\s*#?(\d+)\b", text, re.IGNORECASE) or re.search(r"(?:^|\s)#(\d+)\b", text)
    m = m or re.fullmatch(r"\s*(\d+)\s*", text)
    return (None, m.group(1)) if m else None


def main() -> int:
    repo, art = os.environ.get("REPO_ROOT", ""), os.environ.get("ORCHESTRATOR_ARTIFACTS_DIR", "")
    state = json.loads(Path(os.environ["STATE_YAML_PATH"]).read_text(encoding="utf-8"))
    pr = named(os.environ.get("ORCHESTRATOR_USER_ANSWER", "")) or named(str(state.get("user_input") or ""))
    if not pr:
        return github.ask("Which pull request? Give its address or its number.")
    slug = github.repo_slug(repo)
    if not slug:
        return github.emit({"status": "failed", "outputs": {"reason": f"origin of {repo} is not a GitHub repo"}})
    own, (wanted, number) = "/".join(slug), pr
    if wanted and wanted.lower() != own.lower():
        reason = f"the pull request is in {wanted} and this project is {own}: start the review in its own project"
        return github.emit({"status": "failed", "outputs": {"reason": reason}})
    tok, url = github.token(), github.remote_url(*slug)
    try:
        github.check_repo_config(repo)
        env = github.auth_env(tok) if tok else {**os.environ, "GIT_TERMINAL_PROMPT": "0"}
        branch = None
        if tok:
            branch = github.api(tok, "GET", f"/repos/{own}/pulls/{number}")["base"]["ref"]
        if not branch:
            out = github.git(repo, "ls-remote", "--symref", url, "HEAD", env=env)
            m = re.search(r"ref: refs/heads/(\S+)\s+HEAD", out)
            branch = m.group(1) if m else "main"
        ref = f"refs/orchestrator/pr-{number}"
        github.git(repo, "fetch", "--no-tags", url, f"+refs/pull/{number}/head:{ref}", env=env)
        github.git(repo, "fetch", "--no-tags", url, f"+refs/heads/{branch}:refs/remotes/origin/{branch}", env=env)
        head = github.git(repo, "rev-parse", ref)
        base = github.git(repo, "merge-base", f"refs/remotes/origin/{branch}", head)
    except (github.ForgeError, KeyError, TypeError) as e:
        hint = "" if tok else f" A private repo needs a token at {github.token_file()}."
        return github.emit({"status": "failed", "outputs": {"reason": f"could not fetch {own}#{number}: {e}.{hint}"}})
    info = {
        "repo": own,
        "number": int(number),
        "url": f"{github.web_base()}/{own}/pull/{number}",
        "head": head,
        "base": base,
        "base_branch": branch,
    }
    path = Path(art) / "pr-info.json"
    path.write_text(json.dumps(info, indent=2) + "\n", encoding="utf-8")
    return github.emit({"pr_info": str(path)})


if __name__ == "__main__":
    sys.exit(main())
