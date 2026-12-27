"""post-review: post review-comment.md, exactly as approved, as one comment on the pull request.

Runs only after the person approved that text (the recipe's post_token). Uses the pack's GitHub token
(lib/forge/github.py); without one, or on a GitHub error, it asks instead of failing.

Env (from the driver): ORCHESTRATOR_ARTIFACTS_DIR, and on a re-run ORCHESTRATOR_USER_ANSWER.
"""

from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "lib" / "forge"))
import github  # noqa: E402

BY_HAND = "Post it yourself and answer with the comment's address."


def main() -> int:
    art = Path(os.environ.get("ORCHESTRATOR_ARTIFACTS_DIR", ""))
    by_hand = re.search(
        re.escape(github.web_base()) + r"/\S+/pull/\d+\S*", os.environ.get("ORCHESTRATOR_USER_ANSWER", "")
    )
    if by_hand:
        return github.emit({"comment_url": by_hand.group(0)})
    info = json.loads((art / "pr-info.json").read_text(encoding="utf-8"))
    text = (art / "review-comment.md").read_text(encoding="utf-8")
    tok = github.token()
    if not tok:
        return github.ask(
            f"No GitHub token at {github.token_file()}. Add one (Pull requests read/write on {info['repo']}) and "
            f"answer anything to retry, or: {BY_HAND}"
        )
    try:
        made = github.api(tok, "POST", f"/repos/{info['repo']}/issues/{info['number']}/comments", {"body": text})
        return github.emit({"comment_url": made["html_url"]})
    except (github.ForgeError, KeyError, TypeError) as e:
        return github.ask(f"The comment could not be posted: {e}. Fix it and answer anything to retry, or: {BY_HAND}")


if __name__ == "__main__":
    sys.exit(main())
