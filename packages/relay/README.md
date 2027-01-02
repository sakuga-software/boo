# boo-relay

The relay receives the webhooks of a GitHub App and sends them to the `boo` watches as a stream of
server-sent events. With the relay, a watch reads a pull request again only when GitHub says that it
changed, so the polling stops to use the rate limit of your `gh` token.

Each event names what changed (`owner/repo`, the pull request number or the head commit, the event
type) and carries in `data` the fields of the webhook that the watch needs to update its row with no
read of GitHub: the state, head and requested reviewers of a pull request, the author, state and text
of a review or a comment, the state and conclusion of a check, a status or a workflow run. The values
are the ones of the webhook. The access filter below decides who gets these fields.

## What it does

| Route                | Who calls it | What it does                                                                                                                                     |
| -------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /`              | `boo`        | Gives the client id of the App and its install URL.                                                                                              |
| `POST /webhooks`     | GitHub       | Checks the signature, keeps the fields that the watch needs, and sends them to the streams.                                                      |
| `POST /sessions`     | `boo`        | Takes the user token of the App from the device flow, checks that it belongs to the App, and gives a session token.                              |
| `DELETE /sessions`   | `boo`        | Deletes the session.                                                                                                                             |
| `GET /installations` | `boo`        | The installations of the App that the user can read. `canMerge`, `canRerun`, `canAsk`: the installation accepted the permissions of this action. |
| `GET /events`        | `boo`        | The stream of the changes in the repositories that the user can read through the App.                                                            |
| `GET /state`         | `boo`, app   | The reports of the user, with the keys of `boo --json`, plus `cursor` and `at`.                                                                  |
| `GET /state/events`  | `boo`, app   | The stream of the changes of these reports, in the vocabulary of `boo --watch --events`, `id` = the cursor.                                      |
| `GET /settings`      | `boo`, app   | The watch config of the user: `{ "org", "settings" }`. With no config, the defaults.                                                             |
| `PUT /settings`      | `boo`, app   | Replaces the watch config of the user (the last write wins), and reads its list of pull requests again.                                          |
| `POST /devices`      | app          | Records the Expo push token of the phone of the session: `{ "token": "ExponentPushToken[…]" }`.                                                  |
| `DELETE /devices`    | app          | Deletes the push token of the session: the phone gets no more push notifications.                                                                |
| `GET /pull`          | app          | What to read before a merge. See [Read from the phone](#read-from-the-phone).                                                                    |
| `POST /merge`        | app          | Merges a pull request with the token of the user. See [Merge from the phone](#merge-from-the-phone).                                             |
| `POST /rerun`        | app          | Runs the failed jobs of a pull request again. See [Act from the phone](#act-from-the-phone).                                                     |
| `POST /ask`          | app          | Asks a reviewer for a new pass. See [Act from the phone](#act-from-the-phone).                                                                   |
| `GET /healthz`       | the host     | `{ "ok": true, "streams": <count> }`.                                                                                                            |

A stream gets a change only for a repository that its user can read through the installations of the
App. The relay reads that list with the token of the user, keeps it for 30 minutes, and reads it again
at once after an `installation`, `installation_repositories`, `member`, `membership`, `organization` or
`repository` webhook. During that new read, and if GitHub fails to give the list for an hour, the stream gets no change:
a repository that left an installation must not send one more. The safety poll of the watch covers
that time, and the stream sends `event: reset` when the access is valid again, so the watch reads
all. A resume with `Last-Event-ID` while the access is not valid gets a reset too. One relay can serve several people and several organizations.

## The state of the pull requests

With the key of the App (`GITHUB_APP_ID` and `GITHUB_APP_PRIVATE_KEY`), the relay keeps the last state of
each pull request that a user follows, so that several clients (several `boo` on several machines, the
mobile app) do not each read GitHub. Without the key, the relay only relays the webhooks, and
`/settings` answers 503.

- **What a user follows.** `PUT /settings` takes the settings file of `boo` (`authors`, `repos`,
  `mergePolicy`, `customBots`, `drafts`…) with `org` beside it: the login of an organization or an
  account, or `""` for every account where the App is installed. A repository named without its owner
  takes `org`. `@me` is the user of the session. The settings belong to the GitHub login, not to the
  session: every client of the user sees the last write.
- **The list.** The relay searches the open pull requests of each author, in each installation of the
  App that the config names. It reads the lists again every 10 minutes, after `PUT /settings`, and
  after a `pull_request` webhook that can add one (opened, reopened, ready for review…). A pull request
  that leaves the search gets one more read before it leaves the list, so a merge with no webhook still
  shows. At its start, the relay reads every pull request of the lists again: a change during the stop
  gave no webhook.
- **The reads.** A pull request gets a first GraphQL read when a user starts to follow it, then one
  read 2 seconds after each burst of webhooks that name it, or its head commit. A pull request is read
  once for all the users that follow it. The reads use the installation tokens of the App: they count
  on the limit of the installation, not of a user, and they work when no user is signed in.
- **The storage.** `state.db` in `RELAY_DATA_DIR`, a SQLite database (`node:sqlite`). It holds the watch
  config of each user and the last read of each pull request, with the text of its description, its
  reviews and its comments. A read for a user gives only the repositories that the user reads through
  the App.
- **The reports.** `GET /state` gives `{ "cursor", "at", "reports" }`. `reports` is the output of
  `boo --json` (see the automation docs) for the pull requests that the user follows, computed on the
  relay by `buildReport` of core, in the repositories that the user reads through the App now. The
  relay knows no local Claude Code session, so `agent.session` is null. A pull request whose read
  failed keeps its last read that worked; with none, it is in the `error` state. `cursor` changes each
  time a report changes (not when only `idleMinutes` grows), and after a restart of the relay. The
  reports are computed again after each read, after each change of the list or the settings, and every
  minute, for the states that depend on time: a CodeRabbit wait that ends, a pull request that stalls.
- **The stream of the reports.** `GET /state/events` sends each change of the reports as a server-sent
  event, with the vocabulary of `boo --watch --events` (`state`, `head`, `review`, `check`, `findings`,
  `policy`, `left`, `comment`, `review-request`…) as the event name, the JSON line of the watch as
  `data`, and the cursor of `GET /state` as `id`. A report that changed with no event of its own (it
  stalls, its CodeRabbit note changes) gives a `snapshot` event with the whole report. As in the watch of
  the CLI, the comments that a pull request already has when the user starts to follow it give no
  `comment` event: only the later ones do. The stream
  starts with `event: ready` and the current cursor. A client reads `GET /state`, then opens the stream
  with its cursor in `Last-Event-ID`: it gets the changes after that cursor. If the relay cannot give
  them all (another boot of the relay, or a cursor older than the last 200 changes), it sends
  `event: reset` with the current cursor, and the client reads `GET /state` again. As on `/events`, the
  stream gets only the repositories that the user reads, and a reset after a time with no valid access.
- **The retention.** The relay deletes a pull request, with its text, 7 days after it is merged or
  closed, or 7 days after nobody follows it any more. The check runs at start and every hour.
- **The history.** For the statistics, the relay keeps a history of the pull requests of each user,
  in its own tables of `state.db`, so the purge above does not delete it:
  - a summary of each pull request: author, agent, first time seen, last state, merge time and who
    merged, close time, count of reviews and of checks that turned red;
  - the events of each pull request, in the vocabulary of `boo --watch --events`: `entered`, `state`,
    `head`, `review` (reviewer, mark, verdict, score), `check`, `left` (with `mergedBy`), `restack`.

  The history keeps no text that a person wrote: no comment, no review body. The relay deletes an
  event older than `RELAY_HISTORY_DAYS` (90 by default), and the summary of a pull request with no
  change for that time. The first time seen is the first time the relay computed the pull request for
  the user, not its creation on GitHub.

## Push notifications

With the state of the pull requests, the relay sends a push notification to the phones of a user when
one of their pull requests changes to one of these states: ready to merge, changes requested, checks
failing, conflicts, merged, or when it starts to stall.

- **The phones.** The mobile app sends its Expo push token with `POST /devices` and its session token.
  A session keeps one token: a new token replaces the old one, and a token that another session had
  moves to this one. `DELETE /devices` and `DELETE /sessions` delete the token of the session. The
  tokens are in `state.db`, with the hash of their session, never with the session token.
- **The switches.** The key `push` of the settings turns a state off: `{ "push": { "merged": false } }`.
  A state that the key does not name is on. The settings live on the relay (D6), so the phone and the
  CLI edit the same switches.
- **What changed.** `diffReports` of core decides, through the events of the stream of the reports: a
  `state` or `left` event, or a pull request that starts to stall. A pull request that enters the list,
  or enters it again, gives no notification: its state then is the start of the next change. A pull
  request that leaves the list during the window gives nothing.
- **No spam.** The changes of a user wait 30 seconds (`RELAY_PUSH_WINDOW_MS`), then go out together:
  one notification for each pull request with its last state, or one notification that counts them
  if there are more than three. A pull request that goes back to its state of before the window gives
  nothing.
- **No duplicate.** `state.db` keeps, for each user and each pull request, the last state that the
  notifications saw. A change gives a notification only if it differs from it. After a restart, the
  relay compares the first reports with these states: it sends nothing twice, and a change during the
  stop gives its notification once.
- **The access.** A phone gets a pull request only if its session reads the repository through the
  App, as on `GET /state`. A session that expired loses its phone. Just before each request to Expo,
  the relay checks that each token still belongs to the session whose access it read: a phone that
  signs out, or signs in as another user, meanwhile gets nothing.
- **No second try.** The state of a change is recorded before the send. A change that the relay cannot
  deliver (GitHub cannot give the access of the session, Expo does not answer) is not sent again: a
  second try could ring twice, and the next change rings as usual.
- **Expo.** The relay posts to the Expo push service with `fetch`, in chunks of 100. It deletes a
  token at once when its ticket answers `DeviceNotRegistered`, and 15 minutes later when its receipt
  does. No second try: a request that ran out of time can still be delivered.
- **A tap** opens `boo://pull/<owner>/<repo>/<number>`, the screen of the pull request in the app.

