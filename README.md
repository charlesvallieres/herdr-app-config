# Herdr config

My configuration for the [Herdr](https://herdr.dev) app on macOS. The sidebar shows each space
with its tabs and agents in a tree. The keys use Cmd, and many come from the Herdr TUI.
The font is Iosevka Fixed Extended, and the theme is Winter is Coming (Dark Blue).

## What you get

### The `my-main` layout

`my-main` is a clone of Herdr's `main` layout, with these changes:

- The sidebar uses the `my-spaces` mod. Each space shows only its name.
- Under each space, a tree shows its tabs in order:
  - A tab with agents shows each agent: program icon, name, git branch and status.
    Sub-agents show under their parent.
  - A tab without agents shows one row: the program and git branch of its focused terminal.
- A quiet space shows only its space row: one tab with one pane, a shell at its prompt, no agent
  and no web server. When an agent or a program starts there, its tree opens again.
  The space row then has the selected background, and the folder's links.
- Drag an agent onto another space to move it there, as a new tab. Drop it on **New space**
  (at the bottom of the sidebar while you drag) to make a new space for it.
  The agent keeps running, and Herdr then shows it. A tab with one pane drags the same way.
- Agent status:
  - **Working:** a spinner.
  - **Blocked:** a "Needs you" pill.
  - **Done:** a dot.
  - **Idle:** nothing.
- The row on screen has the selected background. The active space has bright text, and the other spaces are dimmed.
- A click on a row shows that agent or tab.
- When a row's terminal runs a web server (a dev server, or a server an agent started), the row shows
  its port, for example `3000 ↗`. A click opens it in the browser.
  - The mod checks the listening ports every 5 seconds while the window shows (`lsof` and `ps`).
  - A port counts when a process under that terminal listens on it and answers HTTP.
    Ports from 49152 up are ignored: agents such as Claude Code listen on one.
  - Asset servers (Vite, webpack dev server) are hidden when the tab also runs an app server (puma, rails).
    A Vite server alone, as in a front-end project, still shows.
  - The address is the one the server printed (for example `http://app.lvh.me:3000`), else `http://localhost:<port>`.
  - Only terminals on this computer. The mod sends one `GET /` to each new server to check that it answers HTTP.
- A folder can also give fixed links (a deployed report, a staging site). Put a `.herdr-links.json` file
  in the project folder, with one label and one address per link:

  ```json
  { "report": "https://my-report.example.com" }
  ```

  - The rows of terminals in that folder, or in a folder under it, show `report ↗`.
  - The nearest file wins. An empty `{}` hides the links of a file above it.
  - The mod reads the file again every 15 seconds.
  - To keep the file out of every repo, add `.herdr-links.json` to your global git ignore file.
- There is no separate agents list.
- The tab bar is hidden (`cmd-shift-b` shows it). Use `cmd-t` for a new tab and `cmd-g` for the Changes panel.

### Tasks

One task list for you and your agents. The `tasks` CLI keeps it (a separate project:
`tasks`, Rust + SQLite). Herdr is one frontend: it shows the list, and refreshes about 1 second after each change.

> **Off for now.** The Tasks section and the Tasks panel are hidden, and their keys are not bound.
> The mods stay in `mods/`. To turn them on again:
> 1. In `layouts/my-main.json`, remove `"hidden": true` from the `tasks-side` block.
> 2. Add this block after `changes` in the `panel-body` stack:
>    `{ "id": "tasks", "type": "block", "content": { "mod": "tasks", "props": { "view": "panel" } } }`
> 3. In `keys.json`, bind `"cmd-shift-t": "mod.open:tasks-toggle"` and `"cmd-alt-t": "tasks.fold"`.
> 4. In `mods/tasks/mod.json`, add the palette entry "Tasks: open the panel" (`mod.open` `tasks-toggle`).
>
> The text below tells how it works when it is on.

- **Sidebar, under the spaces:** the open tasks of the shown space first, then the other spaces,
  then the tasks closed in the last 7 days (folded).
  - The box at the start of a row shows the status: to do (empty), doing, review (finished, waiting for you),
    done (✓), dropped (–). A click on it marks the task done, or reopens it.
  - At the end of the row: the live status of the task's agent (spinner, "Needs you", done dot).
  - `+` adds a task to the shown space. Hover a task and click ▶ to start an agent for it.
  - A click opens the task in the Tasks panel. A second click on the same task closes the panel.
    A right-click opens a menu (start, go to the agent, change the status).
  - The panel button in the header shows or hides the Tasks panel, as `cmd-shift-t` does.
    It has the accent color while the panel shows Tasks.
  - A click on "Tasks" in the header (or `cmd-alt-t`) folds the section to its header line.
    Click again to unfold it at its last height. You can also drag the line above it.
- **Tasks panel** (`cmd-shift-t`, in the place of Changes): the list (this space or all), the selected task
  (status, agent and "Go to agent", description, history and notes, Edit, Delete) and a "New task" field.
  - Labels: a row shows its first 2 labels, then "+N". The selected task shows all of them under its title.
    A click on a label shows only the tasks with that label. Click it again, or the label in the header, to show all.
  - Edit has a Labels section: click a label in use to add or remove it, or type a new one (a comma separates labels).
- **Start an agent (▶):** a dialog shows the space (default: the task's space), the agent and the first message.
  You can change all three. The agent starts in a new tab of that space, and the task becomes "doing", assigned to it.
  The agent reports with `tasks note` and `tasks review`. You set Done.
- **Agents:** a Claude Code skill (`tasks`) teaches them the CLI. Any agent can add and update tasks.
  The palette has "Tasks: open the assistant", a Claude Code tab to plan tasks with you.
- Spaces on other machines are not offered: an agent there cannot reach the CLI on this computer.

### Mods

| Mod | What it does |
|---|---|
| `my-spaces` | The sidebar tree above. `cmd-up` / `cmd-down` move to the row above or below. |
| `close-pane` | `cmd-w` closes the pane. If a program runs in it (Claude, an editor, a server), it asks first. A shell at its prompt closes at once. |
| `close-tab` | `cmd-shift-w`: the same for the whole tab. The question names each running program. |
| `changes-toggle` | `cmd-g` shows or hides the Changes panel. |
| `lazygit-popup` | `cmd-shift-g` opens lazygit in the focused pane's folder, in a dialog (80% × 80%). Press the key again, or quit lazygit, to close it. |
| `tasks` | The task list in the sidebar (`props.view: "sidebar"`), the Tasks panel (`"panel"`) and a task's right-click menu (`"menu"`). |
| `task-start` | The dialog that starts an agent for a task. |
| `tasks-toggle` | `cmd-shift-t` shows or hides the Tasks panel. |

### Look

`settings.json` sets the theme, the accent color (`#00bff9`), the font, a zoom of 1.2,
a minimum text contrast of 3 and Left Option as Alt.

### Agent skill

`skills/herdr/SKILL.md` is a Claude Code skill for agents that run in Herdr. It tells them how to find
their space and tab, find other agents, and send a message to another agent with who sent it and how to reply.
It points to the full manuals, `hc --skill` and `herdr-app --skill`.

To use it, link it and tell Claude Code when to use it:

```sh
ln -s ~/.config/herdr-app/skills/herdr ~/.claude/skills/herdr
```

```markdown
# Herdr

If `$HC_TERMINAL_ID` is set, you run in a Herdr terminal. Use the `herdr` skill before you
find, start or send a message to another agent, or change the Herdr window.
```

Put the second part in `~/.claude/CLAUDE.md`.

## Requirements

- Herdr 0.1.18 or later, on macOS (Apple Silicon).
- [lazygit](https://github.com/jesseduffield/lazygit), for the lazygit popup: `brew install lazygit`.
- The `tasks` CLI (the `herdr-tasks` project, needs [Bun](https://bun.sh)), for the tasks.
  Its `install.sh` links `~/.local/bin/tasks` and the Claude Code skill. Without it, the tasks block
  says that the CLI is missing; the rest of the setup works.

You do not install the font. Herdr loads the `.ttf` files in `fonts/` when it starts.

## Install

Herdr reads its configuration from `~/.config/herdr-app`.

1. Quit Herdr.
2. Get the files.

   If `~/.config/herdr-app` does not exist (Herdr never started on this computer):

   ```sh
   git clone https://github.com/charlesvallieres/herdr-app-config.git ~/.config/herdr-app
   ```

   If `~/.config/herdr-app` exists, put the repo into it. This replaces `keys.json` and
   `settings.json`, so first make a copy of them:

   ```sh
   cd ~/.config/herdr-app
   mkdir -p ~/herdr-app-backup && cp keys.json settings.json ~/herdr-app-backup/ 2>/dev/null
   git init
   git remote add origin https://github.com/charlesvallieres/herdr-app-config.git
   git fetch origin
   git checkout -f -b main origin/main
   ```

3. Start Herdr.
4. Switch to the layout:

   ```sh
   herdr-app do layout.switch --name my-main
   ```

   You can also press `cmd-shift-l` until the `my-main` layout shows.
5. Press `cmd-shift-b` to hide the tab bar. Herdr keeps this choice in `layouts/.state/`,
   which is not in the repo.
6. Check the result:

   ```sh
   herdr-app status
   ```

   The output must show `"layout": "my-main"` and `"errors": []`.
7. Optional: change `zoom` in `settings.json` (or press `cmd-=` / `cmd--`).

## Update

```sh
cd ~/.config/herdr-app && git pull
```

Herdr applies the changes while it runs.

## Keys

### Spaces and tabs

| Key | Action |
|---|---|
| `cmd-shift-n` | New space |
| `cmd-n`, `cmd-t`, `cmd-alt-n` | New tab |
| `cmd-r` | Rename the tab |
| `cmd-alt-r` | Rename the space |
| `ctrl-1` … `ctrl-9` | Go to space 1 to 9 |
| `cmd-1` … `cmd-9` | Go to tab 1 to 9 |
| `cmd-alt-]`, `cmd-alt-[` | Next or previous space |
| `cmd-shift-]`, `cmd-shift-[`, `ctrl-tab`, `ctrl-shift-tab` | Next or previous tab |
| `cmd-down`, `cmd-up` | Next or previous row in the sidebar (agents and tabs) |
| `cmd-]`, `cmd-[`, `cmd-shift-down`, `cmd-shift-up` | Next or previous agent |
| `cmd-w` | Close the pane (asks first if a program runs) |
| `cmd-shift-w` | Close the tab (asks first if a program runs) |

### Panes

| Key | Action |
|---|---|
| `cmd-d`, `cmd-shift-enter` | Split right |
| `cmd-shift-d`, `cmd-enter` | Split down |
| `cmd-alt-arrows`, `ctrl-alt-arrows` | Go to the pane in that direction |
| `cmd-alt-shift-arrows` | Resize the pane |
| `ctrl-space z` | Zoom the pane |

### `ctrl-space` prefix (from the Herdr TUI)

Press `ctrl-space`, then the key.

| Key | Action |
|---|---|
| `1` … `9` | Go to tab 1 to 9 |
| `n` / `shift-n` | New tab / new space |
| `r` / `shift-r` | Rename the tab / the space |
| `w` / `shift-w` | Close the tab / the space |
| `h` / `v` | Split down / split right |
| `z` | Zoom the pane |
| `d` | Close the window |
| `?` | Help |

### Panels and tools

| Key | Action |
|---|---|
| `cmd-g` | Show or hide the Changes panel |
| `cmd-shift-g`, `cmd-alt-g` | Open or close lazygit |
| `cmd-b` | Show or hide the sidebar |
| `cmd-shift-b` | Show or hide the tab bar |
| `cmd-p` | Go to a tab (picker) |
| `cmd-shift-p` | Command palette |
| `cmd-shift-l` | Next layout |
| `cmd-,` | Settings |
| `cmd-/` | Help |

### In a terminal

| Key | Action |
|---|---|
| `cmd-f` | Search |
| `cmd-a` | Select all |
| `cmd-c`, `cmd-v` | Copy, paste |
| `ctrl-v` | Paste an image |
| `alt-left`, `alt-right` | Previous or next word |
| `alt-backspace` | Delete the previous word |
| `cmd-left`, `cmd-right` | Start or end of the line |
| `cmd-backspace` | Delete to the start of the line |

## Files

| File | What it is |
|---|---|
| `keys.json` | All the keys |
| `settings.json` | Theme, colors, font, zoom and keyboard settings |
| `layouts/my-main.json` | The layout |
| `mods/` | The 8 mods above |
| `themes/winter-is-coming-dark-blue.json` | The color theme |
| `fonts/` | Iosevka Fixed Extended and the script that makes it |
| `AGENTS.local.md` | Notes for coding agents (Claude Code, ...) that change this setup |
| `skills/herdr/` | The Claude Code skill for agents that run in Herdr |

Herdr writes many other files in this folder (state, telemetry, its own layouts and mods).
`.gitignore` ignores everything, then allows only the files above. When you add a mod,
layout or theme, add it to `.gitignore` too, for example `!/mods/<name>/`.

## Undo

- To go back to Herdr's own layout: `herdr-app do layout.switch --name main`.
- If the window or the keys stop working, press `ctrl-alt-shift-escape`. Herdr puts the
  current layout and `keys.json` aside and shows the default `main` layout.
- To remove the setup, switch back to `main`, then delete the files in the table above.

## Font

The files in `fonts/` are renamed copies of the Iosevka Fixed Extended faces (Medium, Bold and
their italics). Herdr finds a font only by its family name and cannot select a width, so these
copies get their own family name, `Iosevka Fixed Extended`.

To make them again after an Iosevka update, install fontTools and the Iosevka `.ttc` files in
`~/Library/Fonts`, then run:

```sh
python3 fonts/make-iosevka-fixed-extended.py fonts
```

Iosevka is © Renzhi Li (Belleve Invis), under the SIL Open Font License 1.1.
The license text is in each font file.

## Credits

The agent tree in the sidebar is inspired by petekp's Coordinator layout.
`my-spaces` and `my-main` are clones of Herdr's `spaces` mod and `main` layout (Herdr 0.1.18).
