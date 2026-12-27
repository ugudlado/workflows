"""fetch-pr and post-review: how a request names its pull request, the commits it brings in, and that exactly the
approved text is posted. A bare repo and a local HTTP server stand in for GitHub (see test_forge_steps.py)."""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from test_forge_steps import TOKEN, FakeGitHub, gh, git  # noqa: F401 - gh is a fixture

STEPS = Path(__file__).resolve().parents[1] / "steps"


@pytest.fixture
def project(tmp_path, gh):  # noqa: F811
    web = tmp_path / "gh"
    bare = web / "o" / "r.git"
    bare.mkdir(parents=True)
    git(bare, "init", "-q", "--bare", "-b", "main")
    repo = tmp_path / "repo"
    repo.mkdir()
    git(repo, "init", "-q", "-b", "main")
    (repo / "a.txt").write_text("a\n")
    git(repo, "add", ".")
    git(repo, "commit", "-qm", "one")
    git(repo, "remote", "add", "origin", f"file://{web}/o/r.git")
    git(repo, "push", "-q", "origin", "main")
    base = git(repo, "rev-parse", "HEAD")
    git(repo, "checkout", "-q", "-b", "theirs")
    (repo / "a.txt").write_text("b\n")
    git(repo, "commit", "-qam", "two")
    head = git(repo, "rev-parse", "HEAD")
    git(repo, "push", "-q", "origin", "HEAD:refs/pull/41/head")
    git(repo, "checkout", "-q", "main")
    git(repo, "branch", "-qD", "theirs")
    art = tmp_path / "artifacts"
    art.mkdir()

    def step(name: str, request: str, token: str | None = None) -> dict:
        state = tmp_path / "state.yaml"
        state.write_text(json.dumps({"user_input": request}))
        secret = tmp_path / "token"
        if token:
            secret.write_text(token)
        env = {
            **os.environ,
            "REPO_ROOT": str(repo),
            "STATE_YAML_PATH": str(state),
            "ORCHESTRATOR_ARTIFACTS_DIR": str(art),
            "ORCH_GITHUB_URL": f"file://{web}",
            "ORCH_GITHUB_API": gh,
            "ORCH_GITHUB_TOKEN_FILE": str(secret),
        }
        script = STEPS / name / f"{name.replace('-', '_')}.py"
        out = subprocess.run([sys.executable, str(script)], env=env, capture_output=True, text=True, check=True)
        return json.loads(out.stdout)

    return step, art, repo, web, base, head


@pytest.mark.parametrize("request_text", ["look at PR 41", "pull request #41 please", "file://{web}/o/r/pull/41"])
def test_fetches_the_named_pull_request_without_a_checkout(project, request_text):
    step, art, repo, web, base, head = project
    step("fetch-pr", request_text.format(web=web))
    info = json.loads((art / "pr-info.json").read_text())
    assert (info["number"], info["head"], info["base"], info["base_branch"]) == (41, head, base, "main")
    assert (repo / "a.txt").read_text() == "a\n", "the project's files stay as they were"


def test_asks_when_no_pull_request_is_named_and_refuses_another_repo(project):
    step, _, _, web, _, _ = project
    assert step("fetch-pr", "review it")["status"] == "await_input"
    assert "its own project" in step("fetch-pr", f"file://{web}/x/y/pull/41")["outputs"]["reason"]


def test_posts_exactly_the_approved_text(project):
    step, art, *_ = project
    (art / "pr-info.json").write_text(json.dumps({"repo": "o/r", "number": 41}))
    (art / "review-comment.md").write_text("Review of abc: fine.\n")
    assert step("post-review", "")["status"] == "await_input", "no token: it asks"
    step("post-review", "", TOKEN)
    method, path, body, _ = FakeGitHub.calls[-1]
    assert (method, path, body) == ("POST", "/repos/o/r/issues/41/comments", {"body": "Review of abc: fine.\n"})
