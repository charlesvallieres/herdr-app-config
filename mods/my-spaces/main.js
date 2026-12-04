// Workspace spaces: stable colored avatars, worktrees under their checkout,
// grouped by machine when more than one is known. Each space row shows only its name.
// Under each space row: its agents, and their sub-agents under them (this mod replaces
// the agents list, so it also sets the agent navigation order). Click a space to
// switch, right-click for its menu, drag to reorder. Click an agent to focus its pane.
// Drag an agent (or a tab with one pane) onto another space to move it there, or onto "New space".
// A row whose terminal runs a web server (a process under it listens on a port and answers
// HTTP) shows "3000 ↗": a click opens the server's address in the browser. This computer only.
// A folder's fixed links come from a `.herdr-links.json` file in it or above it: "report ↗".

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { spaces, machines, panes, agents, terminals, focused, setAgentOrder, run, openOverlay, exec, hc, theme, shared, setShared, watchFolder, window, layout, nextCommand, checking, home, readTextFile, settings, notify } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width, not a flag: dragging its edge narrows it too.
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// To the rail (on macOS wide enough for the traffic lights), or back to the width it had.
// From the shipped agents mod: its » at the foot of the rail now lives here.
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  // Mods edited before the rail went by width still read the flag.
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

// --- Agents under each space (agent naming and sub-agent trees from the shipped agents mod) ---