### Snooze, work hours and recaps (BOO-35)

The key `quiet` of the settings holds the pushes of a user:

```json
{
  "quiet": {
    "snoozeUntil": "2026-11-21T17:00:00Z",
    "through": ["ready"],
    "workHours": { "days": [1, 2, 3, 4, 5], "start": "09:00", "end": "18:00", "timeZone": "Europe/Paris" }
  }
}
```

- **The hold.** Before `snoozeUntil`, or outside `workHours` (the days go from 0, Sunday, to 6), the
  relay sends nothing. It keeps each change in `state.db` (`push_held`). The states of `through` still
  go out at once.
- **The recaps.** The relay checks the holds every minute. The recap is one notification for each phone:
  the title gives what needs the user and what is ready to merge, the body names them, then the count of
  the merges. A recap with nothing in it is not sent. A tap opens `boo://day`.
  - At the end of the work hours (in the next 30 minutes, for a relay that restarts), the recap of the
    day, once a day. It also empties the held changes, so a snooze that ends then gives no second recap.
    A snooze that runs past the end of the work hours holds this recap too: the end of the snooze sends
    one recap.
  - At the end of a hold, the recap of the hold. On a Monday after a hold of more than 36 hours, its
    title starts with "Over the weekend". The day comes from the zone of the work hours: with no work hours, no recap says it.
