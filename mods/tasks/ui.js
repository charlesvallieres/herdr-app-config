// Pieces both views draw: the status box, the agent mark, a task row, the groups.

import { div, image, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, layout, openOverlay, panes, run, setShared, shared, spaces, terminals } from "herdr";
import { OPEN } from "./store.js";

export function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// The sidebar's rail goes by its width (as in my-spaces).
export const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

// The sidebar's Tasks section folds to its header line: its block `tasks-side` gets SIDE_HEADER px
// (the layout's `min` for it is the same). Folded = the block is that small, also after a drag.
export const SIDE_HEADER = 31;
export const sidePx = () => find(layout(), "tasks-side")?.size?.px ?? null;
export const sideFolded = () => (sidePx() ?? Infinity) <= SIDE_HEADER + 1;

// The shipped tabs mod remembers the right panel per space, but only for names in this list.
// Without "tasks" in it, a space switch would close the Tasks panel. With it but no Tasks block
// in the layout (the panel turned off), a space switch would open an empty panel: so the list
// follows the layout.
export function allowPanel() {
  const cur = shared("workspace.panels");
  const list = Array.isArray(cur) ? cur : ["files", "changes"];
  const inLayout = Boolean(find(find(layout(), "panel-body"), "tasks"));
  if (inLayout && !list.includes("tasks")) setShared("workspace.panels", [...list, "tasks"]);
  if (!inLayout && list.includes("tasks")) setShared("workspace.panels", list.filter((x) => x !== "tasks"));
}

export function showPanel(id) {
  if (id !== undefined) setShared("tasks.selected", id);
  run("layout.select", { stack: "panel-body", child: "tasks" });
  run("layout.show", { id: "panel" });
}

// True when the right panel is open on Tasks (not on Changes or Files).
export function panelShown() {
  const root = layout(), panel = find(root, "panel"), body = find(root, "panel-body");
  return Boolean(panel && body && !panel.hidden && body.active === "tasks");
}

// As cmd-shift-t: Tasks shown, hide the panel; else show the panel on Tasks.
export function togglePanel() {
  if (panelShown()) run("layout.hide", { id: "panel" });
  else showPanel();
}

export function openStart(task) {
  openOverlay({ mod: "task-start", kind: "dialog", width: 640, height: 560, props: { id: task.id } });
}

export function openMenu(task) {
  openOverlay({ mod: "tasks", kind: "popup", width: 210, height: 240, props: { view: "menu", id: task.id } });
}

export function goToAgent(agent) {
  if (panes().some((p) => p.terminal === agent.address)) run("pane.focus", { terminal: agent.address });
  else run("terminal.peek", { terminal: agent.address });
}

// Live facts about assignees, read once per render: task -> { address, status, program, name } or null.
export function agentIndex() {
  const as = new Map(agents().map((a) => [a.address, a]));
  let ts = null; // terminals() copies every core terminal: only when an assignee isn't an agent.
  return (task) => {
    if (!task?.assignee) return null;
    const a = as.get(task.assignee);
    if (a) return { address: a.address, status: a.status, program: a.program, name: a.pane_name || a.program?.name || a.address };
    ts ??= new Map(terminals().map((x) => [x.address, x]));
    const term = ts.get(task.assignee);
    return term ? { address: term.address, status: null, program: term.program, name: term.name || term.program?.name || term.address } : null;
  };
}

export function programIcon(p, size, color) {
  if (!p?.icon) return svg("mods/workspace-chrome/terminal.svg").size(size).flex_none().text_color(color);
  return p.tint ? svg(p.icon).size(size).flex_none().text_color(color) : image(p.icon).w(size).h(size).flex_none();
}

// The agent's live status, as my-spaces draws it. Idle shows nothing.
export function agentMark(t, status) {
  if (status === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).ml(4).mr(1).flex_none().text_color(t.working).spin(900);
  if (status === "blocked") return div().ml(4).flex_none().px(6).h(18).rounded(5).bg(t.blocked + "26").text_size(10.5).font_semibold().text_color(t.blocked).flex().items_center().child("Needs you");
  if (status === "done") return div().ml(6).mr(3).size(7).flex_none().rounded(4).bg(t.done);
  return null;
}

export const STATUS_LABEL = { todo: "To do", doing: "Doing", review: "Review", done: "Done", dropped: "Dropped" };
export const statusColor = (t, s) => ({ todo: t.muted, doing: t.working, review: t.accent, done: t.done, dropped: t.dim })[s] ?? t.muted;

// The box at the start of a row: a click marks the task done, or reopens it.
export function statusBox(t, status) {
  const box = div().size(13).flex_none().rounded(4).flex().items_center().justify_center().text_size(9).font_semibold();
  switch (status) {
    case "doing": return box.border(1.5).border_color(t.working).child(div().size(5).rounded(1).bg(t.working));
    case "review": return box.border(1.5).border_color(t.accent).child(div().size(5).rounded_full().bg(t.accent));
    case "done": return box.bg(t.done).text_color(t.background).child("✓");
    case "dropped": return box.border(1.5).border_color(t.dim).text_color(t.dim).child("–");
    default: return box.border(1.5).border_color(t.input);
  }
}