// Drops what an agent puts before its title: a status glyph or spinner and the separator
// after it ("✦  Working", "⠋ - Thinking"), and Codex's blinking "[ ! ] " / "[ . ] " mark.
const clean = (s) => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]️?(?=\s)|(?!(?:\p{Emoji}️|[#*]⃣))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();

// Each tab's lead pane: first agent, else first focused terminal, else first terminal.
function leadPanes(all) {
  const leads = new Map();
  for (const p of all) {
    if (!p.terminal) continue;
    const current = leads.get(p.tab);
    if (!current || (!current.program?.agent && (p.program?.agent || (!current.focused && p.focused)))) leads.set(p.tab, p);
  }
  return leads;
}

// The tab's name if someone named it, else the agent's own title when it tells something.
function title(tab, l) {
  const prog = l?.program?.name;
  const live = clean(l?.title);
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((l?.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== (l?.terminal ?? l?.address) && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== l?.program?.key;
  return (tab.name === prog || !tab.named) && telling ? live : tab.name;
}

// A sub-agent without a pane isn't in agents(): its raw word, error counting as blocked.
// It's never done: it reports to its parent, and the parent's done is the news.
const kidStatus = (k, listed) => {
  if (listed.has(k.address)) return listed.get(k.address);
  const s = k.status;
  return s === "error" ? "blocked" : s === "done" ? "idle" : s;
};

// Live sub-agents of `addr`, depth first, each with the tree lines in front of it.
function subTree(all, addr, lead = []) {
  const kids = all.filter((k) => k.parent === addr && k.state === "live");
  return kids.flatMap((k, i) => {
    const last = i === kids.length - 1;
    return [{ t: k, lines: [...lead, last ? "└" : "├"] }, ...subTree(all, k.address, [...lead, last ? "" : "│"])];
  });
}

// A row's web servers, then its folder's links (at most 2): "3000 ↗" or "report ↗" opens the address in the browser.
function appChips(t, id, apps) {
  return (apps ?? []).slice(0, 2).map((app, i) => div()
    .id(`app-${id}-${i}`)
    .ml(4)
    .px(4)
    .flex_none()
    .rounded(4)
    .text_size(11.5)
    .text_color(t.accent)
    .cursor_pointer()
    .hover((s) => s.bg(t.hover))
    .tooltip(app.url)
    // The space row acts on mouse up (it can be dragged): stop the press too.
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_click((_e, cx) => {
      cx.stop_propagation();
      cx.spawn(async () => { await exec("open", [app.url]); });
    })
    .child(`${app.label ?? app.port} ↗`));
}

// The agent's icon from the app's program table: a one-color glyph or a picture.
function programIcon(p, size, color) {
  if (!p?.icon) return svg("mods/workspace-chrome/terminal.svg").size(size).flex_none().text_color(color);
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

// Status at the right end of an agent row. Idle shows nothing.
function agentStatus(t, status) {
  if (status === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).ml(6).mr(1).flex_none().text_color(t.working).spin(900);
  if (status === "blocked") return div().ml(6).flex_none().px(6).h(18).rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).flex().items_center().child("Needs you");
  if (status === "done") return div().ml(9).mr(3).size(7).flex_none().rounded(4).bg(t.done);
  return null;
}

// Where a space is now: its first terminal's live folder, else where it was made.
// `ps`: panes(), read once by the caller (each read copies every pane).
function place(s, ps) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return ps.find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}
const rowHeight = ({ tree }) => (tree ? 28 : 30);
const RAIL_CELL = 32;
// The "Spaces" header row with its + (new space) button. Hidden by the person's choice (2026-12-01);
// set to true to bring it back. cmd-shift-n still makes a space.
const SHOW_HEADER = false;
// A space's name and its git tail never shrink below this, so a short one ("api")
// stays readable instead of turning into an ellipsis next to a long branch.
const SIDE_MIN = 48;
const railCell = (el) => h_flex().flex_none().justify_center().child(el);
const where = (s, ps) => JSON.stringify([s.machine ?? null, place(s, ps)]);
const base = (path) => path.replace(/\/+$/, "").split("/").pop();
// A repo's name from its git folder: the folder holding .git, a bare repo's own
// name, or the folder holding a hidden bare repo (<project>/.bare).
const repoName = (common) => {
  if (common.endsWith("/.git")) return base(common.slice(0, -5));
  const own = base(common);
  return own === ".bare" ? base(common.slice(0, -own.length - 1)) : own.replace(/\.git$/, "");
};
// Changes made outside Herdr (an editor's save, a commit in another app): looked
// for this often, in repos the list shows, while the window is in front.
const FALLBACK = 60000;
// Places looked at together (two git runs each). All at once, a few hundred spaces
// run out of the app's open files (256 when started from the Dock on macOS) or
// past a machine core's 16 running execs, and those spaces wait for FALLBACK.
const AT_ONCE = 6;

// Both runs, finished: a place isn't done while one of its runs still holds a slot.
async function both(a, b) {
  const done = await Promise.allSettled([a, b]);
  const failed = done.find((d) => d.status === "rejected");
  if (failed) throw failed.reason;
  return done.map((d) => d.value);
}

// What a stored color name looks like on an avatar (the same in every mod
// that draws space avatars): one strong color per hue, light and dark alike.
const MARK = { ansi6: "#22a99a", ansi3: "#e3814f", ansi4: "#5b8def", ansi5: "#8b7cf6", ansi2: "#3fae6a", ansi1: "#d9649a" };

// Keep the whole leading emoji in the avatar (same rule in spaces and picker).
// Newer pictographs such as 🖥 may be drawn as emoji without VS16. A trailing
// selector, modifier or joiner can signal that we matched only part of a glyph.
const EMOJI = /^(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|(?:\p{Emoji_Presentation}|(?=[\u{1F000}-\u{1FFFF}])\p{Extended_Pictographic}|\p{Extended_Pictographic}(?=\uFE0F)|\p{Emoji_Modifier_Base}(?=\p{Emoji_Modifier}))\uFE0F?[\p{Emoji_Modifier}\u{E0020}-\u{E007F}]*(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*)(?![\p{Grapheme_Extend}\p{Emoji_Modifier}\u200D])/u;
function spaceAvatar(name) {
  return EMOJI.exec(name)?.[0] ?? ([...name][0]?.toUpperCase() ?? "?");
}

// A space speaks up only when something in it needs you.
export function glyph(status) {
  return status === "blocked" || status === "done" ? "●" : "·";
}

export function tone(t, status) {
  return t[status] ?? t.unknown;
}

// --- Web servers under the terminals (2026-12-02) ---

// How often the listening ports are read (lsof and ps), while the window shows.
const PORT_SCAN = 5000;
// Ports that answer HTTP but aren't an app: the Node inspector, Chrome's remote debugging, livereload.
const NOT_APPS = new Set([9222, 9229, 35729]);
// From here up, the system picks the port (macOS: 49152–65535). Agents' own servers use one
// (each Claude Code listens on one and answers HTTP); a dev server has a fixed port below.
const AUTO_PORTS = 49152;
// History lines read to find the address a server printed when it started.
const URL_LINES = "3000";
// Asset servers, by their process's command line (`node .../.bin/vite --mode development`,
// `bin/vite dev`, `webpack serve`). A tab that also runs another server (puma, rails) hides them:
// its link goes to the app. Alone (a front-end project), an asset server shows.
const ASSET_SERVERS = /(?:^|[\s/])(?:vite|webpack|webpack-dev-server|shakapacker-dev-server|webpacker-dev-server)(?=\s|$)/;

// `lsof -Fpn` output -> pid -> its listening ports.
function listening(out) {
  const by = new Map();
  let pid = 0;
  for (const line of (out ?? "").split("\n")) {
    if (line[0] === "p") pid = Number(line.slice(1));
    else if (line[0] === "n" && pid) {
      const port = Number(line.slice(line.lastIndexOf(":") + 1));
      if (!port || port >= AUTO_PORTS || NOT_APPS.has(port)) continue;
      if (!by.has(pid)) by.set(pid, new Set());
      by.get(pid).add(port);
    }
  }
  return by;
}

// The host a server (or an agent) printed for `port`, without the path: the app's start page, not
// a page someone mentioned. A name (app.lvh.me, localhost) wins over a loopback IP, a loopback IP
// over a network one; the latest wins a tie. A wildcard (0.0.0.0, [::]) and the IPv6 loopback
// ([::1]) are localhost.
function urlIn(text, port) {
  const found = [...(text ?? "").matchAll(new RegExp(`https?://[^\\s'"<>()/]+:${port}(?![0-9])`, "g"))];
  let best = null, bestRank = Infinity;
  for (const m of found) {
    const url = m[0].replace(/\/\/(?:0\.0\.0\.0|\[::1?\])(?=:)/, "//localhost");
    const host = url.replace(/^https?:\/\//, "").replace(new RegExp(`:${port}.*$`), "");
    const rank = /^(?:127\.|\[::1\])/.test(host) ? 2 : /^[\d.]+$|^\[/.test(host) ? 3 : host === "localhost" ? 1 : 0;
    if (rank <= bestRank) { best = url; bestRank = rank; }
  }
  return best;
}

// A row's links: its servers ({ port, url }, lowest port first), then its folder's links ({ label, url }).
function mergeApps(...lists) {
  const by = new Map();
  for (const app of lists.flat()) {
    const key = app.port ?? app.url;
    if (!by.has(key)) by.set(key, app);
  }
  const all = [...by.values()];
  return [...all.filter((a) => a.port).sort((a, b) => a.port - b.port), ...all.filter((a) => !a.port)];
}

// --- Links from a file (2026-12-02) ---

// A folder's fixed links (a deployed report, staging), in a file the person writes:
// `{ "report": "https://my-report.example.com" }` shows "report ↗". The mod looks in the terminal's
// live folder, then each folder above it, up to the home folder: the nearest file wins (an empty
// `{}` hides a parent's links). The global git ignore file (~/.gitignore) lists it.
const LINKS_FILE = ".herdr-links.json";
// How long a folder's answer (its file, or no file) is kept before the file is read again.
const LINKS_TTL = 15000;

// The file's text -> [{ label, url }]; only http(s) addresses. Invalid JSON: no links.
function parseLinks(text) {
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== "object" || Array.isArray(data)) return [];
    return Object.entries(data)
      .filter(([, url]) => typeof url === "string" && /^https?:\/\//.test(url))
      .map(([label, url]) => ({ label, url }));
  } catch {
    return [];
  }
}

export default class Spaces extends View {
  init(_props, cx) {
    this.git = {}; // where() -> { name, branch, ahead, behind, repo, linked }, null: not a repo
    this.checked = {}; // where() -> when it was last looked at
    this.unsure = new Set(); // where()s git couldn't answer for (a machine away)
    this.pending = new Set(); // where()s to look at next
    this.busy = {}; // pane -> an agent working or a program in front of its shell
    this.ready = {}; // machine -> its layout was readable at the last look
    this.at = {}; // space -> its where() at the last look
    this.watching = new Map(); // local repos' pending folder watches
    // Spaces made while this runs wait (at most a moment) for their git, so a
    // worktree appears under its repo instead of jumping there.
    this.shown = new Set(spaces().map((s) => s.id));
    this.born = {};
    this.pressed = null;
    this.over = null;
    // An agent row being dragged: { address, space, machine, name, program, tabName, paneName,
    // x0, y0 (the press), moving (past 5 px), target (a space id, "new" or null), at, ghost }.
    this.drag = null;
    this.scroll = ScrollHandle.new(); // the list's position: the active space is brought into view through it
    this.activeAt = -1; // the active space's place among the list's children (headers and rows), -1 when not drawn
    this.machines = [];
    try {
      this.reconnecting = JSON.parse(localStorage.getItem("machines.reconnecting") ?? "{}");
      if (!this.reconnecting || typeof this.reconnecting !== "object" || Array.isArray(this.reconnecting)) this.reconnecting = {};
      for (const state of Object.values(this.reconnecting)) state.busy = false;
    } catch { this.reconnecting = {}; }
    try { this.folded = new Set(JSON.parse(localStorage.getItem("machines.folded") ?? "[]")); } catch { this.folded = new Set(); }
    // Web servers: terminal -> [{ port, url }], and what is known of each process and port.
    this.ports = new Map();
    this.pids = new Map(); // terminal -> its own process (from `hc get`)
    this.http = new Map(); // "pid:port" -> it answers HTTP
    this.urls = new Map(); // "terminal:pid:port" -> { url, found, tries }
    // Links files: terminal -> [{ label, url }], and each folder's answer.
    this.links = new Map();
    this.linkFiles = new Map(); // JSON [machine, folder] -> { links: [...] | null (no file), at }
    if (!checking()) {
      this.scanPorts(cx);
      cx.timer.every(PORT_SCAN, (cx) => this.scanPorts(cx));
    }
    this.refreshMachines(cx);
    cx.timer.every(15000, cx => this.refreshMachines(cx));
    // Refresh only when the refs could have changed (see `due`).
    cx.timer.every(250, (cx) => this.checkNew(cx));
    // cmd-up / cmd-down (keys.json "my-spaces.prev" / "my-spaces.next"): the row above or below.
    // Keys reach a shown copy only: with the sidebar hidden, they do nothing.
    if (!checking()) cx.spawn(async () => {
      for (;;) {
        const c = String(await nextCommand());
        if (c.endsWith("next")) this.go(1);
        else if (c.endsWith("prev")) this.go(-1);
      }
    });
  }

  // The rows under the spaces in list order, as places to go: agents, kept sub-agents
  // (they have a pane) and tabs without agents. A sub-agent without a pane is skipped (it opens a peek).
  stops() {
    const by = this.agentsBy ?? this.spaceAgents();
    return (this.lastRows ?? []).flatMap((r) => (by.get(r.w.id) ?? []).flatMap((x) => x.a
      ? [{ terminal: x.a.address, pane: x.a.pane, tab: x.tabId },
        ...x.subs.filter((s) => this.listed.has(s.t.address)).map((s) => ({ terminal: s.t.address }))]
      : [{ space: r.w.id, tab: x.tab.id }]));
  }

  // From the row on screen (the focused agent, else the shown tab's first row) to the next one, wrapping.
  go(step) {
    const stops = this.stops();
    if (!stops.length) return;
    const f = focused();
    let at = stops.findIndex((s) => s.terminal && s.terminal === f?.terminal);
    if (at < 0) at = stops.findIndex((s) => s.tab && s.tab === f?.tab);
    const to = stops[at < 0 ? (step > 0 ? 0 : stops.length - 1) : (at + step + stops.length) % stops.length];
    if (to.terminal) run("pane.focus", to.pane ? { pane: to.pane } : { terminal: to.terminal });
    else { run("space.select", { id: to.space }); run("tab.select", { id: to.tab }); }
  }

  checkNew(cx) {
    const now = Date.now();
    const sp = spaces();
    for (const s of sp) if (!this.shown.has(s.id)) this.born[s.id] ??= now;
    const due = this.due(now, sp, panes());
    if (due.size) this.refreshGit(due, cx);
    if (sp.some((s) => !this.shown.has(s.id)) || this.orderingDue(now)) cx.notify();
  }

  // Places whose git could have changed: new ones (a new space, a cd), where a
  // command or an agent's turn just ended (a checkout, a commit, edits), those on
  // a machine that is back, and repos in view whose fallback is due.
  due(now, sp, ps) {
    // Moved there: what it knew of that place may be old.
    const at = {};
    for (const s of sp) at[s.id] = where(s, ps);
    const keys = new Set(Object.values(at).filter((k) => JSON.parse(k)[1]));
    for (const k of Object.keys(this.git)) if (!keys.has(k)) {
      delete this.git[k];
      delete this.checked[k];
      this.unsure.delete(k);
    }
    const repos = new Set(Object.values(this.git).filter(Boolean).map((g) => g.repo));
    for (const [repo, pending] of this.watching) if (!repos.has(JSON.stringify([null, repo]))) {
      this.watching.delete(repo);
      pending.cancel();
    }
    const due = new Set([...keys].filter((k) => !(k in this.git)));
    for (const [id, k] of Object.entries(at)) if (this.at[id] && this.at[id] !== k && keys.has(k)) due.add(k);
    this.at = at;
    const spaceOf = {};
    for (const s of sp) for (const t of s.tabs ?? []) spaceOf[t.id] = s;
    const busy = {};
    for (const p of ps) {
      if (!p.terminal || !spaceOf[p.tab]) continue;
      busy[p.pane] = p.status === "working" || !(p.program?.shell || p.program?.agent);
      if (this.busy[p.pane] && !busy[p.pane]) this.sameRepo(at[spaceOf[p.tab].id], keys).forEach((k) => due.add(k));
    }
    this.busy = busy;
    for (const m of machines()) {
      const ready = m.layout === "ready";
      if (ready && this.ready[m.name] === false) for (const k of keys) if (JSON.parse(k)[0] === m.name) due.add(k);
      this.ready[m.name] = ready;
    }
    if (window().active) {
      for (const k of keys) {
        const asks = this.git[k] || this.unsure.has(k);
        if (asks && !this.folded.has(JSON.parse(k)[0]) && now - (this.checked[k] ?? 0) > FALLBACK) due.add(k);
      }
    }
    return due;
  }

  // `key` and the other places in its repo (a commit there moves their ahead/behind).
  sameRepo(key, keys) {
    const repo = this.git[key]?.repo;
    return [key, ...(repo ? [...keys].filter((k) => this.git[k]?.repo === repo) : [])];
  }

  // One look at the listening ports at a time; nothing while the window is hidden.
  scanPorts(cx) {
    if (this.scanning || window()?.visible === false) return;
    this.scanning = true;
    cx.spawn(async (cx) => {
      try { await this.findPorts(); } catch {}
      try { await this.findLinks(); } catch {}
      this.scanning = false;
      const key = JSON.stringify([[...this.ports], [...this.links]]);
      if (key !== this.portsKey) {
        this.portsKey = key;
        cx.notify();
      }
    });
  }

  // Each local terminal's process tree, and the ports its processes listen on that answer HTTP.
  async findPorts() {
    const live = terminals().filter((t) => t.state === "live" && !String(t.address).includes("/"));
    const addresses = new Set(live.map((t) => t.address));
    for (const a of this.pids.keys()) if (!addresses.has(a)) this.pids.delete(a);
    await Promise.all(live.filter((t) => !this.pids.has(t.address)).map(async (t) => {
      if (t.pid) return this.pids.set(t.address, t.pid);
      const r = await hc(["get", t.address, "--json"]);
      const pid = r.code === 0 ? JSON.parse(r.stdout).pid : null;
      if (pid) this.pids.set(t.address, pid);
    }));
    const [ps, ls] = await Promise.all([
      exec("ps", ["-axo", "pid=,ppid=,args="]),
      exec("lsof", ["-nP", "-iTCP", "-sTCP:LISTEN", "-Fpn"]),
    ]);
    const kids = new Map(), args = new Map();
    for (const line of ps.stdout.split("\n")) {
      const m = /^\s*(\d+)\s+(\d+)\s?(.*)$/.exec(line);
      if (!m) continue;
      const pid = Number(m[1]), ppid = Number(m[2]);
      args.set(pid, m[3]);
      if (!kids.has(ppid)) kids.set(ppid, []);
      kids.get(ppid).push(pid);
    }
    const open = listening(ls.stdout);
    const ports = new Map();
    const seenHttp = new Set(), seenUrls = new Set();
    for (const t of live) {
      const root = this.pids.get(t.address);
      if (!root) continue;
      const apps = [];
      const queue = [root], seen = new Set();
      while (queue.length) {
        const pid = queue.pop();
        if (seen.has(pid)) continue;
        seen.add(pid);
        queue.push(...(kids.get(pid) ?? []));
        for (const port of open.get(pid) ?? []) {
          if (apps.some((a) => a.port === port)) continue;
          seenHttp.add(`${pid}:${port}`);
          if (!(await this.answersHttp(pid, port))) continue;
          seenUrls.add(`${t.address}:${pid}:${port}`);
          apps.push({ port, url: await this.urlOf(t.address, pid, port), asset: ASSET_SERVERS.test(args.get(pid) ?? "") });
        }
      }
      if (apps.length) ports.set(t.address, mergeApps(apps));
    }
    for (const k of this.http.keys()) if (!seenHttp.has(k)) this.http.delete(k);
    for (const k of this.urls.keys()) if (!seenUrls.has(k)) this.urls.delete(k);
    this.ports = ports;
  }

  // Each terminal's links file, from its live folder (a pane's, else the terminal's foreground
  // program's). Remote terminals too: their files are read on their machine.
  async findLinks() {
    const now = Date.now();
    for (const [k, v] of this.linkFiles) if (now - v.at > 4 * LINKS_TTL) this.linkFiles.delete(k);
    const machineOf = new Map(spaces().flatMap((s) => (s.tabs ?? []).map((tab) => [tab.id, s.machine ?? null])));
    const at = new Map(); // terminal -> [machine, folder]
    for (const p of panes()) if (p.terminal && p.cwd) at.set(p.terminal, [machineOf.get(p.tab) ?? null, p.cwd]);
    for (const t of terminals()) {
      if (t.state !== "live" || at.has(t.address)) continue;
      const folder = t.foreground?.cwd ?? t.cwd;
      const cut = String(t.address).lastIndexOf("/");
      if (folder) at.set(t.address, [cut > 0 ? t.address.slice(0, cut) : null, folder]);
    }
    const links = new Map();
    for (const [address, [on, folder]] of at) {
      const found = await this.linksFor(on, folder);
      if (found.length) links.set(address, found);
    }
    this.links = links;
  }

  // The nearest links file from `folder` up: to the home folder here, to / on another machine.
  async linksFor(on, folder) {
    const top = on ? "/" : home();
    let dir = folder.replace(/\/+$/, "") || "/";
    for (;;) {
      const found = await this.linksFile(on, dir);
      if (found) return found;
      if (dir === "/" || dir === top || (!on && !dir.startsWith(`${top}/`))) return [];
      dir = dir.slice(0, dir.lastIndexOf("/")) || "/";
    }
  }

  // One folder's file: its links, or null when it has none. Kept for LINKS_TTL.
  async linksFile(on, dir) {
    const key = JSON.stringify([on, dir]);
    const known = this.linkFiles.get(key);
    if (known && Date.now() - known.at < LINKS_TTL) return known.links;
    const text = await readTextFile(`${dir === "/" ? "" : dir}/${LINKS_FILE}`, { on }).catch(() => null);
    const links = text == null ? null : parseLinks(text);
    this.linkFiles.set(key, { links, at: Date.now() });
    return links;
  }

  // Asked once per process and port: any HTTP answer (even an error page) is a web server.
  // A database or a debugger isn't. A timeout (an app still compiling) is asked again next time.
  async answersHttp(pid, port) {
    const key = `${pid}:${port}`;
    if (this.http.has(key)) return this.http.get(key);
    const r = await exec("curl", ["-s", "-o", "/dev/null", "-m", "2", "-w", "%{http_code}", `http://localhost:${port}/`]).catch(() => null);
    if (!r) return false;
    const code = r.stdout.trim();
    const http = Boolean(code) && code !== "000";
    if (http || r.code !== 28) this.http.set(key, http);
    return http;
  }

  // The address the server printed in its terminal (read up to 3 times while it doesn't show),
  // else http://localhost:<port>.
  async urlOf(address, pid, port) {
    const key = `${address}:${pid}:${port}`;
    const known = this.urls.get(key);
    if (known && (known.found || known.tries >= 3)) return known.url;
    const r = await hc(["read", address, "--lines", URL_LINES]).catch(() => null);
    const url = urlIn(r?.code === 0 ? r.stdout : "", port);
    this.urls.set(key, { url: url ?? `http://localhost:${port}`, found: Boolean(url), tries: (known?.tries ?? 0) + 1 });
    return this.urls.get(key).url;
  }

  refreshMachines(cx) {
    cx.spawn(async cx => {
      try { const r = await hc(["machine", "ls", "--json"]); if (r.code === 0) this.machines = (JSON.parse(r.stdout).machines ?? []).filter((m) => !m.temporary); } catch {}
      cx.notify();
    });
  }

  rebuilt(machine) {
    return machine?.state === "unreachable" && /^a different core answers there \("[^"]+"\)$/.test(machine.why ?? "");
  }

  reconnect(machine, cx) {
    const name = machine.name;
    if (this.reconnecting[name]?.busy) return;
    const state = this.reconnecting[name] ??= { machine, removed: false };
    state.busy = true;
    state.error = null;
    localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
    cx.notify();
    cx.spawn(async cx => {
      try {
        const ask = async args => {
          const r = await hc([...args, "--json"]);
          if (r.code !== 0) {
            let error;
            try { error = JSON.parse(r.stdout || r.stderr).error?.message; } catch {}
            throw new Error(error || r.stderr || r.stdout || "Couldn't connect.");
          }
        };
        if (!state.removed) {
          await ask(["machine", "rm", name]);
          state.removed = true;
          localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
        }
        const args = ["machine", "add"];
        if (machine.via) args.push("--via", machine.target);
        else args.push(machine.target);
        args.push("--name", name);
        if (machine.session) args.push("--session", machine.session);
        if (machine.temporary) args.push("--temp");
        await ask(args);
        this.folded.delete(name);
        localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
        delete this.reconnecting[name];
      } catch (e) {
        state.error = String(e.message ?? e);
        state.busy = false;
      }
      localStorage.setItem("machines.reconnecting", JSON.stringify(this.reconnecting));
      this.refreshMachines(cx);
      cx.notify();
    });
  }

  // One look at a time, each place once however often it was asked for meanwhile.
  refreshGit(keys, cx) {
    for (const k of keys) this.pending.add(k);
    if (this.refreshing) return;
    this.refreshing = true;
    cx.spawn(async (cx) => {
      while (this.pending.size) {
        const keys = [...this.pending];
        this.pending.clear();
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(AT_ONCE, keys.length) }, async () => {
          while (next < keys.length) await this.check(keys[next++], cx);
        }));
      }
      this.refreshing = false;
      cx.notify();
    });
  }

  // One place's git: branch, ahead/behind, its repo.
  async check(key, cx) {
    const [on, cwd] = JSON.parse(key);
    this.checked[key] = Date.now();
    this.unsure.delete(key);
    try {
      // Ref-only reads avoid scanning the worktree or waking its index watch.
      // Two reads: a folder name may itself contain a newline.
      const [r, common] = await both(
        exec("git", ["rev-parse", "--path-format=absolute", "--show-toplevel"], { cwd, on }),
        exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd, on }),
      );
      if (r.code !== 0 || common.code !== 0) {
        // Only git's own "no" is remembered as no repo; anything else is asked again.
        if (!/not a git repository/i.test(r.code !== 0 ? r.stderr : common.stderr)) {
          this.unsure.add(key);
          this.git[key] ??= null;
        } else this.git[key] = null;
        return;
      }
      // The repo's own .git folder names it; a worktree's top differs from it.
      const top = r.stdout.replace(/\n$/, ""), repo = common.stdout.replace(/\n$/, "");
      const [branch, counts] = await both(
        exec("git", ["symbolic-ref", "-q", "HEAD"], { cwd, on }),
        exec("git", ["rev-list", "--left-right", "--count", "HEAD...@{upstream}"], { cwd, on }),
      );
      const name = repoName(repo);
      const [ahead, behind] = counts.code === 0 ? counts.stdout.trim().split(/\s+/).map(Number) : [0, 0];
      const info = { name, branch: branch.code === 0 ? branch.stdout.trim().replace(/^refs\/heads\//, "") : "(detached)", ahead, behind, repo: JSON.stringify([on, repo]), linked: repo !== `${top}/.git` };
      this.git[key] = info;
      if (!on) this.watch(repo, cx);
    } catch {
      // Couldn't ask (the machine is away): keep what it showed, look again later.
      this.git[key] ??= null;
      this.unsure.add(key);
    }
  }

  watch(repo, cx) {
    if (this.watching.has(repo)) return;
    const pending = watchFolder(repo);
    this.watching.set(repo, pending);
    cx.spawn(async (cx) => {
      let current = pending;
      try {
        for (;;) {
          await current;
          if (this.watching.get(repo) !== current) return;
          const mine = JSON.stringify([null, repo]);
          const keys = Object.keys(this.git).filter((k) => this.git[k]?.repo === mine);
          if (!keys.length) break;
          this.refreshGit(keys, cx);
          current = watchFolder(repo);
          this.watching.set(repo, current);
        }
      } catch {}
      if (this.watching.get(repo) === current) this.watching.delete(repo);
    });
  }

  // space id -> its rows in tab order: top-level agents ({ a, name, subs, tabId }), each with
  // its live sub-agents, and tabs that run no agent ({ tab, lead, name, tabId }).
  // A kept sub-agent (one with a pane) shows in its parent's tree only.
  spaceAgents() {
    const list = agents();
    this.listed = new Map(list.map((a) => [a.address, a.status]));
    const all = terminals();
    const trees = new Map(list.map((a) => [a.address, subTree(all, a.address)]));
    const nested = new Set([...trees.values()].flatMap((s) => s.map((x) => x.t.address)));
    const top = list.filter((a) => !nested.has(a.address));
    // Read the pane snapshot once: every host read copies the whole list into JS.
    const ps = panes();
    const leads = leadPanes(ps);
    // terminal -> the git branch in its pane's live folder (a sub-agent without a pane has none).
    this.branches = new Map(ps.filter((p) => p.terminal && p.branch).map((p) => [p.terminal, p.branch]));
    // tab -> the terminals of its panes (their web servers show on the tab's rows).
    this.tabTerminals = new Map();
    for (const p of ps) if (p.terminal) {
      if (!this.tabTerminals.has(p.tab)) this.tabTerminals.set(p.tab, []);
      this.tabTerminals.get(p.tab).push(p.terminal);
    }
    const tabs = new Map(spaces().flatMap((s) => (s.tabs ?? []).map((tab, n) => [tab.id, { ...tab, n: n + 1 }])));
    const perTab = new Map();
    for (const a of top) perTab.set(a.tab, (perTab.get(a.tab) ?? 0) + 1);
    // A pane someone named, else the tab's name or the agent's title. An automatic tab number says nothing: the program's name instead.
    const name = (a) => {
      if (a.pane_name) return a.pane_name;
      const tab = tabs.get(a.tab);
      const many = perTab.get(a.tab) > 1;
      const raw = tab ? title(many ? { ...tab, named: false } : tab, many ? a : leads.get(a.tab)) : clean(a.title);
      return !raw || /^\d+$/.test(raw) ? a.program?.name || raw || a.address : raw;
    };
    // A tab without agents shows as itself: its focused terminal (else its first pane) gives the
    // icon and branch. A name someone gave the tab, else the pane's, else the program's.
    const withAgent = new Set(list.map((a) => a.tab));
    const firstPane = new Map();
    for (const p of ps) if (!firstPane.has(p.tab)) firstPane.set(p.tab, p);
    const tabName = (tab, p) => (tab.named ? tab.name : p?.name || (p?.terminal ? p.program?.name : p?.title)) || "Terminal";
    // Rows in tab order: each tab's top-level agents, or the tab itself when it runs none.
    const by = new Map();
    const placed = new Set();
    for (const s of spaces()) {
      const rows = [];
      for (const tab of s.tabs ?? []) {
        const mine = top.filter((a) => a.tab === tab.id);
        for (const a of mine) {
          rows.push({ a, name: name(a), subs: trees.get(a.address), tabId: tab.id });
          placed.add(a.address);
        }
        // A tab whose only agent is a kept sub-agent shows in its parent's tree, not twice.
        if (!mine.length && !withAgent.has(tab.id)) {
          const lead = leads.get(tab.id) ?? firstPane.get(tab.id);
          rows.push({ tab, lead, name: tabName(tab, lead), tabId: tab.id });
        }
      }
      by.set(s.id, rows);
    }
    // An agent whose tab isn't listed (yet) still shows under its space.
    for (const a of top) {
      if (placed.has(a.address)) continue;
      if (!by.has(a.space)) by.set(a.space, []);
      by.get(a.space).push({ a, name: name(a), subs: trees.get(a.address), tabId: a.tab });
    }
    // Two rows in one space that read the same get their tab's place.
    for (const rows of by.values()) {
      const count = {};
      for (const r of rows) count[r.name] = (count[r.name] ?? 0) + 1;
      for (const r of rows) if (count[r.name] > 1) r.name = `${r.name} · tab ${tabs.get(r.tabId)?.n ?? "?"}`;
    }
    // Quiet spaces show their space row only: one tab, one pane, a shell at its prompt, no agent.
    // A program in front of the shell or an agent opens the space again (row() also checks web servers).
    const paneCount = new Map();
    for (const p of ps) paneCount.set(p.tab, (paneCount.get(p.tab) ?? 0) + 1);
    this.paneCount = paneCount; // a tab row can be dragged only with one pane (see agentRows)
    this.quiet = new Map(); // space id -> its shell's terminal
    for (const s of spaces()) {
      const tabList = s.tabs ?? [], rows = by.get(s.id) ?? [];
      if (tabList.length !== 1 || paneCount.get(tabList[0].id) !== 1 || rows.length !== 1 || !rows[0].tab) continue;
      const p = rows[0].lead;
      if (p?.terminal && p.program?.shell && !p.program?.agent && p.status !== "working") this.quiet.set(s.id, p.terminal);
    }
    return by;
  }

  // The agent rows under a space row; `tree`: the space is a worktree, indented under its checkout.
  agentRows(w, tree, t) {
    const rows = this.agentsBy?.get(w.id) ?? [];
    // The tree line starts under the space's tile (or a worktree's branch icon).
    const indent = tree ? 36 : 16;
    const shown = focused()?.agent;
    // What a drag moves (see moveTerminal): the terminal, and the names to give it again there.
    const named = (tabId) => (w.tabs ?? []).find((tb) => tb.id === tabId && tb.named)?.name ?? null;
    const move = (address, name, program, tabId, paneName) =>
      ({ address, name, program, tabId, tabName: named(tabId), paneName: paneName || null, space: w.id, machine: w.machine ?? null });
    const specs = rows.flatMap((r, i) => {
      const last = i === rows.length - 1;
      // A tab without agents: no status; selected while it's the tab on screen.
      if (r.tab) return [{
        id: `tab-${r.tab.id}`,
        tabId: r.tabId,
        name: r.name,
        branch: r.lead?.branch,
        program: r.lead?.program,
        status: null,
        on: w.active && r.tab.active,
        lines: [last ? "└" : "├"],
        click: () => { run("space.select", { id: w.id }); run("tab.select", { id: r.tab.id }); },
        // A tab with splits doesn't drag: only one of its panes would move.
        move: r.lead?.terminal && this.paneCount?.get(r.tab.id) === 1 ? move(r.lead.terminal, r.name, r.lead.program, r.tabId, r.lead.name) : null,
      }];
      const a = r.a;
      return [
        { id: a.address, address: a.address, tabId: r.tabId, name: r.name, branch: this.branches.get(a.address), program: a.program, status: a.status, on: a.focused, lines: [last ? "└" : "├"], click: () => run("pane.focus", { pane: a.pane }),
          move: move(a.address, r.name, a.program, r.tabId, a.pane_name) },
        ...r.subs.map((s) => {
          const k = s.t;
          return {
            id: k.address,
            address: k.address,
            tabId: r.tabId,
            name: k.name || k.template || k.program?.name || k.address,
            branch: this.branches.get(k.address),
            program: k.program,
            status: kidStatus(k, this.listed),
            on: k.address === shown,
            lines: [last ? "" : "│", ...s.lines],
            // A kept sub-agent has a pane; the others open in a peek.
            click: () => run(this.listed.has(k.address) ? "pane.focus" : "terminal.peek", { terminal: k.address }),
          };
        }),
      ];
    });
    // The tab on screen always has a selected row: when the focused pane isn't an agent
    // (a shell or a mod beside it), its first row is selected.
    if (w.active && !specs.some((s) => s.on)) {
      const onTab = (w.tabs ?? []).find((tb) => tb.active)?.id;
      const first = specs.find((s) => s.tabId === onTab);
      if (first) first.on = true;
    }
    // Web servers and links files: an agent's or sub-agent's own on its row. Those of a pane without
    // a row (a shell beside an agent, or any pane of a tab without agents) on its tab's first row.
    const ports = this.ports ?? new Map();
    const links = this.links ?? new Map();
    const own = (address) => mergeApps(ports.get(address) ?? [], links.get(address) ?? []);
    const rowed = new Set(specs.map((s) => s.address).filter(Boolean));
    const firsts = new Set();
    for (const s of specs) {
      s.apps = s.address ? own(s.address) : [];
      if (firsts.has(s.tabId)) continue;
      firsts.add(s.tabId);
      const others = (this.tabTerminals?.get(s.tabId) ?? []).filter((a) => !rowed.has(a));
      s.apps = mergeApps(s.apps, ...others.map(own));
    }
    // A tab with an app server (puma, rails) hides its asset servers (Vite, webpack) on all its rows.
    const withApp = new Set(specs.filter((s) => s.apps.some((a) => a.port && !a.asset)).map((s) => s.tabId));
    for (const s of specs) if (withApp.has(s.tabId)) s.apps = s.apps.filter((a) => !a.asset);
    // A folder's link shows once per tab, on its first row (two agents in one folder share it).
    const linked = new Set();
    for (const s of specs) s.apps = s.apps.filter((a) => {
      if (a.port) return true;
      const key = `${s.tabId} ${a.url}`;
      if (linked.has(key)) return false;
      linked.add(key);
      return true;
    });
    return specs.map((s) => this.agentRow(t, s, indent));
  }

  agentRow(t, r, indent) {
    const status = agentStatus(t, r.status);
    // Name line 18px, branch line 16px: centered in 26px or 42px, the name line's middle
    // stays 13px from the top, where the tree line's corner is.
    return h_flex()
      .id(`agent-${r.id}`)
      .h(r.branch ? 42 : 26)
      .flex_none()
      .pl(indent)
      .pr(8)
      .rounded(8)
      .items_center()
      .text_size(12.5)
      .cursor_pointer()
      // The row on screen (focused agent or shown tab) has the selected background and bright text.
      .when(r.on, (el) => el.bg(t.selected))
      .when(!r.on, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click(r.click)
      // A press can start a drag: it starts only once the pointer moves 5 px (render's window handlers).
      .when(Boolean(r.move), (el) => el.on_mouse_down("left", (e) => {
        this.drag = { ...r.move, x0: e.position.x, y0: e.position.y, moving: false, target: null, at: null, ghost: null };
      }))
      .when(this.drag?.moving === true && this.drag.address === r.move?.address, (el) => el.opacity(0.4))
      .children(r.lines.map((l) => div().self_start().mt(-4).w(9).h(17).mr(4).flex_none()
        .when(Boolean(l), (el) => el.border_l(1.5).border_color(t.input))
        .when(l === "└" || l === "├", (el) => el.border_b(1.5).rounded_bl(6))))
      .child(v_flex().flex_1().min_w(0)
        .child(h_flex().h(18).items_center()
          .child(div().mr(8).flex_none().child(programIcon(r.program, 14, r.on ? t.foreground : t.muted)))
          .child(div().flex_1().min_w(0).truncate().text_color(r.on ? t.foreground : t.muted).child(r.name))
          .children(appChips(t, r.id, r.apps))
          .when(Boolean(status), (el) => el.child(status)))
        // The branch under the name, lined up with the name's first letter.
        .when(Boolean(r.branch), (el) => el.child(h_flex().h(16).pl(22).gap(4).items_center().text_size(11).text_color(t.dim)
          .child(svg("mods/workspace-chrome/git-branch.svg").size(11).flex_none())
          .child(div().flex_1().min_w(0).truncate().child(r.branch)))));
  }

  menu(w) {
    // A popup is as tall as its items; height is only the most.
    openOverlay({ mod: "menu", kind: "popup", width: 200, height: 260, props: { tab: "space", target: { id: w.id } } });
  }

  // Moves a dragged row's terminal to space `to` (a new tab there), or to a new space when `to` is null.
  // Herdr has no command for it, and new labels alone don't move a pane. So: terminal.park takes the
  // pane away (the program keeps running, and park drops its herdr labels), then new herdr.space and
  // herdr.tab labels make Herdr adopt it there; an id Herdr doesn't know makes a new space or tab.
  moveTerminal(m, to, cx) {
    const hex = () => Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
    // Labels take the machine's own ids: a remote space's id starts with "<machine>/".
    const space = to ? to.slice(to.indexOf("/") + 1) : `sp${hex()}`;
    const tab = `tb${hex()}`;
    const labels = async () => {
      try { return JSON.parse((await hc(["get", m.address, "--json"])).stdout).labels ?? {}; } catch { return null; }
    };
    cx.spawn(async (cx) => {
      run("terminal.park", { terminal: m.address });
      let parked = false;
      for (let i = 0; i < 60 && !parked; i++) {
        const l = await labels();
        parked = Boolean(l) && !l["herdr.space"];
        if (!parked) await cx.sleep(50);
      }
      if (!parked) {
        notify({ title: "Could not move it", body: `${m.name} stays where it was.`, level: "error" });
        return;
      }
      await hc(["label", m.address, `herdr.space=${space}`, `herdr.tab=${tab}`]);
      // Then go to it, with the tab's and the pane's names, if someone gave them.
      for (let i = 0; i < 60; i++) {
        const p = panes().find((x) => x.terminal === m.address && (x.tab === tab || x.tab.endsWith(`/${tab}`)));
        if (p) {
          if (m.tabName) run("tab.rename", { id: p.tab, name: m.tabName });
          if (m.paneName) run("pane.rename", { pane: p.pane, name: m.paneName });
          run("pane.focus", { pane: p.pane });
          return;
        }
        await cx.sleep(50);
      }
    });
  }

  orderingDue(now) {
    return this.ordering && now - this.ordering.at >= 1000
      && this.ordering.machines.every(name => machines().some(m => m.name === name && m.layout === "ready"));
  }

  // Spaces in order, each worktree space moved under its main checkout's.
  ordered() {
    const sp = spaces(), ps = panes();
    const ready = (w) => this.shown.has(w.id) || where(w, ps) in this.git || Date.now() - (this.born[w.id] ??= Date.now()) > 1500;
    for (const w of sp) if (!this.shown.has(w.id) && ready(w)) this.shown.add(w.id);
    const list = sp.map((w, i) => ({ w, i, g: this.git[where(w, ps)] ?? null }));
    const mains = new Set(list.filter((r) => r.g && !r.g.linked).map((r) => r.g.repo));
    const nested = (r) => r.g?.linked && mains.has(r.g.repo);
    const out = [];
    const placed = new Set(); // repos whose worktrees are listed (under the first of its spaces)
    for (const r of list) {
      if (nested(r)) continue;
      out.push({ ...r, tree: null });
      if (!r.g || r.g.linked || placed.has(r.g.repo)) continue;
      placed.add(r.g.repo);
      const kids = list.filter((k) => nested(k) && k.g.repo === r.g.repo);
      kids.forEach((k, n) => out.push({ ...k, tree: n === kids.length - 1 ? "└─" : "├─" }));
    }
    // Simulate the batch so later indexes include earlier moves. An attempted
    // write can lose a sync conflict: allow the echo to settle before retrying.
    const order = sp.map(w => w.id);
    const target = out.map(r => r.w.id);
    const key = JSON.stringify([order, target, machines()]);
    if (order.every((id, i) => id === target[i])) {
      this.ordering = null;
    } else if (this.ordering?.key !== key || this.orderingDue(Date.now())) {
      const moved = new Set();
      this.ordering = { key, at: Date.now(), machines: [] };
      for (let i = 0; i < out.length; i++) {
        const from = order.indexOf(out[i].w.id);
        if (from === i) continue;
        run("space.move", { id: out[i].w.id, index: i + 1 });
        moved.add(out[i].w.machine ?? null);
        order.splice(i, 0, order.splice(from, 1)[0]);
      }
      this.ordering.machines = [...moved];
    }
    return out.filter(r => this.shown.has(r.w.id));
  }

  // The rows, under a header per machine once one isn't this computer.
  grouped(t, collapsed) {
    const rows = this.ordered();
    this.lastRows = rows; // the agent order follows these
    const draw = (r) => (collapsed ? this.compact(r, t) : this.row(r, t));
    // Where the active space's row lands among the children this returns: the list scrolls by its direct
    // children, and machine headers, login notes and loading rows count too.
    this.activeAt = -1;
    let before = 0;
    const remote = [...new Set([...rows.map(r => r.w.machine).filter(Boolean), ...this.machines.map(m => m.name), ...Object.keys(this.reconnecting)])].sort();
    const loading = m => {
      const layout = machines().find(k => k.name === m)?.layout;
      return layout === "loading" || (!layout && this.machines.some(k => k.name === m && k.state === "connected"))
        || spaces().some(s => (s.machine ?? null) === m && !this.shown.has(s.id));
    };
    const loadingRow = m => h_flex().id(`machine-loading-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).items_center().when(collapsed, el => el.justify_center()).text_size(12).text_color(t.dim).child(collapsed ? "…" : "Loading…");
    if (!remote.length) {
      if (loading(null) && !rows.length) return [loadingRow(null)];
      this.activeAt = rows.findIndex(r => r.w.active);
      return rows.map(draw);
    }
    const machineNames = [null, ...remote];
    return machineNames.flatMap((m) => {
      const mine = rows.filter((r) => (r.w.machine ?? null) === m);
      const repair = this.reconnecting[m];
      const machine = this.machines.find(k => k.name === m) ?? repair?.machine;
      const connected = !m || machine?.state === "connected";
      const rebuilt = this.rebuilt(machine) || !!repair;
      const login = machine?.state === "needs_login" ? `hc machine login ${m}` : null;
      const folded = this.folded.has(m);
      const icon = svg(`mods/workspace-chrome/${m ? "server" : "monitor"}.svg`).size(13).flex_none();
      const badge = div().absolute().right(-3).bottom(-2).size(6).rounded(3).border_1().border_color(t.chrome).bg(connected ? t.ansi2 : t.dim);
      const head = h_flex().id(`machine-${m ?? "local"}`).h(26).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().text_size(11).text_color(t.dim)
        .when(collapsed, el => el.mt(4).w(RAIL_CELL).justify_center().rounded(6).tooltip(login ? `${m} needs a login: run ${login}. Click for Copy.` : m ? `${m} · ${connected ? "connected" : (machine?.state ?? "asleep").replace(/_/g, " ")}` : "This computer"))
        .cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_e, cx) => {
          if (collapsed && login) { run("app.settings", { section: "machines" }); return; }
          folded ? this.folded.delete(m) : this.folded.add(m);
          localStorage.setItem("machines.folded", JSON.stringify([...this.folded]));
          cx.notify();
        })
        .when(machine?.keeps_running_after_logout === false, el => el.child(div().id(`machine-logout-${m}`)
          .flex_none().text_color(t.blocked).tooltip("Agents stop when you disconnect. Click for the fix.")
          .on_click((_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "machine-add", kind: "dialog", width: 560 }); }).child("⚠")))
        .when(!collapsed, el => el.child(icon))
        .when(collapsed, el => el.child(div().relative().flex_none().child(icon).when(Boolean(m), el => el.child(badge))))
        .when(!collapsed, el => el.child(div().flex_1().truncate().child(m ?? "This computer"))
          .when(!connected && !rebuilt && !login, el => el.child(div().flex_none().child((machine?.state ?? "asleep").replace(/_/g, " "))))
          .when(rebuilt, el => el.child(h_flex().flex_none().gap(3).items_center()
            .child(div().max_w(140).truncate().child(repair?.error || "rebuilt ·"))
            .child(div().id(`machine-connect-${m}`).text_color(repair?.error ? t.blocked : t.muted)
              .hover(s => s.text_color(t.foreground))
              .tooltip(repair?.error || "This machine was rebuilt or replaced. Click to connect to the new one.")
              .on_click((_e, cx) => { cx.stop_propagation(); this.reconnect(machine, cx); })
              .child(repair?.busy ? "Connecting…" : "Connect"))))
          .when(connected, el => el.child(div().id(`machine-add-${m ?? "local"}`).flex_none().px(4).rounded(4).hover(s => s.bg(t.hover).text_color(t.foreground))
            .on_click((_e, cx) => { cx.stop_propagation(); run("space.new", { machine: m ?? "" }); }).child("+")))
          .child(div().size(6).rounded(3).flex_none().bg(connected ? t.ansi2 : t.dim))
          .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none()));
      const empty = h_flex().id(`machine-new-${m ?? "local"}`).h(28).flex_none().px(collapsed ? 0 : 8).gap(7).items_center().rounded(7)
        .text_size(12).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_click(() => run("space.new", { machine: m ?? "" }))
        .when(collapsed, el => el.w(RAIL_CELL).rounded(6).justify_center().tooltip(`New space on ${m ?? "this computer"}`)
          .child(h_flex().size(18).rounded(5).border_1().border_color(t.dim).items_center().justify_center()
            .child(svg("mods/workspace-chrome/plus.svg").size(10))))
        .when(!collapsed, el => el.child(svg("mods/workspace-chrome/plus.svg").size(12)).child("New space there"));
      if (!collapsed && rebuilt) { before += 1; return [head]; }
      const cell = collapsed ? railCell : (el) => el;
      const guidance = !collapsed && login ? [v_flex().px(8).pb(6).gap(3).flex_none()
        .child(div().text_size(11).text_color(t.blocked).child("needs a login: run"))
        .child(h_flex().gap(5).items_center()
          .child(div().flex_1().min_w(0).truncate().tooltip(login).text_size(11).text_color(t.muted).child(login))
          .child(div().id(`machine-login-copy-${m}`).flex_none().px(5).py(2).rounded(4)
            .text_size(11).text_color(t.foreground).bg(t.raised).cursor_pointer().hover(s => s.bg(t.hover))
            .on_click((_e, cx) => { cx.stop_propagation(); cx.write_to_clipboard(login); this.copiedLogin = login; cx.notify(); })
            .child(this.copiedLogin === login ? "Copied" : "Copy")))] : [];
      const items = [cell(head), ...guidance, ...(folded ? [] : mine.length ? mine.map(draw) : [loading(m) ? loadingRow(m) : cell(empty)])];
      const first = folded ? -1 : mine.findIndex(r => r.w.active);
      if (first >= 0) this.activeAt = before + 1 + guidance.length + first;
      before += items.length;
      return items;
    });
  }

  row({ w, i, g, tree }, t) {
    const on = w.active;
    // A quiet space (see spaceAgents) without a web server is its space row only. That row is then
    // the row on screen, with the selected background, and it shows the folder's links.
    const quiet = this.quiet?.get(w.id);
    const compact = Boolean(quiet) && !(this.ports?.get(quiet)?.length);
    const links = compact ? this.links?.get(quiet) ?? [] : [];
    const fromIndex = this.pressed === null ? -1 : spaces().findIndex(s => s.id === this.pressed);
    const colors = shared("space.colors") ?? {};
    const color = colors[w.id] ?? "ansi6";
    const fill = color.startsWith("#") ? color : (MARK[color] ?? t[color]);
    const head = v_flex()
      .id(`space-${w.id}`)
      .px(8)
      .h(rowHeight({ tree }))
      .flex_none()
      .justify_center()
      .rounded(8)
      // The selected background is on the row on screen (a tab or agent under it, or this row
      // when compact); the active space has only bright text, the others are muted.
      .when(compact && on, (el) => el.bg(t.selected))
      .when(!(compact && on), (el) => el.hover((s) => s.bg(t.hover)))
      .on_mouse_down("left", () => {
        this.pressed = w.id;
        this.over = w.id;
      })
      .on_mouse_down("right", () => this.menu(w))
      .child(
        h_flex()
          .gap(9)
          .items_center()
          .when(Boolean(tree), el => el.pl(22).child(svg("mods/workspace-chrome/branch.svg").size(13).flex_none().text_color(t.dim)))
          .when(!tree, el => el.child(h_flex().size(18).flex_none().rounded(5).bg(fill).items_center().justify_center().text_size(10.5).font_bold().text_color("#ffffff").child(spaceAvatar(w.name))))
          // Name only: no repo, branch or ahead/behind (tabs in a space use different branches).
          .child(div().flex_1().min_w(0).truncate().text_color(on ? t.foreground : t.muted).child(w.name))
          .children(appChips(t, `space-${w.id}`, links)),
      );
    // The space row and its agents move together: a drag starts on the space row,
    // and drops anywhere on a group (the line marks the whole group's edge).
    return v_flex()
      .relative()
      .id(`space-group-${w.id}`)
      .flex_none()
      .when(this.pressed === w.id && this.over !== w.id, (el) => el.opacity(0.5))
      .when(this.pressed !== null && this.over === w.id && this.pressed !== w.id, (el) => el.child(
        div().absolute().left(0).right(0).h(2).bg(t.accent)
          .when(fromIndex < i, line => line.bottom(0))
          .when(fromIndex > i, line => line.top(0)),
      ))
      .on_mouse_move((e, cx) => {
        // A dragged agent: this space is the target when it's another space on the same machine.
        // `at` tells render's window handler that a space took this move (else it clears the target).
        const d = this.drag;
        if (d?.moving) {
          d.target = d.space !== w.id && d.machine === (w.machine ?? null) ? w.id : null;
          d.at = e.position;
          return;
        }
        const source = spaces().find(s => s.id === this.pressed);
        const over = source && (source.machine ?? null) === (w.machine ?? null) ? w.id : null;
        if (this.pressed !== null && this.over !== over) {
          this.over = over;
          cx.notify();
        }
      })
      .on_mouse_up("left", (_e, cx) => {
        const from = this.pressed;
        const over = this.over;
        this.pressed = null;
        this.over = null;
        if (from !== null && over === w.id && from !== w.id) {
          const index = spaces().findIndex(s => s.id === w.id);
          if (index !== -1) run("space.move", { id: from, index: index + 1 });
        } else if (from === w.id) run("space.select", { id: w.id });
        cx.notify();
      })
      .child(head)
      .when(!compact, (el) => el.children(this.agentRows(w, tree, t)))
      // The drop target: an accent frame over the whole group.
      .when(this.drag?.moving === true && this.drag.target === w.id, (el) => el.child(
        div().absolute().inset_0().rounded(8).border(1.5).border_color(t.accent).bg(t.accent + "14")));
  }

  compact({ w, i }, t) {
    return railCell(h_flex()
      .id(`space-${w.id}`)
      .relative()
      .w(RAIL_CELL)
      .h(26)
      .rounded(6)
      .justify_center()
      .items_center()
      .when(w.active, (el) => el.bg(t.selected))
      .when(!w.active, (el) => el.hover((s) => s.bg(t.hover)))
      .on_click(() => run("space.select", { id: w.id }))
      .child(div().text_color(w.active ? t.foreground : t.muted).child(String(i + 1)))
      .child(div().absolute().right(5).text_color(tone(t, w.status)).child(glyph(w.status))));
  }

  // Every pointer move in the window: starts a pressed row's drag after 5 px, and moves its label.
  dragMove(e, cx) {
    const d = this.drag;
    if (!d) return;
    // Released outside the window: no release comes, so a move without the button ends the drag.
    if (e.pressed_button !== "left") {
      this.drag = null;
      if (d.moving) cx.notify();
      return;
    }
    if (!d.moving && Math.hypot(e.position.x - d.x0, e.position.y - d.y0) < 5) return;
    d.moving = true;
    // A space or the drop zone that took this move set `at` to it. None did: no target.
    if (d.at?.x !== e.position.x || d.at?.y !== e.position.y) d.target = null;
    const zoom = Number(settings().zoom) || 1;
    d.ghost = { x: e.local_position.x / zoom, y: e.local_position.y / zoom };
    cx.notify();
  }

  // A release anywhere in the window: a drag on a target moves the terminal; else nothing happens.
  dragEnd(cx) {
    const d = this.drag;
    this.drag = null;
    if (!d?.moving) return;
    if (d.target) this.moveTerminal(d, d.target === "new" ? null : d.target, cx);
    cx.notify();
  }

  render() {
    const t = theme();
    const collapsed = narrow();
    const palette = ["ansi6", "ansi3", "ansi4", "ansi5", "ansi2", "ansi1"];
    const sp = spaces();
    const ids = new Set(sp.map(p => p.id));
    const kept = Object.fromEntries(Object.entries(shared("space.colors") ?? {}).filter(([id]) => ids.has(id)));
    let changed = Object.keys(kept).length !== Object.keys(shared("space.colors") ?? {}).length;
    for (const p of sp) {
      if (kept[p.id] || p.name === "~") continue;
      const uses = c => Object.values(kept).filter(v => v === c).length;
      kept[p.id] = palette.reduce((best, c) => uses(c) < uses(best) ? c : best);
      changed = true;
    }
    if (changed) setShared("space.colors", kept);
    this.agentsBy = this.spaceAgents();
    const list = this.grouped(t, collapsed);
    // agent.next / agent.prev / agent.select follow the list: spaces top to bottom, each space's agents in turn.
    setAgentOrder((this.lastRows ?? []).flatMap((r) => (this.agentsBy.get(r.w.id) ?? [])
      .filter((x) => x.a)
      .flatMap((x) => [x.a.address, ...x.subs.map((s) => s.t.address).filter((k) => this.listed.has(k))])));
    // Bring the active space into view when it, or its place in the list, changes; a row already in view stays put.
    const active = sp.find(p => p.active)?.id;
    if (active !== this.revealed || this.activeAt !== this.revealedAt) {
      this.revealed = active;
      this.revealedAt = this.activeAt;
      if (this.activeAt >= 0) this.scroll.scroll_to_item(this.activeAt);
    }
    const d = this.drag?.moving ? this.drag : null;
    const toNew = d?.target === "new";
    return v_flex().id("spaces-root").relative().size_full().min_h(0).bg(t.chrome).text_size(13)
      .when(Boolean(d), el => el.cursor_grabbing())
      .on_window_mouse_move((e, cx) => this.dragMove(e, cx))
      .on_window_mouse_up("left", (_e, cx) => this.dragEnd(cx))
      .when(SHOW_HEADER, el => el.child(h_flex().h(31).pl(16).pr(10).items_center().justify_between().text_size(11.5).text_color(t.dim)
        .when(collapsed, el => el.pl(0).pr(0).justify_center())
        .when(!collapsed, el => el.child("Spaces"))
        .child(div().id("space-new").size(26).flex_none().flex().items_center().justify_center().rounded(6).hover(s => s.bg(t.hover).text_color(t.foreground))
          .on_click(() => run("space.new")).child(svg("mods/workspace-chrome/plus.svg").size(14)))))
      // Without the header, a little room between the window's top row and the first space.
      .when(!SHOW_HEADER, el => el.pt(6))
      .child(v_flex().flex_1().min_h(0).px(collapsed ? 0 : 8).pb(14).overflow_y_scrollbar().mode("always").track_scroll(this.scroll)
        // A block above (another mod's) growing, or the window resizing, shrinks this list and can push the active space out.
        .on_size_change((_size, cx) => { if (this.activeAt >= 0) { this.scroll.scroll_to_item(this.activeAt); cx.notify(); } })
        .on_mouse_up("left", (_e, cx) => { this.pressed = null; cx.notify(); })
        .children(list))
      // While an agent is dragged: the drop zone for a new space, under the list (always in view).
      .when(Boolean(d) && !collapsed, el => el.child(h_flex().id("drop-new-space").mx(8).mb(10).h(34).flex_none()
        .gap(7).items_center().justify_center().rounded(8).border(1.5).border_dashed()
        .border_color(toNew ? t.accent : t.input).when(toNew, el => el.bg(t.accent + "14"))
        .text_size(12).text_color(toNew ? t.foreground : t.muted)
        .on_mouse_move((e) => { const x = this.drag; if (x?.moving) { x.target = "new"; x.at = e.position; } })
        .child(svg("mods/workspace-chrome/plus.svg").size(12).flex_none())
        .child(d.machine ? `New space on ${d.machine}` : "New space")))
      // The dragged row's icon and name follow the pointer (inside the sidebar only).
      .when(Boolean(d?.ghost), el => el.child(h_flex().absolute().left(d.ghost.x + 14).top(d.ghost.y + 8).max_w(220).h(24)
        .px(8).gap(6).items_center().rounded(7).bg(t.popover).border_1().border_color(t.border).shadow_md()
        .text_size(12).text_color(t.foreground)
        .child(programIcon(d.program, 13, t.foreground))
        .child(div().min_w(0).truncate().child(d.name))))
      // On the rail (where macOS's window buttons hide the top row's toggle), » widens the sidebar again.
      .when(collapsed, el => el.child(h_flex().h(28).flex_none().items_center().justify_center()
        .child(div().id("expand").text_size(13).text_color(t.dim).hover(s => s.text_color(t.foreground)).on_click(toggleSidebar).child("»"))));
  }
}