- **`GET /quiet`** gives `{ "holding", "held" }`: the relay holds the pushes now, and the count of the
  changes that wait for the recap.
- **`GET /state/day?date=YYYY-MM-DD&tz=<IANA zone>`** gives the work of one day of the user, from the
  history (BOO-9): the pull requests merged that day in the repositories that the session reads, with
  their agent, their size (`changes`, null after the relay deletes the pull request), their count of reviews and
  their first time on the relay, the count of the day before
  (`previousMerged`), the reviews and the red checks of the day, and the start of the history
  (`historySince`).

## Read from the phone

`GET /pull?repo=owner/name&number=N` gives what a person reads before a merge:
`{ "repo", "number", "head", "body", "media", "files", "moreFiles" }`.

- `body` and `media` come from the last read of the relay. `media` holds the recordings and the pictures
  that the comments and the description link, the newest comment first. The SVG badges are not in it.
- `files` comes from GitHub at each request, with the user token of the session: the path, the status,
  the counts of lines and the patch. The relay keeps no patch. It gives the first 300 files
  (`moreFiles` says that there are more), 24,000 characters of each patch and 600,000 in all. `cut` says
  that a patch is not complete. A binary file has `"patch": null`.
- After a push, `body` and `media` can be older than `files` until the relay reads the pull request again. The
  list of `GET /state` is then late too: its `headSha` is not `head`. The phone compares the two, says that a
  commit came, and gives no merge button until they are the same.
- `head` is the head commit of these files. The phone gives it to `POST /merge`: GitHub refuses the merge
  if a push came after the read.
- A repository that the user does not read, or a pull request that the relay does not follow, gets 404
  with `"code": "no-pull"`. 502 if GitHub fails.

## Read a pull request that left the list

`GET /report?repo=owner/name&number=N` gives `{ "report" }`, with the keys of a report of `GET /state`, for any pull
request that the relay still has: 7 days after its merge. The list gives a merged pull request with no reviewer and
no check. This report keeps the ones of its last commit, so the phone shows the score and the checks that it had.
The refusals are the ones of `GET /pull`. The relay does not read GitHub for it.

