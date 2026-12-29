---
title: Keys and mouse
description: The keys and the mouse of the full-screen watch.
---

With `--watch` in a terminal, the tool opens in full screen and takes keys and mouse clicks. The
counts and the action bar stay at the bottom of the window. Piped or scheduled runs stay as they are.

The action bar has three levels. The main set shows open, merge, refresh, the hidden pull requests,
the order of the list, the pin, the snooze, the commands for the agent and the settings. `b` or `Space` shows the list of the review bots. `a`
shows the commands for the agent. The key of a bot opens the menu of that bot, with its commands.
`←` or `Space` goes back one level, and `Esc` goes back to the main set. In the main set, `→` and
`←` unfold and fold the selected pull request.

A key of a bot or of a command works only at the level that shows it, so two bots can use the same
key. The keys of the main set work at every level, except `r`, `s`, `p` and `z`: in the bot levels, they
belong to the bots.

| Key                | Action                                                                              |
| ------------------ | ----------------------------------------------------------------------------------- |
| `↑` `↓` or `k` `j` | select a pull request (the mouse wheel does it too)                                 |
| `Enter` or `o`     | open the pull request in the browser                                                |
| `e`                | unfold or fold the selected pull request, in the main set only                      |
| `→`                | unfold the selected pull request                                                    |
| `←`                | fold the selected pull request; in another level, go back one level                 |
| `m`                | merge the pull request: the arrows pick squash, merge or rebase in the question     |
| `r`                | read the list and every pull request again now, in the main set only                |
| `h`                | show or hide the merged, closed, draft and snoozed pull requests                    |
| `/`                | filter the list: type words of the title, repo#number, branch, state or agent       |
| `s`                | sort the list by update, name, repository, status or creation, in the main set only |
| `p`                | pin or unpin the selected pull request at the top of the list, in the main set only |
| `z`                | snooze the selected pull request for 1 h, or wake it, in the main set only          |
| `Ctrl` + `Z`       | choose the time of the snooze, in the main set only                                 |
| `a`                | show the commands for the agent, in the main set only                               |
| `,`                | open the settings                                                                   |
| `b` or `Space`     | show the list of the review bots; `Space` goes back one level in another level      |
| `Esc`              | go back to the main set; in the main set, clear the filter                          |
| `q`                | quit                                                                                |

In the list of the review bots:

| Key | Menu       | Commands                                                                                                                                                                                                                      |
| --- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `r` | CodeRabbit | `r` posts `@coderabbitai review`, `f` posts `@coderabbitai full review`, `a` posts `@coderabbitai approve` (resolve the CodeRabbit threads, then approve), `s` posts `@coderabbitai resolve` (resolve the CodeRabbit threads) |
| `g` | Greptile   | `r` posts `@greptileai review`                                                                                                                                                                                                |
| `c` | Copilot    | `r` asks Copilot for a review (`gh pr edit --add-reviewer @copilot`, needs `gh` 2.88 or later)                                                                                                                                |
| `p` | PR-Agent   | `r` posts `/review` (PR-Agent reviews the pull request again), `i` posts `/improve` (PR-Agent suggests code changes on the lines)                                                                                             |

A command to a bot that takes its commands in a comment, such as CodeRabbit, Greptile or PR-Agent,
works only on a pull request that the bot reviews; the bar dims the bot and its commands on the other ones. Copilot gets a review request from GitHub and not a comment: a mention of
`@copilot` starts its coding agent. The detection of the reviewers keeps no list of bots, but the
list of the review bots does: only these four bots, and the bots that you add in the settings, have a
known command. A CodeRabbit post goes through the queue
of the automatic retries. A post to another bot goes at once, because it does not spend the
CodeRabbit quota.

Each post, each command for the agent and each merge asks for a confirmation: `y` or `Enter` confirms, `n` or `Esc` cancels. Before a merge,
the confirmation warns about a request for changes, a missing approval, a failing or running check,
a conflict, a protection rule, a branch behind its base, or a base that is not the default branch
(a stacked pull request). You can still merge: GitHub enforces the
protection rules anyway. The repository settings decide if GitHub deletes the branch. A click
selects a row, presses a button of the bar, or changes a line of the settings. The mouse mode takes over text selection: hold Shift or Option, depending on the terminal, to
select text. A merged or closed pull request accepts only `o`, and `--dry-run` disables every post,
every command for the agent and every merge.

While you type a filter, the list keeps each pull request that has all the words, in any order and
in any case. `↑` `↓` select a pull request, `Enter` keeps the filter and `Esc` clears it. The action
bar then shows the filter and the count of the pull requests that it keeps, such as `fail · 2/14`.

A pinned pull request shows `★` before its name and stays at the top of the list, in each order. The
settings keep the pins, and a pull request leaves them when it merges or closes.

A snoozed pull request leaves the list and the counts until its time, then comes back by itself.
`Ctrl` + `Z` opens the choice of the time: `←` `→` go from the minutes to the hours, the days and
the Mondays, `↑` `↓` give more or less, `Enter` snoozes and `Esc` cancels. A snooze in days ends at
9:00. `h` shows the snoozed pull requests, each with `⏾` and the end of its snooze, and `z` on one of
them wakes it. A snooze changes only the list: the automatic retries and the notifications go on.

The question of a merge shows the methods that the repository allows, with squash first, then merge,
then rebase. The arrows or a click pick another one. A merge queue can use its own method.