// A label as a small pill. With `onClick`, a click shows the tasks that have this label.
export function labelPill(t, id, label, onClick, on = false) {
  return div().id(id).h(18).px(6).flex().items_center().flex_none().rounded(5).text_size(10.5)
    .bg(on ? t.accent + "22" : t.raised).text_color(on ? t.foreground : t.muted)
    .when(Boolean(onClick), (el) => el.cursor_pointer().hover((s) => s.text_color(t.foreground))
      .tooltip(`Show the tasks labeled ${label}`)
      .on_click((_e, cx) => { cx.stop_propagation(); onClick(label, cx); }))
    .child(label);
}

const ROW_LABELS = 2; // a row shows this many labels, then "+N"

// One task. `o`: { prefix, selected, hovered, indent, agentOf, onClick, onHover, onToggle, onStart, onMenu,
// labels (show them), labelOn (the filtered label), onLabel }.
export function taskRow(t, task, o) {
  const agent = o.agentOf(task);
  const open = OPEN.has(task.status);
  const color = o.selected ? t.foreground : task.status === "todo" ? t.muted : open ? t.foreground : t.dim;
  const mark = agent && open ? agentMark(t, agent.status) : null;
  const labels = o.labels ? task.labels ?? [] : [];
  return h_flex().id(`${o.prefix}-${task.id}`).h(26).flex_none().pl(o.indent ?? 8).pr(6).gap(8).rounded(7).items_center()
    .text_size(12.5).cursor_pointer()
    .when(o.selected, (el) => el.bg(t.selected))
    .when(!o.selected, (el) => el.hover((s) => s.bg(t.hover)))
    .on_hover((hovered, cx) => o.onHover(task, hovered, cx))
    .on_click((e, cx) => o.onClick(task, e, cx))
    .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); o.onMenu(task, cx); })
    .child(div().id(`${o.prefix}-box-${task.id}`).flex_none().p(2).rounded(4).hover((s) => s.bg(t.raised))
      .tooltip(open ? "Mark done" : "Reopen")
      .on_click((_e, cx) => { cx.stop_propagation(); o.onToggle(task, cx); })
      .child(statusBox(t, task.status)))
    .child(div().flex_1().min_w(0).truncate().text_color(color).when(!open, (el) => el.line_through()).child(task.title))
    .children(labels.slice(0, ROW_LABELS).map((l, i) =>
      labelPill(t, `${o.prefix}-label-${task.id}-${i}`, l, o.onLabel, l === o.labelOn)))
    .when(labels.length > ROW_LABELS, (el) => el.child(div().id(`${o.prefix}-labels-more-${task.id}`).flex_none()
      .text_size(10.5).text_color(t.dim).tooltip(labels.slice(ROW_LABELS).join(", ")).child(`+${labels.length - ROW_LABELS}`)))
    // ▶ starts an agent: on hover, for an open task without a live agent.
    .when(o.hovered && open && !agent, (el) => el.child(div().id(`${o.prefix}-start-${task.id}`).flex_none().px(5).h(18).rounded(5)
      .flex().items_center().text_size(10).text_color(t.accent).hover((s) => s.bg(t.raised)).tooltip("Start an agent…")
      .on_click((_e, cx) => { cx.stop_propagation(); o.onStart(task, cx); })
      .child("▶")))
    .when(Boolean(mark), (el) => el.child(mark))
    .when(!mark && task.status === "review", (el) => el.child(div().ml(6).mr(3).size(7).flex_none().rounded(4).bg(t.accent)));
}

// Groups for a list: the shown space's open tasks first, then each other space's
// (mode "all"), then the closed ones (done and dropped, last 7 days).
export function groups(items, here, mode) {
  const out = [];
  const open = items.filter((x) => OPEN.has(x.status));
  const closed = items.filter((x) => !OPEN.has(x.status) && (mode === "all" || x.space === here));
  out.push({ key: "here", label: here ?? "No space", here: true, tasks: open.filter((x) => (x.space ?? null) === (here ?? null)) });
  if (mode === "all") {
    const order = spaces().map((s) => s.name);
    const names = [...new Set(open.map((x) => x.space ?? null))].filter((n) => n !== (here ?? null));
    names.sort((a, b) => {
      const ia = a === null ? Infinity : order.indexOf(a), ib = b === null ? Infinity : order.indexOf(b);
      return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib) || String(a).localeCompare(String(b));
    });
    for (const n of names) out.push({ key: `space:${n ?? ""}`, label: n ?? "No space", tasks: open.filter((x) => (x.space ?? null) === n) });
  }
  if (closed.length) out.push({ key: "closed", label: `${closed.length} done`, closed: true, tasks: closed });
  return out;
}

// A group's header: a chevron, the label and the count. Click folds it.
export function groupHeader(t, g, folded, onToggle) {
  return h_flex().id(`group-${g.key}`).h(24).flex_none().pl(6).pr(8).gap(6).items_center().rounded(6).cursor_pointer()
    .text_size(11).text_color(g.here ? t.muted : t.dim).hover((s) => s.text_color(t.foreground))
    .on_click((_e, cx) => onToggle(g.key, cx))
    .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none())
    .child(div().flex_1().min_w(0).truncate().child(g.label))
    .when(!g.closed, (el) => el.child(div().flex_none().child(String(g.tasks.length))));
}

// "2 h ago", "yesterday", "Nov 28".
export function ago(iso) {
  if (!iso) return "";
  const d = new Date(iso), s = (Date.now() - d.getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 172800) return "yesterday";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

// Who did it, for people: "you", an agent's name, or its address.
export function who(by, agentOf) {
  if (by === "person") return "you";
  return agentOf({ assignee: by })?.name ?? by;
}