## Merge from the phone

`POST /merge` takes `{ "repo": "owner/name", "number", "method": "squash" | "merge" | "rebase",
"deleteBranch", "sha" }`. `sha` is the head commit that the person saw: if a push came after it,
GitHub refuses the merge.

- **The token.** The relay merges with the user token of the session, never with a token of an
  installation. GitHub records the user as the author of the merge, and the rights of the user apply:
  a user that cannot merge on GitHub cannot merge through the relay.
- **The access.** The repository must be one that the user reads through the App. Any other
  repository gets 404.
- **The branch.** With `deleteBranch`, the relay deletes the head branch after the merge, only if the
  branch is in the same repository. It leaves the branch of a fork. A failed delete does not fail the
  merge: the answer says `branchDeleted: false`.
- **The answers.** 200 `{ "merged": true, "sha", "branchDeleted" }`. 403 `{ "error", "code": "no-write" }`
  if the App has no write permission. 409 `{ "error" }` with the words of GitHub if GitHub refuses the
  merge: a rule of the branch protection, a head that moved, conflicts. 502 if GitHub fails.
- After a merge, the relay reads the pull request again at once: the list and the push notifications
  do not wait for the webhook.

## Act from the phone

`POST /rerun` takes `{ "repo", "number", "sha" }`. `POST /ask` takes the same keys and `"reviewer"`, a login of
the `reviewers` of the report. `sha` is the head commit that the person saw.

- **What the phone cannot choose.** The relay finds the workflow runs in its own read of the head commit, and
  writes the text of the comment itself. So a stolen session cannot run another workflow, or post free text.
- **The rights.** Before each action, the relay reads on GitHub, with the token of the user, if this user can
  push to the repository, and the head of the pull request. If GitHub does not answer, nothing runs. Then the
  action uses the same token: GitHub records the user as its author.
- **`/rerun`** runs the failed jobs of each failed workflow run again, and the jobs that depend on them. A check
  that is not a job of GitHub Actions cannot run again. 202 `{ "jobs", "refused" }`: the names of the failed jobs
  that start, and the words of GitHub if it refused a part of them.
- **`/ask`** posts the command of the bot (`@kento-review review`), or makes the review request of GitHub for
  Copilot and for a person. A bot of `customBots` gets `@<its login> review`, and only if its `mention` is its
  login. 202 `{ "reviewer", "how" }`.
- **`GET /state`** gives `ask` on each reviewer: `can` says if the relay can ask it now, and `last` gives the last
  ask by comment and its outcome. A bot that reviewed the head commit has `can: false`.
- **The refusals** have a `code`: `bad-request` (400), `no-right` (403, the user cannot write), `no-write` (403,
  the App has no permission), `no-pull` and `no-reviewer` (404), `moved`, `nothing`, `too-soon`,
  `unknown-reviewer` and `refused` (409, `error` has the words of GitHub), `github` (502). A 404 with no code is a
  relay with no such route.

## Limits

- The relay keeps the last 10 000 events in memory, and at most 64 MB of them: an event carries the
  text of a review or a comment. A watch that reconnects sends `Last-Event-ID` and
  gets the events that it missed. After a restart of the relay, or after a long cut, the watch gets
  `event: reset` and must read all its pull requests again.
- GitHub can deliver a webhook late or not at all. The watch must keep a slow poll as a safety net.
- A `status`, and a check of a pull request from a fork, give only the head commit: the watch finds
  the pull request from the commit.
- Some facts are in no webhook, so the watch must still read them from GitHub: the mergeable state
  (GitHub computes it after the delivery and often leaves it out), the list of changed files, the
  time of the head commit, and the checks of the base branch.

## Create the GitHub App

In the settings of your organization (or of your account): **Developer settings → GitHub Apps → New
GitHub App**.

