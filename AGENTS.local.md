# Local setup notes

## Migrated from the herdr TUI (2026-12-01)

Source: `~/.config/herdr/config.toml`.

- `keys.json` keeps the shipped defaults and adds the TUI keys, moved from Ctrl to Cmd.
  - Arrows: `cmd-alt-arrows` and `ctrl-alt-arrows` = pane focus (person's choice; `cmd-alt-arrows`
    were tab and agent prev/next), `cmd-alt-shift-arrows` = pane resize (replaces the default pane swap).
  - `cmd-enter` = split down, `cmd-shift-enter` = split right (2026-12-04, person's choice; swapped once, then back;
    `cmd-shift-enter` replaces the default zoom). Zoom is `ctrl-space z`.
  - `cmd-n` = new tab, `cmd-shift-n` = new space (2026-12-04, person's choice; `cmd-n` was new space).
  - `cmd-left/right` stay line start/end in terminals (person's choice).
  - `cmd-w` = close pane, `cmd-shift-w` = close tab (person's choice; the defaults are the reverse).
    Since 2026-12-01 `cmd-w` = `mod.open:close-pane` (person's request): a shell at its prompt or a mod pane
    closes at once; any other program (Claude, nvim, a server) gets Herdr's `confirm` dialog first
    (Enter = close, Esc = keep). Test: `panes()` `program.shell`. Revert: `"cmd-w": "pane.close"`.
    `cmd-shift-w` = `mod.open:close-tab`, the same for the whole tab: it names every program running in it;
    on a space's last tab it says the space closes too and passes `confirmed: true` (one question, not two).
    Revert: `"cmd-shift-w": "tab.close"`. `cmd-alt-w` (was `pane.close`) is unbound (person's choice).
  - `cmd-r` = `tab.rename`, `cmd-alt-r` = `space.rename` (2026-12-02, person's choice: they rename tabs
    more often). `f2` and `shift-f2` are unbound.
  - `ctrl-1..9` keep the default (select space). The TUI prefix stays `ctrl-space`
    (macOS keeps `cmd-space` for Spotlight), written as chord sequences: `"ctrl-space h"`.
  - TUI `split_horizontal` (stacked) = `pane.split:down`. TUI `split_vertical` (side by side) = `pane.split:right`.
- `mods/lazygit-popup/` replaces the TUI `[[keys.command]]` popup (`cmd-alt-g` and `cmd-shift-g`, 80% × 80%).
  It starts lazygit in the focused pane's folder. Press the key again to close it.
  Keyboard focus (fixed 2026-12-01): the mod closes its own 1×1 launcher popup before it opens the
  dialog. Closing a popup gives the keyboard back to the pane under it, so the old order
  (open the dialog, then close the launcher) left the keyboard on that pane.
  Check with `focused()` in a mod (`terminal` = the lazygit address, `pane` = null);
  `herdr-app status` `focused_pane` doesn't count overlays.
- `cmd-g` = toggle the Changes panel (2026-12-01, person's choice; `cmd-shift-g` went to lazygit).
  `mods/changes-toggle/` does it (`mod.open:changes-toggle`).
  It is an invisible 1×1 popup that does what the tab bar's Changes button does and closes itself.
  A key runs one command, and showing Changes takes two (`layout.select` panel-body, `layout.show` panel).
- `themes/winter-is-coming-dark-blue.json` is the Ghostty palette. The TUI used `theme = "terminal"`.
- `settings.json`, copied from Ghostty or the TUI:
  - `colors.accent` = ANSI blue of that palette (TUI `ui.accent = "blue"`).
  - `option_as_alt = "left"` (Ghostty `macos-option-as-alt = left`; keyboard: Canadian CSA).
  - `minimum_contrast = 3` (Ghostty `minimum-contrast = 3`). Claude Code uses its `light` theme,
    and without this setting some of its text is dark on dark.

## Layout `my-main` and mod `my-spaces` (2026-12-01)

- `layouts/my-main.json` = clone of the shipped `main`. Changes: the `spaces` block uses `my-spaces`,
  and the `agents` block is removed (2026-12-01).
- `mods/my-spaces/` = clone of the shipped `spaces`. Each space row shows only its name:
  no repo, branch or ahead/behind (person's choice: tabs in one space use different branches).
  It still reads git to nest worktree spaces under their main checkout.
- Agents under each space (2026-12-01, person's choice, inspired by petekp's Coordinator layout):
  `my-spaces` draws each space's agents under its row, with tree lines, program icon, name and status
  (spinner = working, "Needs you" pill = blocked, dot = done, nothing = idle). Sub-agents nest under their parent.
  Click = `pane.focus` (a sub-agent without a pane opens in a peek).
  Under the name: the git branch of the agent's pane (`panes()[i].branch`, no git run by the mod),
  in 11px `dim` with the `git-branch` icon. Rows with a branch are 42px, rows without stay 26px. The naming and tree code is copied from the shipped `agents` mod.
  - `my-spaces` calls `setAgentOrder` (space order, then each space's agents): `cmd-]` / `cmd-[` follow it.
    Don't put the `agents` block back in `my-main` without removing that call: both mods would set the order.
  - It also draws the rail's » (expand) button, which the `agents` mod drew before.
  - Not carried over from the `agents` mod: the Pinned group, the pin button, time since the last change, folding and the sort menu.
- Tabs under each space too (2026-12-01, person's request): rows go in tab order. A tab with agents shows
  its agents; a tab with no agent shows one row: icon and branch of its focused terminal (else its first pane),
  name = the tab's name if someone named it, else the pane's name, else the program's ("zsh", "jump").
  No status. Bright while it is the tab on screen. Click = `space.select` then `tab.select`.
  Backup from before this change: `backups/my-spaces-main.js.before-tabs-2026-12-01`
  (to revert: copy it over `mods/my-spaces/main.js`).
- Web server links (2026-12-02, person's request): a row whose
  terminal runs a web server shows `3000 ↗` (the port, in `accent`); a click runs `open <url>`, the tooltip shows the URL.
  - Every 5 s while the window shows: `lsof -iTCP -sTCP:LISTEN` and `ps -axo pid,ppid`. A port counts when a
    process under the terminal's own process (`hc get <t> --json` `pid`, cached) listens on it.
  - Ignored: ports from 49152 up (system-picked: each Claude Code listens on one and answers HTTP),
    and 9222, 9229, 35729 (`NOT_APPS`). Each new process and port gets one `curl` (GET /, 2 s):
    any HTTP answer = a web server; no answer = a database or other, ignored. A timeout is asked again.
  - Asset servers hidden (person's choice: the link goes to the app, not the assets): a listener whose
    command line (`ps -axo args`) matches `ASSET_SERVERS` (vite, webpack, webpack-dev-server,
    shakapacker-dev-server) is hidden on every row of a tab that has another server. Alone, it shows.
    Probing `/@vite/client` doesn't work: a Rails app with vite_ruby proxies it (200).
  - URL: the last `http(s)://<host>:<port>` in the terminal's last 3000 lines (`hc read`), host only
    (no path). 0.0.0.0, [::] and [::1] become localhost; a name beats an IP. Else `http://localhost:<port>`.
  - Row: an agent's or sub-agent's own servers on its row; servers in a pane without its own row
    (a shell beside an agent, or a tab without agents) on its tab's first row. At most 2 per row.
  - This computer only: remote terminals (`machine/t7`) are skipped (their localhost isn't this Mac's).
- Links files (2026-12-02, person's request): `.herdr-links.json` = `{ "label": "https://..." }` in a project
  folder. Rows of terminals in it or under it show `label ↗` after their ports (at most 2 chips per row).
  - Found from the terminal's live folder up to the home folder (to / on another machine; remote files
    are read there). The nearest file wins; `{}` hides a parent's links. Each folder's answer is kept 15 s.
  - A link shows once per tab (its first row with it). Only http(s) values count; invalid JSON = no links.
  - The person's global git ignore (`~/.gitignore`, set by `core.excludesfile`) lists `.herdr-links.json`.
    The files are in the person's projects, never in this repo: their URLs can be internal.
  - Fixed links only: the file doesn't change server detection.
- Selected background on the row on screen, not on the space (2026-12-01, person's choice):
  the focused agent's row, or the shown tab's row, gets `t.selected`. When the focused pane isn't an agent
  (a shell or mod beside agents), the shown tab's first row gets it. The space row has no background:
  the active space's name is `foreground`, the others are `muted`. Code: `agentRows` and `row` in `mods/my-spaces/main.js`.
- Quiet spaces compact (2026-12-02, person's request): a space with one tab of one pane, a shell at its prompt
  (`program.shell`, not `agent`, pane status not `working`), no agent row and no web server on that terminal shows
  its space row only. An agent or a program in front of the shell opens it again. Compact + active: the space row
  gets `t.selected`, and the folder's links (`.herdr-links.json`) show on it. Code: `this.quiet` at the end of
  `spaceAgents`, `compact` in `row`, chips in `appChips`.
- Drag and drop to move (2026-12-04, person's request): an agent row (not a sub-agent), or a tab row with one pane,
  dragged onto another space's group (same machine) becomes a new tab there; onto the "New space" zone (shown under
  the list while dragging), a new space. Herdr has no move command, and new labels alone don't move a pane:
  `moveTerminal` runs `terminal.park` (pane gone, program runs, herdr labels dropped), waits for the labels to go,
  then `hc label <t> herdr.space=<id> herdr.tab=<new id>` (an unknown id = a new space or tab), keeps the tab and
  pane names, and focuses it. Drag code: `this.drag`, `dragMove` / `dragEnd` (window handlers on the root),
  the groups' `on_mouse_move` set the target. Tested by hand with `hc`; the mouse drag itself is the person's test.
- No "Spaces" header row (2026-12-01, person's choice): `SHOW_HEADER = false` near the top of
  `mods/my-spaces/main.js`; set it to `true` to bring the row back. Its + button went with it: `cmd-shift-n` = new space.
- `cmd-up` / `cmd-down` = the row above / below under the spaces (2026-12-01, person's choice; were
  `space.prev` / `space.next`). keys.json sends `my-spaces.prev` / `my-spaces.next`, and the mod's
  `nextCommand()` loop moves to that row and wraps around: agents and kept sub-agents (`pane.focus`), tabs without
  agents (`space.select` + `tab.select`). Sub-agents without a pane are skipped. It starts from the focused agent,
  else the shown tab's first row. With the sidebar hidden (`cmd-b`), the keys do nothing (mod keys reach shown copies only).
  Backup from before: `backups/my-spaces-main.js.before-nav-2026-12-01`.
- Tab bar hidden (2026-12-01, person's trial; they may revert): the sidebar lists the tabs now.
  Hidden by `layout.hide {id: "tabs"}`, so it is a click in `layouts/.state/`, not in `my-main.json`.
  `cmd-shift-b` = `layout.toggle:tabs` shows or hides it again.
  Without it: no window drag above the panes (the sidebar's top row still drags), no + menu
  (`cmd-t` = new tab), no Files/Changes buttons (`cmd-g` = Changes).
- Clones never get Herdr updates. After a Herdr update, compare `mods/spaces/main.js` and
  `layouts/main.json` with the clones if something looks out of date.
- Projects use worktrees (`~/Projects/<project>/main`, `.../<branch>`), so the person names
  spaces after the project rather than relying on Herdr's repo-folder name.

## Tasks (2026-12-02, person's request)

A task list for the person and their agents. Herdr is only the UI.

**UI off (2026-12-07, person's request: "keep the code but hide it in the UI").** `tasks-side` has `"hidden": true`;
the `tasks` child is out of the `panel-body` stack; `cmd-shift-t` and `cmd-alt-t` are unbound; the palette's "Tasks: open
the panel" is gone ("open the assistant" stays). `allowPanel()` now follows the layout: it removes `"tasks"` from
`workspace.panels` when `panel-body` has no `tasks` child (else the tabs mod could open an empty panel on a space switch).
The README's Tasks section lists the 4 steps to turn it on again. The notes below describe it when it is on.
**Panel back (2026-12-07, same day, person's request: "cmd-shift-t should open/close the task panel").** The `tasks`
child is in `panel-body` again, `cmd-shift-t` = `mod.open:tasks-toggle`, and the palette's "Tasks: open the panel" is
back. Only the sidebar section stays off (`tasks-side` hidden, `cmd-alt-t` unbound).

- The logic is the `tasks` CLI, a separate project: `~/Projects/tasks` (Rust + `rusqlite`, local git, no remote;
  rewritten from Bun on 2026-12-04). `install.sh` builds it, copies it to `~/.local/bin/tasks` and links the Claude Code
  skill `~/.claude/skills/tasks`. Its `CLAUDE.md` lists what the mods depend on (`ls --json` fields, `where --json`,
  `--by`, `start --terminal`, the status names).
- Data: `data/` in that project (git ignores it: `db/tasks.db`, `signal/changed`). Never in iCloud: sync damages SQLite.
- Labels (2026-12-07, person's request): each task has `labels`, a sorted array in the JSON. The CLI: `add --label a,b`,
  `edit --label a --unlabel b`, `ls --label a,b` (all of them), `tasks labels`. A label change is one `edit` event
  (`labels: +a, -b`), so the history shows "changed labels". The panel only: rows show 2 labels then "+N" (the
  sidebar is too narrow); a click on a label filters the list (`labelFilter`, not kept after a reload); Edit sends only
  the differences (`--label`, `--unlabel`). The known labels come from the loaded tasks (`ls --all --done-within 7`).
- `mods/tasks/`: one mod, `props.view` = `sidebar` (block `tasks-side` under `spaces` in `sidebar-lists`), `panel`
  (child `tasks` of the `panel-body` stack) or `menu` (a task's right-click popup, `props.id`).
  - `store.js`: every change runs `tasks --json --by person ...`. Reload: `watchFolder` on the `signal/` folder
    (from `tasks where --json`), never `db/` (a read changes `-wal`/`-shm`, so each read would start the next).
    A 30 s reload while the window shows is the safety net.
  - The live agent state is not stored: rows read `agents()` / `terminals()` by the task's `assignee` (terminal address).
  - Sidebar fold (person's request): a click on the header's "Tasks" or `cmd-alt-t` (keys.json `tasks.fold`, read by the
    sidebar copy's `nextCommand()`) resizes `tasks-side` to 31 px, its layout `min`. Folded = the block is 31 px or less,
    so a drag down folds it too. The unfolded height is in `localStorage` `openPx` (default 300).
    No count next to "Tasks" in the header (person's choice).
  - Selected task: `shared("tasks.selected")`, the same for both views. A sidebar click also shows the panel.
  - `allowPanel()` adds `"tasks"` to shared `"workspace.panels"`. The shipped `tabs` mod remembers the right panel per
    space only for names in that list; without it, a space switch closes the Tasks panel.
  - The menu closes itself before it opens a dialog (keyboard focus, as in the lazygit note), but after a CLI call
    (closing a copy cancels its pending calls).
- `mods/task-start/`: the start dialog (`props.id`). Space chips (local spaces only: a remote agent can't reach this
  computer's CLI; "New space “name”" when the task's space is closed), agent chips (`knownAgents()`), the first message
  in a `Textarea`. Start = `exec("herdr-app", ["do", "tab.new", json])` (gives `{terminal}`; `run()` returns null),
  then `tasks start <id> --terminal <t>`. `cmd-enter` starts, Esc cancels.
- `mods/tasks-toggle/`: `cmd-shift-t` (`mod.open:tasks-toggle`), a copy of `changes-toggle` for the stack child `tasks`.
- Palette (`mods/tasks/mod.json`): "Tasks: open the panel", "Tasks: open the assistant" (`tab.new` with `claude`).
- Trap when you make a mod: write `mod.json` (with `"place": "none"`) before `main.js`. Herdr docks a new folder into the
  shown layout the first time it sees it; without `mod.json` yet, it docked `tasks` and `task-start` as root blocks of
  `my-main.json` (removed by hand).
- Tested end to end (2026-12-02): a test agent started from the start path wrote `tasks note` and `tasks review`, and the
  sidebar and panel showed it live.

## Agent skill `herdr` (2026-12-03, person's request)

- `skills/herdr/SKILL.md`: a Claude Code skill for agents in Herdr: where am I (`hc get $HC_TERMINAL_ID`,
  `labels.where`), find agents (`hc ls --json`), send with context (`From <where> (<address>): ...`).
  It points to `hc --skill` and `herdr-app --skill` for the rest. hc 0.1.23 ships no skill file of its own.
- Installed as the link `~/.claude/skills/herdr` -> this folder. `~/.claude/CLAUDE.md` has a "Herdr" section that
  tells agents to use it when `$HC_TERMINAL_ID` is set.
- Not tested: a message between two unrelated agents. A send to a plain program (`cat`) arrived with no tag.

## Font: Iosevka Fixed Extended (2026-12-01)

- `settings.json` `font` and `ui_font` = `Iosevka Fixed Extended` (Ghostty uses `Iosevka Fixed Medium Extended`).
- Herdr finds a font only by its typographic family name and can't pick a width.
  The installed `.ttc` files put all widths in the family `Iosevka Fixed`, so that name gives the normal width.
  Ghostty's name, the legacy name and the PostScript names all fall back to JetBrains Mono.
- Fix: `fonts/` holds renamed copies of the Extended faces (Medium, Bold, both italics) with their own
  family `Iosevka Fixed Extended`. `fonts/make-iosevka-fixed-extended.py` rebuilds them from
  `~/Library/Fonts/Iosevka-{Medium,Bold}.ttc` (needs fontTools). Run it again after an Iosevka update.

Not migrated: `pane_gaps = false` and `ui.toast.delivery = "terminal"`.
Both need a clone of the shipped `main` layout.

## Git (2026-12-02)

- The person pushes this folder to a public GitHub repo. `.gitignore` is an allowlist: it ignores
  everything, then allows only the person's own files (`keys.json`, `settings.json`, `AGENTS.local.md`,
  `layouts/my-main.json`, their theme, `fonts/` and their mods). Herdr's state and its own files stay out.
- When you add a mod, layout or theme, add it to `.gitignore` too (`!/mods/<name>/`), or it isn't committed.
- Keep personal details out of this file: no internal project names, paths with the user name, or tokens.

### Commit and push without asking (2026-12-02, person's standing permission)

The remote is `origin` (`github.com:charlesvallieres/herdr-app-config`, public), branch `main`.
After each change to this setup (a tracked file, or a new mod, layout or theme added to `.gitignore`),
commit and push. Do not ask first. Also update `README.md` when the change affects what it describes
(keys, mods, layout, install steps).

Before each push, read the staged diff (`git diff --cached`). Push only if it has none of these:

- Personal details: real names (other than the GitHub owner in the URLs above), email addresses,
  phone numbers, home or work addresses.
- Paths with the user name (`/Users/<name>/...`): write `~/...`.
- Work details: employer, coworkers, customers, internal project or repo names, branch names,
  internal URLs, hostnames or machine names.
- Secrets: tokens, API keys, passwords, private keys, SSH config, cookies.
- Herdr state or files Herdr writes (`view.json`, `shared.json`, `telemetry/`, `data/`, `layouts/.state/`, ...).
- Files that are not the person's to publish (Herdr's shipped mods and assets, third-party fonts or
  sounds without a licence that allows it).

If you find one, remove it from the change (rewrite the text or keep the file out). If you can't, or
you aren't sure, don't push: ask the person. Never force-push, rewrite pushed history or change the
repo's visibility. If the push fails because the remote moved, run `git pull --rebase`, then push again;
ask if there is a conflict.
