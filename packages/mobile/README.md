# boo mobile

The phone app of boo. It shows the state of the pull requests that the relay reads: the sign-in to
the relay, the list of the pull requests, the details of each one, and the settings.

- Expo SDK 57, [expo-router](https://docs.expo.dev/router/introduction/) with typed routes, and the
  React Compiler (`experiments` in `app.json`).
- Bundle id and Android package: `dev.sakuga.boo`.
- EAS project under the `sakuga-software` account. Updates use the fingerprint runtime policy.

## The files

```
src/
  app/         the routes of Expo Router: each file only names its screen
  features/    one folder for each subject, with its screens, its state, its logic and its tests
    activity/  block/  day/  pulls/  push/  quiet/  relay/  settings/
  navigation/  the tab bar
  ui/          the parts that any screen can use: the colors, the icons, the cards, the buttons
  config/      the tests of the configuration files
```

`features/pulls` has a folder for each part: `list`, `detail`, `read`, `jobs`, `merge`, and `state` for what comes from the relay.
A file uses a relative path in its own feature, and `@/` (which is `src/`) for the rest of the app.

## Run it on a computer

From the root of the repository:

```sh
pnpm install
cd packages/mobile
pnpm web     # in a browser, no native build
pnpm ios     # builds the dev client locally and opens it in the iOS simulator (needs Xcode)
```

`expo start` writes the types of the routes to `.expo/types/router.d.ts`. `pnpm typecheck` reads
them when they are there. Without them, `Href` accepts any string, so CI still checks the rest of the
types.

Core is TypeScript with ES module imports (`./bots.js` for `bots.ts`). `metro.config.js` drops the `.js`
of a relative import inside `packages/core/src`, so Metro finds the `.ts` file.

## Sign in to the relay

Before the sign-in, the home screen shows an example of a block (`welcome-block.tsx`), which the finger can turn, and what its
colors say. Its pieces are not pull requests.

The home screen signs in with the device flow of GitHub, on the relay of the settings. The code is the one of the CLI
(`connectRelay` and `closeRelaySession` in `packages/core/src/relay.ts`):

1. The screen shows a code. **Copy the code and open GitHub** copies it to the clipboard and opens
   `github.com/login/device` in the in-app browser (expo-web-browser). The person pastes the code
   there. The app polls GitHub through core meanwhile.
2. The app sends the GitHub token to the relay (`POST /sessions`) and keeps only the session token
   that the relay gives back. It goes to `expo-secure-store` (the iOS keychain, Android Keystore),
   readable on this phone only, after its first unlock.
3. If the user reads no installation of the App, the screen gives a link to install it, and waits
   for one. **Later** keeps the session without an installation; the account screen then shows the
   link again.
4. **Sign out** deletes the session on the relay (`DELETE /sessions`), then on the phone. A relay
   that does not answer keeps the session until it expires; the phone forgets it anyway.

### Which relay

`expo.extra.relayUrl` in `app.json` gives the relay. The default is the relay that Sakuga hosts,
`https://boo-relay.sakuga.dev` (`DEFAULT_RELAY` of core, also used when the key is missing). Two
variables of the environment change it when Metro starts, through `app.config.js`:

| Variable            | What it changes                                                                        |
| ------------------- | -------------------------------------------------------------------------------------- |
| `BOO_RELAY_URL`     | The relay, for example `http://localhost:4621` for a relay on this computer.           |
| `BOO_GITHUB_URL`    | The GitHub of the device flow. Only for a local demo against a fake GitHub.            |
| `BOO_EXPO_PUSH_URL` | The Expo service that gives the push token. Only for a local demo against a fake Expo. |

`http://` is accepted only for `localhost`, `127.0.0.1` and `[::1]`: core refuses it elsewhere.

```sh
BOO_RELAY_URL=http://localhost:4621 pnpm ios
```

## Settings

**Settings**, on the home screen when signed out and on the account screen when signed in, edits two things.

- **The relay of this phone.** The field takes a URL, as `boo setup-webhooks` does: `https://` when the
  scheme is missing, no trailing slash, `http://` only on this machine. **Use this relay** first asks the
  new URL if it is a boo relay (`GET /`, with no token). Then the app signs out of the current relay
  (`DELETE /sessions`): a session belongs to one relay only. The person signs in again on the new one.
  The phone keeps the choice in `expo-secure-store` (`boo.relay.url`). **Use the default relay** goes back
  to the relay of `app.json`, and forgets the choice.
- **What the relay follows** (signed in only): the organization, the authors and the repositories. The
  screen reads `GET /settings` and saves with `PUT /settings`. The settings live on the relay, and the
  last write wins (D6): the CLI and the other phones of the user read the same ones. The relay takes the
  whole settings file, so the settings that this screen does not edit (the bots, the merge policy, the
  switches) go back as the relay gave them. After a save, the relay reads the list of pull requests
  again. No repository means every repository of the organization; a repository named with no owner
  takes the organization.

A tap on **Sign out** or on **Use this relay** that comes before the screen renders the first one sends
nothing more (`signOutOnce` in `src/features/relay/sign-out.ts`, `relayChanger` in `src/features/relay/change-relay.ts`).
The change of relay signs out of the session of the state after the check of the new relay, not before
it: the session can end during that check.

## The block

The first tab shows all the pull requests as one block (`src/features/block`), and the **List** tab shows them as rows.

- **A piece is a pull request.** Red needs you, green can merge, blue moves with no help, grey is a draft, purple is
  merged. The red pieces stick out the most. A blue piece is brighter with a commit of the last hour, and darker with
  none for a day. The red is dark and the green is light: with the same light, a color-blind person sees no difference.
  A tap opens the pull request.
- **The merged pieces stay** (`merged.ts`), from the history of the relay (`GET /state/day`): the 7 last days, and at most
  about 64 pieces in all, so that a finger can still touch them. The oldest merges leave first, by groups of 12: one by
  one, each new piece would make the block fall. In a new block, they are the base, and the open pull requests are on them.
  A merge moves no piece to another place.
- **A merge is a moment.** The piece comes out, goes home in the building with a flash, and has the color of a merge after it. A
  violet light goes from it through the block. The block turns to a merge that is behind, then comes back. What changes while
  the person cannot see the block (another screen, a scroll) waits, and plays when they come back.
- **A bad network breaks nothing.** While the phone does not have the 7 days of the history, no piece leaves the block.
  It tries again every 30 seconds.
- **The block has a memory** (`memory.ts`). The phone keeps the place of each piece in a file for each login. At the next start,
  the block shows first as the person left it, then what changed comes. After a start or a return to the app, it says so, with a line such as « Since your last visit:
  5 merged, 4 new ».
- **Arrange** builds another building: another plan, other shapes, other places. **The eye** makes the drafts almost clear: they
  keep their places, so nothing moves.
- **The block is a building** (`city.ts`). Its plan says which cells it has, before there is any piece: bands of 2 to 4 floors
  with each their own ground, so some floors hang over narrow ones, and a roofline with parts of different heights.
  The ground has 6 × 6 cells at most, and less for a short list: after that, the building only grows up. The plan depends
  only on the arrangement, never on the count of the pieces, so a new piece changes nothing under it.
- **A piece grows in the plan** (`layout.ts`). It does not come with its shape: it starts where a ray from the camera can
  see it from one of the four points of view, so a turn always shows it. Then it grows cube by cube where the plan needs
  it. Of about 40 tries, the block keeps the best one. No cell that shows is a hole.
- **The styles.** Cubes is the default, with no detail. The four others are painted worlds (`realm`): a haunted manor, a medieval
  town, a Japanese castle and a cyberpunk block, each with real roofs, a garden, shadows, and a sky behind the title. A style
  moves nothing, and the walls keep the color of the state. The sky follows the hour and the season of the phone.
  In the haunted manor, which is almost black, the state is in the light of the windows and in what flows on the walls.
  A world says the state too: somebody works behind the windows of a pull request in progress, a mark is a lamp in front of the
  roofs, a draft has bare walls with holes for its windows, a merged piece has its lights off, and a merge sends three lamps in the sky. Red is only for
  what waits for the person. A roof that would hide a mark becomes a terrace, and no tree is higher than the base of the walls
  behind it: the tests check both, for each world.
- **To add a world**, make a folder beside `realm/japan` with its colors (`look.ts`), its sky, its garden and its `Craft`: how a
  wall, a roof, a terrace and a window look. `realm/engine` does the rest: `house.ts` knows which walls show and where a roof
  fits, `brackets.ts` holds the floors that hang on the walls beside them, and `facade.ts`, `roofs.ts`, `props.ts`, `plants.ts`, `water.ts` and `landscape.ts` have the parts that worlds share.
  [`assets/realms`](assets/realms/README.md) says how to make the pictures.
- **The size and the type.** The count of cubes, from 2 to 12, shows the lines that change. The type of the title gives the way to
  grow (`shape.ts`): a `feat` has arms, a `fix` is long with a bend, a `refactor` or a `perf` turns at each cube, a `chore`, a
  `build` or a `ci` is compact, a `docs` is flat, a `test` goes up and down.
- **What waits for the person is in front.** A red or a green piece starts from one of the two sides in front. If a piece
  behind changes to red, the block turns to the face that shows the most of them. « 2 behind » tells that others do not show,
  and a tap turns the block to them. 5 seconds after a turn, the block goes back to this face.
- **A tap opens the pull request in a sheet** (`features/pulls/detail`), and the camera goes to its piece over the sheet: the
  others are darker. A tap on another piece changes the sheet, and a tap beside the block closes it. The route gives the piece
  (`opened-at.ts`), so a notification and a link do the same. Two fingers make the block larger around
  their place, and take it with them. A tap beside the block shows all of it again. A turn goes on a little after the finger.
- **The block moves little.** An older piece does not move when a new one comes. When a pull request leaves, the
  pieces above it fall. If the tower is too slim or too flat, or if its sides have holes, all the pieces grow again.
- **The files** (`src/features/block`). `world` has the block with no drawing: `shape.ts` the sizes and the types, `city.ts` the plan (houses side by side, each with its height and its own rhythm of walls),
  `layout.ts` the growth and the places, `world.ts` the motion, `pick.ts` the piece under a finger. `cubes` draws the plain
  cubes, `realm` draws the painted worlds, and `home` is the screen. All but `home` is pure and has tests:
  one compares the piece under a finger with a ray for each point of the screen.
  `block-view.tsx` gives the shapes to the graphics chip (`expo-gl`) when the block changes, then only the point of view and
  the falls. It draws a frame only while something moves. A painted world always moves: it draws 30 frames in a second, and none
  while the person cannot see it. With **Reduce Motion** on the phone, nothing falls and the world is still. The iOS
  simulator has no graphics chip for this, so a world is less sharp there and moves only with the pieces: measure the
  motion on a phone.
- **The cost of a painted world.** Most of it does not move. So the walls and the roofs go in one picture, and while the block is
  at rest, a frame starts from this picture and draws only the wind, the water and the lights (`painter.ts`). The sky is a smaller
  picture, which changes one frame in two. A piece grows again only if an answer that it got about its neighbors changes
  (`shapes.ts`), for 5 ms in a frame, and writes only its own part of the buffers (`pool.ts`). A phone that is too slow for a
  motion gets fewer pixels (`pace.ts`). A world takes more than 100 MB in the graphics chip, so it leaves the chip when
  another style takes its place.

## Filter by repository

The button beside the bell opens the repositories (`features/pulls/filter`). The block, the list and the activity show the
same choice, which the phone keeps in a file for each login. There is no button with only one repository.

- **In the block, no piece changes its place.** The pieces of the other repositories are almost clear, as the hidden drafts.
  One that waits for the person does not stick out, so the block does not turn to it.
- **Nothing urgent goes away in silence.** Beside the name of the filter, a red count says how many pull requests need the
  person in the other repositories.
- The notifications, the links and the day do not read the filter. A link to a hidden pull request opens it, and its piece
  shows as long as it is open. **Mark all read** keeps the events of the hidden repositories unread.
- A chosen repository stays in the choice after its last pull request. Two repositories with the same name show their owner.

## Read a pull request

**Read the change**, in the details of a pull request, shows what a person reads before a merge, from `GET /pull`
of the relay (`src/features/pulls/read/reading.ts`):

- **The verdict.** « Looks safe to merge » needs three things: GitHub and the merge policy allow the merge, the
  lowest score on the last commit is 4/5 or more, and nothing asks for a look: no migration or CI workflow in the
  files, and no mark « critical » or « needs human review » in a review or in the description. The details and the
  merge sheet show these marks too. In any
  other case, the screen says « Read it before you merge » or « Not ready to merge », with the reasons.
- **The recordings and the pictures**: a picture shows here, and a tap opens it in the browser of the app. An attachment of GitHub opens in the browser
  of the phone, because a private one needs the GitHub session.
- **The description**, without the sections of the review bots.
- **The files, all open**, in the order that a person reads them (`files.ts`): the migrations and the CI workflows, the code,
  the tests, the docs, then what a tool made. The name of a file stays at the top while its diff scrolls, and a tap folds
  this file only. A lockfile, a snapshot and a generated file start folded, with the word that says why.
- **The code has the colors of its language** (`highlight.ts`, with [Prism](https://prismjs.com), 20 languages and formats in
  `languages.ts`). A green or a red ground and a sign say what changes, never the color of the letters, and a stronger
  ground shows the part of a line that changed. Another language is a plain text.
- **A long diff stays light.** The list draws and colors 24 lines at one time, and only near the screen (`sections.ts`). The
  indentation that all the lines of a hunk have goes away. The relay gives 300 files and 24 000 characters for each diff at
  most, and the screen says it when something is not there.

**Merge** on this screen sends the commit that the person read: if a push came after, GitHub refuses the merge. A
relay older than `GET /pull` gives a message and the link to GitHub.

## Act on a pull request

The details and the list of the checks start two actions of the relay (`src/features/pulls/state/actions.ts`):

- **Re-run** runs the failed jobs of GitHub Actions again (`POST /rerun`). GitHub accepts it only after the
  workflow ends: until then, the app says so. A card shows the progress, from the jobs of the list, then the result.
- **Ask again** asks a reviewer that read an older commit for a new pass (`POST /ask`). Its row shows the wait and
  the answer of the bot. The relay says who it can ask.

If the relay is too old, or if its GitHub App does not have the permission, the app says it and opens GitHub.

The details have one main button, for the next thing that the person can do (`mainAction`): merge, run the jobs
again, ask a reviewer, open GitHub, or read the change while the pull request waits for others.

## Put the dev client on a phone

A development build is the app with `expo-dev-client` in it. It loads the JavaScript from the Metro
server of your computer, so a change shows on the phone at once. Build it once per phone, and again
when a native package changes (the fingerprint changes).

You need an Expo account that is a member of `sakuga-software`, and for iOS an Apple Developer team.

1. Log in: `npx eas-cli login`.
2. **iOS only:** register the phone in the Apple team. Run `npx eas-cli device:create`, choose the
   website option, and open the link on the phone. The phone installs a profile, then shows in
   `npx eas-cli device:list`.
3. Build the dev client for a phone:

   ```sh
   npx eas-cli build -p ios --profile development-device
   npx eas-cli build -p android --profile development-device
   ```

   For the iOS simulator, use the `development` profile.

4. Install it: open the link or scan the QR code that EAS prints at the end of the build, on the
   phone. On iOS 16 or later, turn on **Settings → Privacy & Security → Developer Mode** the first
   time.
5. Start Metro on the computer, on the same network as the phone:

   ```sh
   pnpm start   # expo start --dev-client
   ```

   Open the boo app on the phone. It finds the server, or scan the QR code that Metro prints.

## Build profiles

| Profile              | What it gives                                                        |
| -------------------- | -------------------------------------------------------------------- |
| `development`        | Dev client for the iOS simulator and Android, internal distribution. |
| `development-device` | Dev client for a registered phone, internal distribution.            |
| `preview`            | The app without the dev client, internal distribution.               |
| `production`         | The build for the stores. EAS increments the build number.           |

`cli.appVersionSource` is `remote`: EAS keeps the build numbers, not `app.json`.

## TestFlight on each push to main

`.github/workflows/mobile.yml` delivers each push to `main` that changes the app (`packages/mobile`,
`packages/core/src`, the lockfile):

- **Only the JavaScript changed.** A `production` build with the same iOS fingerprint is finished on
  EAS. The workflow publishes an update on the `production` channel: the TestFlight builds get it at
  their next start, with no new build.
- **The native side changed.** No build has the fingerprint. The workflow starts an EAS build with the
  `production` profile and `--auto-submit`: EAS sends it to TestFlight when it ends.

**Run workflow** on the Actions tab builds and submits, whatever changed. The workflow needs:

1. The secret `EXPO_TOKEN` of the repository: an access token of a robot of the Expo account
   `sakuga-software` (expo.dev → Account settings → Access tokens).
2. An App Store Connect API key on EAS, for a submission with no double authentication:
   `npx eas-cli credentials -p ios` → **App Store Connect: Manage your API Key** → let EAS make one
   (role App Manager).

## Before the first build

The EAS project is `boo` under the `sakuga-software` account
(<https://expo.dev/accounts/sakuga-software/projects/boo>). `app.json` holds its id in
`extra.eas.projectId` and in `updates.url`, and the Apple team `669547726G` in `ios.appleTeamId`. An owner
of the Apple team and of the Firebase project does this once:

1. Run `npx eas-cli credentials -p ios` and choose the Apple team that signs `dev.sakuga.boo`.
   Under **Push Notifications**, let EAS make an APNs key (or upload one): the push notifications
   need it.
2. **Android:** in a Firebase project, add an Android app `dev.sakuga.boo`.
   - Upload the FCM V1 service account key of the project to EAS (`npx eas-cli credentials -p android`
     → **Google Service Account** → **Push Notifications**): Expo sends with it.
   - Download its `google-services.json`, and add it to EAS as an environment variable of type
     **file**, named `GOOGLE_SERVICES_JSON`, for each environment (`npx eas-cli env:create`).
     `app.config.js` gives it to `android.googleServicesFile`: the phone needs it to get a push token.
     The file stays out of the repository.

## The pull requests

Once signed in, the home screen lists the reports of `GET /state`, with the session token. A row
says what a row of `boo` says in the terminal: the state, `repo#n`, the title, the place in the
stack, the agent, `zZ stalled`, the checks and the mark of each reviewer. The words come from the
report, and the marks and their tones from `packages/core/src/theme.ts`, which the CLI reads too.

- The app reads the list when the session starts, and when you pull the list down. A read that
  fails keeps the older list, and a banner gives the error and the time of that list.
- In the foreground, the list stays live: the app opens `GET /state/events` from the cursor of its
  last read, with the reader of core (`relayStream`, over `expo/fetch`). Each burst of events reads
  `GET /state` again; `event: reset` reads it at once. The stream closes in the background, and opens
  again in the foreground with `Last-Event-ID`: the relay sends the changes since, or a reset. The
  header says `live` while the stream is open, and `poll` while it is down: the list is then read
  every minute, as the stream tries again.
- A tap on a row opens its details: the size of the change, the agent, the reviewers with their
  scores and times, the checks with the names of the ones that fail, and the notes (merge policy,
  stall, stack, merge state, retries, CodeRabbit quota, stale read). **Open on GitHub** opens the
  pull request.
- **CI**, under the three counts, gives the jobs of every open pull request. A tap opens the list, the
  failing ones first, then the jobs of one pull request: the state, the duration, and the log on
  GitHub. Each job is a square on the rows and in the details; a job that waits is an empty square.
- A 401 on `/state` checks the session again (`GET /installations`): a session that the relay no
  longer knows signs out.
- The login in the header opens the account: the relay, the install link of the App, and the
  sign-out.

## Push notifications

Once signed in, the app registers the phone for the push notifications of the relay
(`src/features/push/register.ts`, mounted by `PushProvider` in `_layout.tsx`):

1. The permission of the system. iOS shows its prompt once; after a refusal, the settings screen
   says to turn the notifications on in the iOS settings, and the app tries again each time it comes
   back to the foreground.
2. The Expo push token, for the EAS project of `extra.eas.projectId`. With the placeholder id of
   `app.json`, the app gets no token, and the settings screen says so (see **Before the first build**).
3. `POST /devices` on the relay, with the session token. The relay keeps one token for each session, and
   **Sign out** (`DELETE /sessions`) deletes it. A new token from Expo is sent again.

The relay sends a notification when a pull request changes to ready to merge, changes requested,
checks failing, conflicts, merged, or starts to stall. **Settings → Push notifications** has one switch
for each: they are the `push` key of the settings on the relay, saved with the other settings (D6).

A tap on a notification opens its pull request (`boo://pull/<owner>/<repo>/<number>`), also when it
starts the app; the app opens the screen once the session is read. A notification that comes while the
app is open shows as a banner too.

**Snooze, work hours and the day** (BOO-35). The bell of the list opens the snooze sheet: one tap on a
preset snoozes every phone of the user, because the snooze is in the settings on the relay. During a
snooze, the bell turns yellow and a notice gives its end, the count of the changes that wait
(`GET /quiet`) and **Resume**. **Settings → Notifications → Work hours** sets the days and the hours:
outside them the relay holds the pushes, and their end sends the recap of the day. The card **Today** on
top of **Activity**, a tap on a recap, and the line of the merges under the list open the day: what stays
for tomorrow, the merges with the share of each agent (`GET /state/day`), and the figures. The chevrons
go to the days before, back to the start of the history of the relay.

The iOS simulator gets no real push from APNs. For a local demo, `BOO_EXPO_PUSH_URL` (only
`http://localhost` or `127.0.0.1`) points the token request to a fake Expo service, and
`xcrun simctl push` hands a notification to the simulator.

## The icon

`assets/icon/` holds the icon: the ghost of boo in its violet outline, on the dark background of the
app. Each PNG comes from the SVG of the same name, at 1024 × 1024: `icon.png` for iOS (no
transparency), and the two layers of the adaptive icon of Android. To change the icon, edit the SVG,
render it again in a browser at 1024 × 1024, then remove the transparency of `icon.png`. The icon is
native: a new dev client shows it.

## Checks

`pnpm lint`, `pnpm format`, `pnpm typecheck` and `pnpm test` at the root of the repository cover this
package. The tests run the sign-in logic (`src/features/relay/*.test.ts`) and the logic of the list and of the details
(`src/features/pulls/**/*.test.ts`) in Node, against a fake relay and a fake GitHub; the screens themselves are
checked in the simulator.
`pnpm mobile:doctor` runs `expo-doctor`, which checks that the packages fit SDK 57. Then it makes the
bundle of the app, which fails if Metro does not find a file. CI runs all five.