- **Homepage URL**: the URL of your relay.
- **Callback URL**: leave empty. `boo setup-webhooks` uses the device flow.
- **Enable Device Flow**: on.
- **Expire user authorization tokens**: on is supported. The relay keeps the refresh token, encrypted.
- **Webhook URL**: `https://<your relay>/webhooks`. **Webhook secret**: a long random value.
- **Repository permissions**:
  - **Read and write**: Pull requests, Contents. The merge from the phone needs them: GitHub merges
    with Pull requests write, and deletes the branch with Contents write. With read-only, the relay
    works, but `POST /merge` answers 403 `no-write`. `POST /ask` needs Pull requests write.
  - **Read-only**: Issues, Checks, Commit statuses, Actions, Metadata. `POST /rerun` needs Actions
    **write**, which also lets the App start, stop, turn off and delete workflow runs. Without it,
    `/rerun` answers 403 `no-write`, and the rest works.

  GitHub refuses the `issue_comment` event without Issues: the comments of a pull request come
  through it. The read of a pull request needs Contents: the head commit (its checks and its time),
  the commit of each review and the commit of the base branch are git objects, and with no Contents
  GitHub answers « Resource not accessible by integration ». The relay writes nothing but a merge, the
  delete of its branch and the two [actions of the phone](#act-from-the-phone): `boo` still posts with your `gh` token.

- After a change of the permissions, an owner accepts the update on each installation. Then restart
  the relay: an installation token keeps the permissions of its creation for one hour. The user tokens
  need no new sign-in: GitHub checks a user token against the permissions that the installation
  accepted, at each request.
- **Organization permissions**: Members, read-only, to get the `membership` and `organization`
  events.
- **Subscribe to events**: Pull request, Pull request review, Pull request review comment, Pull
  request review thread, Issue comment, Check run, Check suite, Status, Workflow run, Member,
  Membership, Organization, Repository.
- **Where can this GitHub App be installed?**: any account, if other people use your relay.

Then note the **Client ID** and the **App ID**, generate a **client secret** and a **private key**,
and note the **slug** of the App (the end of `github.com/apps/<slug>`). The private key lets the relay
read the pull requests with the tokens of the installations; without it, the relay only relays the
webhooks.

To install the App on an organization, you must be an owner of the organization. A member can only
request the installation, and an owner approves it.

## Run the relay

| Variable                   | Value                                                                                                                                      |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `GITHUB_APP_CLIENT_ID`     | The Client ID of the App.                                                                                                                  |
| `GITHUB_APP_CLIENT_SECRET` | A client secret of the App. The relay checks the tokens and refreshes them with it.                                                        |
| `GITHUB_APP_SLUG`          | The slug of the App.                                                                                                                       |
| `GITHUB_WEBHOOK_SECRET`    | The webhook secret of the App.                                                                                                             |
| `RELAY_ENCRYPTION_KEY`     | A long random value. It encrypts the GitHub tokens in the sessions file. If you change it, every user must run `boo setup-webhooks` again. |
| `GITHUB_APP_ID`            | The App ID. With `GITHUB_APP_PRIVATE_KEY`, the relay keeps the state of the pull requests.                                                 |
| `GITHUB_APP_PRIVATE_KEY`   | The private key of the App, in PEM. In one line, write `\n` for each line break.                                                           |
| `GITHUB_API_URL`           | `https://api.github.com` by default.                                                                                                       |
| `RELAY_DATA_DIR`           | The folder of `sessions.json` and `state.db`. `/data` in the image. Keep it on a volume.                                                   |
| `PORT`                     | `3000` by default.                                                                                                                         |
| `EXPO_ACCESS_TOKEN`        | Optional. An access token of Expo, if the Expo project turns on the enhanced security of push notifications.                               |
| `EXPO_PUSH_URL`            | `https://exp.host` by default. A test points it to a fake Expo push service.                                                               |
| `RELAY_PUSH_WINDOW_MS`     | The time that the changes of a user wait before their push notifications go out. `30000` by default.                                       |
| `RELAY_HISTORY_DAYS`       | The days that the history of the pull requests stays, for the statistics. `90` by default.                                                 |

With Docker, from the root of the repository:

```sh
docker build -f packages/relay/Dockerfile -t boo-relay .
docker run -d --name boo-relay -p 3000:3000 -v boo-relay-data:/data \
  -e GITHUB_APP_CLIENT_ID=... -e GITHUB_APP_CLIENT_SECRET=... -e GITHUB_APP_SLUG=... \
  -e GITHUB_WEBHOOK_SECRET=... -e RELAY_ENCRYPTION_KEY=... \
  boo-relay
```

On Dokploy: an application from this repository, build type Dockerfile, Dockerfile path
`packages/relay/Dockerfile`, build context `.`, the variables above, a volume mounted on `/data`, and a
domain with HTTPS on port 3000.

Put the relay behind HTTPS: GitHub sends the webhooks there, and `boo` sends the session token in each
request. A proxy in front of the relay must not hold the event stream in a buffer and must not cut a
connection that stays open for hours.

## Develop

```sh
pnpm --filter @sakuga-software/boo-relay test
pnpm --filter @sakuga-software/boo-relay dev   # with the variables above
```
