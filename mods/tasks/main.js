// Tasks from the `tasks` CLI (~/Projects/tasks): one list for the person and their agents.
// props.view:
// - "sidebar": a compact list under the spaces. The shown space's tasks first, then the others.
// - "panel": the right stack's Tasks panel: the list (a click on a label filters it), the selected task,
//   a "New task" field.
// - "menu": a task's right-click menu (a popup; props.id).
// Herdr only shows the list: every change runs the CLI, and a folder watch reloads it.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextareaState, Textarea, TextView, Scrollbar } from "gpui-base";
import { checking, closeOverlay, nextCommand, props, run, setShared, shared, spaces, theme } from "herdr";
import { TaskList, OPEN, tasks } from "./store.js";
import {
  agentIndex, agentMark, ago, allowPanel, goToAgent, groupHeader, groups, labelPill, narrow, openMenu, openStart,
  panelShown, programIcon, showPanel, SIDE_HEADER, sideFolded, sidePx, STATUS_LABEL, statusColor, taskRow, togglePanel, who,
} from "./ui.js";

const SIDE_OPEN = 300; // the unfolded height when none is remembered

const STATUSES = ["todo", "doing", "review", "done", "dropped"];
const here = () => spaces().find((s) => s.active)?.name ?? null;

export default class Tasks extends View {
  init(_props, cx) {
    this.view = props()?.view ?? "panel";
    this.handle = cx.focus_handle();
    if (this.view === "menu") return this.initMenu(cx);

    this.list = new TaskList();
    this.list.start(cx);
    if (!checking()) allowPanel();
    this.hovered = null;
    try { this.folded = new Set(JSON.parse(localStorage.getItem("folded") ?? '["closed"]')); } catch { this.folded = new Set(["closed"]); }
    this.mode = this.view === "sidebar" ? "all" : (localStorage.getItem("mode") ?? "here");

    // "New task": the sidebar's + shows it; the panel always has it.
    this.adding = false;
    this.typing = false;
    this.input = InputState.new({ placeholder: this.view === "sidebar" ? "New task, Enter to add" : "New task" });
    this.input.on("submit", (_e, cx) => this.add(cx));
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => {
      this.typing = false;
      if (this.view === "sidebar" && !this.input.value().trim()) this.adding = false;
      cx.notify();
    });

    if (this.view === "panel") {
      this.editing = null; // the task id being edited
      this.title = InputState.new({ placeholder: "Title" });
      this.body = TextareaState.new({ placeholder: "Description (Markdown)", rows: 8 });
      this.title.on("submit", (_e, cx) => this.save(cx));
      this.deleting = null;
      this.labelFilter = null; // the list shows only the tasks with this label
      this.editLabels = [];
      this.newLabel = InputState.new({ placeholder: "New label, Enter to add" });
      this.newLabel.on("submit", (_e, cx) => { this.takeNewLabels(); cx.notify(); });
    }

