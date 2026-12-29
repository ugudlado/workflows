# Projects

A Pi Roam page with one row for every project: CI on the default branch, pull requests waiting for you and a link to
what to do next. It reads GitHub itself; it needs nothing else running.

## Set up

On the Pi's machine, as the Pi's user, write one read-only fine-grained token a line to
`~/.config/projects-board/token` (mode 0600). A fine-grained token reaches one owner, so make one for your account and
one for each organization, with repository permissions **Actions: read** and **Pull requests: read** (Metadata comes
with them).

Optional, `~/.config/projects-board/config.json`: `{ "only": ["owner/name"], "hide": [], "days": 90 }`. With `only`, the
board holds those repositories; without it, every one pushed to in `days` days. Forks and archived ones are left out. Each token lists its 100 most recently pushed repositories.

## Limits

- **Fix CI** opens a new chat with the problem written in; you pick where it works and send. It replaces any unsent text
  in that place's new-chat box, and the written text stays there if you go Back without sending. The agent can only fix what its machine can reach on GitHub.
- Pull requests that are not drafts count as waiting on you.
- CI is GitHub Actions only.
- Chats and runs that wait for you are on the Work page.
- GitHub is asked at most every 5 minutes, or on Refresh.