    // cmd-alt-t (keys.json "tasks.fold") folds or unfolds the sidebar section.
    // Keys reach a shown copy only: with the sidebar hidden, it does nothing.
    if (this.view === "sidebar" && !checking()) cx.spawn(async () => {
      for (;;) {
        const c = String(await nextCommand());
        if (c.endsWith("fold")) this.foldSide();
      }
    });
  }

  // Fold: remember the height, then shrink the block to the header. Unfold: give the height back.
  foldSide() {
    if (sideFolded()) {
      const px = Number(localStorage.getItem("openPx"));
      run("layout.resize", { id: "tasks-side", px: px > SIDE_HEADER + 40 ? px : SIDE_OPEN });
    } else {
      const px = sidePx();
      if (px > SIDE_HEADER + 40) localStorage.setItem("openPx", String(px));
      run("layout.resize", { id: "tasks-side", px: SIDE_HEADER });
    }
  }

  // ---- Actions ----

  add(cx) {
    const title = this.input.value().trim();
    if (!title) return;
    const space = here();
    this.input.set_value("");
    if (this.view === "sidebar") { this.adding = false; this.input.blur(); }
    this.list.act(["add", title, "--space", space ?? ""], cx, (task) => { if (task?.id) setShared("tasks.selected", task.id); });
  }

  toggle(task, cx) {
    this.list.act(OPEN.has(task.status) ? ["done", String(task.id)] : ["reopen", String(task.id)], cx);
  }

  setStatus(task, status, cx) {
    if (task.status !== status) this.list.act(["status", String(task.id), status], cx);
  }

  fold(key, cx) {
    if (this.folded.has(key)) this.folded.delete(key); else this.folded.add(key);
    localStorage.setItem("folded", JSON.stringify([...this.folded]));
    cx.notify();
  }

  rowOptions(agentOf, selected) {
    return {
      prefix: this.view,
      agentOf,
      selected,
      // In the sidebar, a click on the task the panel shows closes the panel again.
      onClick: (task, _e, cx) => {
        if (this.view === "sidebar" && selected && panelShown()) run("layout.hide", { id: "panel" });
        else {
          setShared("tasks.selected", task.id);
          if (this.view === "sidebar") showPanel(task.id);
        }
        cx.notify();
      },
      onHover: (task, hovered, cx) => {
        const next = hovered ? task.id : this.hovered === task.id ? null : this.hovered;
        if (next !== this.hovered) { this.hovered = next; cx.notify(); }
      },
      onToggle: (task, cx) => this.toggle(task, cx),
      onStart: (task) => openStart(task),
      onMenu: (task) => openMenu(task),
      // Labels show in the panel only: the sidebar is too narrow.
      labels: this.view === "panel",
      labelOn: this.labelFilter,
      onLabel: (label, cx) => this.filterLabel(label, cx),
    };
  }

  // A click on a label filters the panel's list. A click on the same label again ends the filter.
  filterLabel(label, cx) {
    this.labelFilter = this.labelFilter === label ? null : label;
    cx.notify();
  }

  // The groups as rows: headers, then tasks unless folded.
  listRows(t, agentOf) {
    const selected = shared("tasks.selected");
    const items = this.labelFilter ? this.list.items.filter((x) => (x.labels ?? []).includes(this.labelFilter)) : this.list.items;
    const gs = groups(items, here(), this.mode);
    const rows = [];
    for (const g of gs) {
      if (!g.tasks.length && !g.here) continue;
      const folded = this.folded.has(g.key);
      rows.push(groupHeader(t, g, folded, (key, cx) => this.fold(key, cx)));
      if (folded) continue;
      if (g.here && !g.tasks.length) rows.push(div().h(24).pl(26).flex().items_center().text_size(11.5).text_color(t.dim).child("No open tasks here"));
      for (const task of g.tasks) {
        const o = this.rowOptions(agentOf, task.id === selected);
        rows.push(taskRow(t, task, { ...o, hovered: this.hovered === task.id, indent: 8 }));
      }
    }
    return rows;
  }

  message(t) {
    if (this.list.error) return div().p(10).text_size(11.5).text_color(t.blocked).child(this.list.error);
    if (!this.list.loaded) return div().p(10).text_size(11.5).text_color(t.dim).child("Loading tasks…");
    return null;
  }

  // ---- Sidebar ----

  renderSidebar(t) {
    const agentOf = agentIndex();
    const open = this.list.items.filter((x) => OPEN.has(x.status));
    if (narrow()) {
      return v_flex().size_full().bg(t.chrome).items_center().pt(8)
        .child(div().id("tasks-rail").size(28).rounded(7).flex().items_center().justify_center().text_size(11).font_semibold()
          .text_color(t.muted).hover((s) => s.bg(t.hover)).cursor_pointer().tooltip(`${open.length} open tasks`)
          .on_click(() => togglePanel()).child(String(open.length)));
    }
    const msg = this.message(t), shown = panelShown(), folded = sideFolded();
    return v_flex().id("tasks-sidebar").size_full().min_h(0).bg(t.chrome).text_size(13).track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape" && this.adding) { this.adding = false; this.input.set_value(""); this.input.blur(); cx.stop_propagation(); cx.notify(); }
      })
      .child(h_flex().h(SIDE_HEADER).flex_none().pl(10).pr(10).gap(6).items_center().justify_between().text_size(11.5).text_color(t.dim)
        // The header's left part folds or unfolds the section (also cmd-alt-t).
        .child(h_flex().id("tasks-fold").flex_1().h_full().gap(6).items_center().cursor_pointer()
          .hover((s) => s.text_color(t.foreground)).tooltip(folded ? "Show the tasks (⌘⌥T)" : "Fold the tasks (⌘⌥T)")
          .on_click(() => this.foldSide())
          .child(svg(`mods/workspace-chrome/chevron-${folded ? "right" : "down"}.svg`).size(11).flex_none())
          .child("Tasks"))
        .child(h_flex().gap(2)
          .child(div().id("tasks-open-panel").size(26).flex_none().flex().items_center().justify_center().rounded(6)
            .when(shown, (el) => el.text_color(t.accent))
            .hover((s) => s.bg(t.hover).text_color(shown ? t.accent : t.foreground))
            .tooltip(shown ? "Hide the Tasks panel" : "Show the Tasks panel")
            .on_click(() => togglePanel()).child(svg("mods/workspace-chrome/panel-right.svg").size(14)))
          .child(div().id("tasks-new").size(26).flex_none().flex().items_center().justify_center().rounded(6)
            .hover((s) => s.bg(t.hover).text_color(t.foreground)).tooltip(`New task in ${here() ?? "no space"}`)
            .on_click((_e, cx) => { if (folded) this.foldSide(); this.adding = true; this.input.focus(); cx.notify(); })
            .child(svg("mods/workspace-chrome/plus.svg").size(14)))))
      // Folded: the header only.
      .when(!folded && this.adding, (el) => el.child(div().flex_none().px(10).pb(6)
        .child(div().id("tasks-new-field").h(30).px(8).flex().items_center().rounded(7).bg(t.background).border_1()
          .border_color(this.typing ? t.accent : t.border).cursor_text().on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .child(Input.new(this.input).w_full().h_full().text_size(12).text_color(t.foreground)))))
      .when(!folded, (el) => el.child(v_flex().id("tasks-sidebar-list").flex_1().min_h(0).px(8).pb(10).overflow_y_scrollbar()
        .when(Boolean(msg), (el) => el.child(msg))
        .when(!msg, (el) => el.children(this.listRows(t, agentOf)))));
  }

  // ---- Panel ----

  edit(task, cx) {
    this.editing = task.id;
    this.editSpace = task.space ?? null;
    this.editLabels = [...(task.labels ?? [])];
    this.title.set_value(task.title);
    this.body.set_value(task.body ?? "");
    this.newLabel.set_value("");
    this.title.focus();
    cx.notify();
  }

  // The text of the "New label" field goes into the edited labels. A comma separates labels, as in the CLI.
  takeNewLabels() {
    for (const l of this.newLabel.value().split(",").map((s) => s.trim()).filter(Boolean)) {
      if (!this.editLabels.includes(l)) this.editLabels.push(l);
    }
    this.newLabel.set_value("");
  }

  toggleEditLabel(label, cx) {
    this.editLabels = this.editLabels.includes(label) ? this.editLabels.filter((l) => l !== label) : [...this.editLabels, label];
    cx.notify();
  }

  save(cx) {
    const task = this.list.get(this.editing);
    const title = this.title.value().trim();
    if (!task || !title) return;
    this.takeNewLabels(); // a label typed without Enter counts too
    const args = ["edit", String(task.id), "--title", title, "--body", this.body.value(), "--space", this.editSpace ?? ""];
    const old = task.labels ?? [];
    const added = this.editLabels.filter((l) => !old.includes(l));
    const removed = old.filter((l) => !this.editLabels.includes(l));
    if (added.length) args.push("--label", added.join(","));
    if (removed.length) args.push("--unlabel", removed.join(","));
    this.editing = null;
    this.list.act(args, cx);
  }

  remove(task, cx) {
    if (this.deleting !== task.id) { this.deleting = task.id; cx.notify(); return; }
    this.deleting = null;
    this.list.act(["rm", String(task.id)], cx, () => { if (shared("tasks.selected") === task.id) setShared("tasks.selected", null); });
  }

  chip(t, id, label, on, onClick, color) {
    return div().id(id).h(22).px(8).flex().items_center().rounded(6).flex_none().text_size(11).cursor_pointer()
      .border_1().border_color(on ? (color ?? t.accent) : t.border)
      .bg(on ? (color ?? t.accent) + "22" : t.background)
      .text_color(on ? t.foreground : t.muted)
      .hover((s) => s.text_color(t.foreground)).on_click(onClick).child(label);
  }

  button(t, id, label, onClick, primary = false) {
    return div().id(id).h(28).px(12).flex().items_center().rounded(7).flex_none().text_size(12).cursor_pointer()
      .bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
      .hover((s) => s.opacity(0.88)).on_click(onClick).child(label);
  }

  history(t, task, agentOf) {
    const line = (e) => {
      switch (e.kind) {
        case "created": return "created the task";
        case "assigned": return e.text ? `assigned ${who(e.text, agentOf)}` : "removed the agent";
        case "status": return `set ${STATUS_LABEL[e.text] ?? e.text}`;
        case "edit": return `changed ${e.text.split(":")[0]}`;
        default: return e.kind;
      }
    };
    return v_flex().gap(6).children((task.events ?? []).slice().reverse().map((e, i) =>
      v_flex().id(`event-${i}`).gap(3)
        .child(h_flex().gap(6).text_size(11).text_color(t.dim)
          .child(div().text_color(t.muted).child(who(e.by, agentOf)))
          .child(div().child(e.kind === "note" ? "noted" : line(e)))
          .child(div().flex_1())
          .child(div().tooltip(new Date(e.at).toLocaleString()).child(ago(e.at))))
        .when(e.kind === "note", (el) => el.child(div().ml(2).pl(8).border_l(2).border_color(t.border).text_size(12).text_color(t.foreground)
          .whitespace_normal().child(e.text)))));
  }

  detail(t, task, agentOf) {
    if (!task) return div().p(14).text_size(12).text_color(t.dim).child(this.list.items.length ? "Select a task to see it here." : "No tasks yet. Add one below, or ask an agent: it uses the tasks CLI.");
    const agent = agentOf(task), open = OPEN.has(task.status);
    if (this.editing === task.id) {
      const names = [...new Set(spaces().filter((s) => !s.machine).map((s) => s.name))];
      if (this.editSpace && !names.includes(this.editSpace)) names.push(this.editSpace);
      // The labels in use (the loaded tasks), and the ones this edit added.
      const known = [...new Set([...this.list.items.flatMap((x) => x.labels ?? []), ...this.editLabels])].sort();
      return v_flex().p(14).gap(10)
        .child(div().text_size(11).text_color(t.dim).child(`Edit #${task.id}`))
        .child(div().id("edit-title").h(32).px(10).flex().items_center().rounded(8).border_1().border_color(t.input).bg(t.background)
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .child(Input.new(this.title).w_full().h_full().text_size(13).text_color(t.foreground)))
        .child(div().id("edit-body").p(8).rounded(8).border_1().border_color(t.input).bg(t.background)
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .child(Textarea.new(this.body).w_full().h(170).text_size(12).text_color(t.foreground)))
        .child(div().text_size(11).text_color(t.dim).child("Space"))
        .child(h_flex().flex_wrap().gap(6)
          .children(names.map((n, i) => this.chip(t, `edit-space-${i}`, n, this.editSpace === n, (_e, cx) => { this.editSpace = n; cx.notify(); })))
          .child(this.chip(t, "edit-space-none", "None", this.editSpace === null, (_e, cx) => { this.editSpace = null; cx.notify(); })))
        .child(div().text_size(11).text_color(t.dim).child("Labels"))
        .when(known.length > 0, (el) => el.child(h_flex().flex_wrap().gap(6)
          .children(known.map((l, i) => this.chip(t, `edit-label-${i}`, l, this.editLabels.includes(l), (_e, cx) => this.toggleEditLabel(l, cx))))))
        .child(div().id("edit-new-label").h(28).px(10).flex().items_center().rounded(7).border_1().border_color(t.input).bg(t.background)
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .child(Input.new(this.newLabel).w_full().h_full().text_size(12).text_color(t.foreground)))
        .child(h_flex().pt(4).gap(8).justify_end()
          .child(this.button(t, "edit-cancel", "Cancel", (_e, cx) => { this.editing = null; cx.notify(); }))
          .child(this.button(t, "edit-save", "Save", (_e, cx) => this.save(cx), true)));
    }
    return v_flex().p(14).gap(12)
      .child(v_flex().gap(4)
        .child(h_flex().gap(6).text_size(11).text_color(t.dim)
          .child(div().child(`#${task.id}`))
          .child(div().child("·")).child(div().text_color(t.muted).child(task.space ?? "no space"))
          .child(div().child("·")).child(div().child(`${ago(task.created_at)} by ${who(task.created_by, agentOf)}`)))
        .child(div().text_size(15).font_semibold().whitespace_normal().text_color(t.foreground).child(task.title))
        .when((task.labels ?? []).length > 0, (el) => el.child(h_flex().pt(2).flex_wrap().gap(4)
          .children(task.labels.map((l, i) =>
            labelPill(t, `detail-label-${i}`, l, (label, cx) => this.filterLabel(label, cx), this.labelFilter === l))))))
      .child(h_flex().flex_wrap().gap(6).children(STATUSES.map((s) =>
        this.chip(t, `status-${s}`, STATUS_LABEL[s], task.status === s, (_e, cx) => this.setStatus(task, s, cx), statusColor(t, s)))))
      .child(h_flex().h(34).px(10).gap(8).items_center().rounded(8).bg(t.raised).text_size(12)
        .when(Boolean(agent), (el) => el
          .child(programIcon(agent.program, 14, t.foreground))
          .child(div().flex_1().min_w(0).truncate().child(`${agent.name} · ${agent.address}`))
          .when(Boolean(agentMark(t, agent.status)), (el) => el.child(agentMark(t, agent.status)))
          .child(div().id("go-agent").px(8).h(22).flex().items_center().rounded(6).text_color(t.accent).cursor_pointer()
            .hover((s) => s.bg(t.hover)).on_click(() => goToAgent(agent)).child("Go to agent")))
        .when(!agent, (el) => el
          .child(div().flex_1().text_color(t.dim).child(task.assignee ? `Agent ${task.assignee} has ended` : "No agent"))
          .when(open, (el) => el.child(div().id("start-agent").px(8).h(22).flex().items_center().rounded(6).text_color(t.accent).cursor_pointer()
            .hover((s) => s.bg(t.hover)).on_click(() => openStart(task)).child("Start agent…")))))
      .child(task.body
        ? TextView.markdown(`task-body-${task.id}`, task.body).selectable(true).text_size(12.5).text_color(t.foreground)
        : div().text_size(12).text_color(t.dim).child("No description."))
      .child(div().h(1).bg(t.border))
      .child(div().text_size(11).text_color(t.dim).child("History"))
      .child(this.history(t, task, agentOf))
      .child(h_flex().pt(6).gap(8)
        .child(this.button(t, "task-edit", "Edit", (_e, cx) => this.edit(task, cx)))
        .child(div().flex_1())
        .child(this.button(t, "task-delete", this.deleting === task.id ? "Click again to delete" : "Delete", (_e, cx) => this.remove(task, cx))));
  }

  renderPanel(t) {
    const agentOf = agentIndex();
    const selected = this.list.get(shared("tasks.selected"));
    const rows = this.message(t) ? [this.message(t)] : this.listRows(t, agentOf);
    const open = this.list.items.filter((x) => OPEN.has(x.status)).length;
    const setMode = (m) => (_e, cx) => { this.mode = m; localStorage.setItem("mode", m); cx.notify(); };
    return v_flex().id("tasks-panel").size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border)
      .text_color(t.foreground).text_size(13).track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape" && (this.typing || this.editing)) { this.editing = null; this.handle.focus(); cx.stop_propagation(); cx.notify(); }
      })
      .child(h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().font_semibold().child("Tasks"))
        .child(div().px(5).py(1).rounded(4).border_1().border_color(t.border).text_size(10).text_color(t.muted).child(`${open} open`))
        .when(Boolean(this.labelFilter), (el) => el.child(div().id("label-filter").h(20).px(7).flex().items_center().flex_none()
          .rounded(5).bg(t.accent + "22").text_size(10.5).text_color(t.foreground).cursor_pointer().hover((s) => s.opacity(0.85))
          .tooltip("Show all the tasks").on_click((_e, cx) => this.filterLabel(this.labelFilter, cx))
          .child(`${this.labelFilter}  ×`)))
        .child(div().flex_1())
        .child(h_flex().gap(4)
          .child(this.chip(t, "mode-here", "This space", this.mode === "here", setMode("here")))
          .child(this.chip(t, "mode-all", "All", this.mode === "all", setMode("all")))))
      .child(div().flex_1().min_h(60).max_h(rows.length * 26 + 16).relative().border_b(1).border_color(t.border)
        .child(v_flex().id("tasks-list").absolute().inset_0().overflow_y_scroll().p(6).children(rows))
        .child(Scrollbar.vertical("tasks-list").absolute().inset_0()))
      .child(div().flex_1().min_h(0).relative()
        .child(v_flex().id("task-detail").absolute().inset_0().overflow_y_scroll().child(this.detail(t, selected, agentOf)))
        .child(Scrollbar.vertical("task-detail").absolute().inset_0()))
      .child(h_flex().flex_none().p(10).gap(8).border_t(1).border_color(t.border)
        .child(div().id("task-new").flex_1().min_w(0).h(32).px(10).flex().items_center().rounded(8).border_1()
          .border_color(this.typing ? t.accent : t.border).cursor_text().on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .child(Input.new(this.input).h_full().w_full().text_size(12).text_color(t.foreground)))
        .child(this.button(t, "task-add", "Add", (_e, cx) => this.add(cx), Boolean(this.input.value().trim()))));
  }

  // ---- Menu (popup) ----

  initMenu(cx) {
    this.at = 0;
    this.task = null;
    this.handle.focus();
    if (checking()) return;
    cx.spawn(async (cx) => {
      try { this.task = await tasks(["show", String(props().id)]); } catch { closeOverlay(props().overlay); }
      cx.notify();
    });
  }

  menuItems(task) {
    if (!task) return [];
    const agent = agentIndex()(task), open = OPEN.has(task.status), id = String(task.id);
    // [label, action, runs the CLI]. A CLI action runs before the popup closes (closing cancels this copy's calls).
    const set = (args) => [async () => { await tasks(args).catch(() => {}); }, true];
    return [
      ...(open && !agent ? [["Start agent…", () => openStart(task)]] : []),
      ...(agent ? [["Go to agent", () => goToAgent(agent)]] : []),
      ["Open in panel", () => showPanel(task.id)],
      null,
      ...(open
        ? [
            ...(task.status !== "todo" ? [["Back to To do", ...set(["status", id, "todo"])]] : []),
            ...(task.status !== "review" ? [["Ready for review", ...set(["review", id])]] : []),
            ["Done", ...set(["done", id])],
            ["Drop", ...set(["drop", id])],
          ]
        : [["Reopen", ...set(["reopen", id])]]),
    ];
  }

  choose(item, cx) {
    if (!item) return;
    const [, action, cli] = item;
    if (!cli) {
      // Close first: closing a popup gives the keyboard back to the pane under it,
      // so a dialog opened before that would lose it.
      closeOverlay(props().overlay);
      action();
      return;
    }
    cx.spawn(async () => {
      try { await action(); } finally { closeOverlay(props().overlay); }
    });
  }

  renderMenu(t) {
    const items = this.menuItems(this.task);
    const real = items.filter(Boolean);
    return v_flex().id("tasks-menu").track_focus(this.handle).w_full().min_h(0).p(5).bg(t.popover).text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = (this.at + 1) % Math.max(1, real.length);
        else if (e.key === "up") this.at = (this.at + real.length - 1) % Math.max(1, real.length);
        else if (e.key === "enter") this.choose(real[this.at], cx);
        else if (e.key === "escape") closeOverlay(props().overlay);
        else return;
        cx.notify();
      })
      .when(!this.task, (el) => el.child(div().h(31).px(8).flex().items_center().text_color(t.dim).child("Loading…")))
      .when(Boolean(this.task), (el) => el.child(div().px(8).pt(4).pb(6).text_size(11).text_color(t.dim).truncate().child(`#${this.task.id} ${this.task.title}`)))
      .children(items.map((item, i) => {
        if (!item) return div().mx(7).my(4).h(1).bg(t.border);
        const n = real.indexOf(item);
        return h_flex().id(`tm-${i}`).h(31).px(8).rounded(7).items_center().text_color(t.foreground)
          .when(n === this.at, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => this.choose(item, cx)).child(item[0]);
      }));
  }

  render() {
    const t = theme();
    if (this.view === "menu") return this.renderMenu(t);
    if (this.view === "sidebar") return this.renderSidebar(t);
    return this.renderPanel(t);
  }
}
