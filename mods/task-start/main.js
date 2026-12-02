// Starts an agent for a task (props.id), from the `tasks` mod's ▶ and menus.
// The person picks the space and the agent and edits the first message before it starts.
// The agent starts in a new tab of that space, then `tasks start` assigns the task to it.
// Spaces on other machines are left out: an agent there can't reach this computer's tasks CLI.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, TextareaState, Textarea } from "gpui-base";
import { checking, closeOverlay, exec, knownAgents, notify, props, spaces, theme } from "herdr";

const CLAUDE = { key: "claude", name: "Claude Code", run: ["claude"], icon: "icons/claude.svg", tint: false };

async function tasks(args) {
  const r = await exec("tasks", ["--json", "--by", "person", ...args], { timeout: 15000 });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().replace(/^tasks: /, ""));
  return JSON.parse(r.stdout);
}

function prompt(task) {
  return [
    `Task #${task.id}: ${task.title}`,
    ...(task.body?.trim() ? ["", task.body.trim()] : []),
    "",
    "This task is tracked with the `tasks` CLI (run `tasks --skill` once).",
    `- Post progress with \`tasks note ${task.id} "..."\`.`,
    `- When you finish, run \`tasks review ${task.id} --note "<summary>"\`, then stop.`,
  ].join("\n");
}

export default class TaskStart extends View {
  init(_props, cx) {
    this.handle = cx.focus_handle();
    this.task = null;
    this.agents = [CLAUDE];
    this.agent = CLAUDE.key;
    this.space = null; // a space id, or "new" (make the task's space again)
    this.busy = false;
    this.error = null;
    this.text = TextareaState.new({ placeholder: "First message", rows: 12 });
    this.typing = false;
    this.text.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.text.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    if (checking()) return;
    cx.spawn(async (cx) => {
      try {
        this.task = await tasks(["show", String(props().id)]);
        const local = spaces().filter((s) => !s.machine);
        const match = this.task.space && local.find((s) => s.name === this.task.space);
        this.space = match ? match.id : this.task.space ? "new" : (local.find((s) => s.active) ?? local[0])?.id ?? "new";
        this.text.set_value(prompt(this.task));
        this.text.focus();
      } catch (e) {
        this.error = String(e?.message ?? e);
      }
      cx.notify();
    });
    cx.spawn(async (cx) => {
      try {
        const found = (await knownAgents()).filter((a) => a.installed && a.run?.length);
        if (found.length) {
          this.agents = found;
          if (!found.some((a) => a.key === this.agent)) this.agent = found[0].key;
        }
      } catch {}
      cx.notify();
    });
  }

  start(cx) {
    const task = this.task, agent = this.agents.find((a) => a.key === this.agent) ?? CLAUDE;
    const message = this.text.value().trim();
    if (!task || this.busy || !message) return;
    this.busy = true;
    this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        // `herdr-app do` prints what it made ({space, tab, terminal}); run() returns nothing.
        const name = `#${task.id} ${task.title}`.slice(0, 48);
        const [command, args] = this.space === "new"
          ? ["space.new", { name: task.space, argv: agent.run, task: message, ...(task.folder ? { folder: task.folder } : {}) }]
          : ["tab.new", { space: this.space, name, argv: agent.run, task: message, ...(task.folder ? { folder: task.folder } : {}) }];
        const r = await exec("herdr-app", ["do", command, JSON.stringify(args)], { timeout: 30000 });
        const made = JSON.parse(r.stdout || "{}");
        if (r.code !== 0 || !made.terminal) throw new Error(made.error || r.stderr.trim() || `${command} failed`);
        await tasks(["start", String(task.id), "--terminal", made.terminal]);
        closeOverlay(props().overlay);
      } catch (e) {
        this.busy = false;
        this.error = String(e?.message ?? e);
        notify({ title: "Agent not started", body: this.error, level: "error" });
        cx.notify();
      }
    });
  }

  chip(t, id, label, on, onClick, icon) {
    return h_flex().id(id).h(26).px(9).gap(6).items_center().rounded(7).flex_none().text_size(12).cursor_pointer()
      .border_1().border_color(on ? t.accent : t.input).bg(on ? t.accent + "22" : t.background)
      .text_color(on ? t.foreground : t.muted).hover((s) => s.text_color(t.foreground))
      .on_click(onClick).when(Boolean(icon), (el) => el.child(icon)).child(label);
  }

  render() {
    const t = theme();
    const label = (text) => div().pt(14).pb(6).text_size(11.5).text_color(t.dim).child(text);
    const button = (id, text, primary, action, enabled = true) => h_flex().id(id).h(32).px(14).items_center().rounded(8)
      .border_1().border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium()
      .when(enabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88))).when(!enabled, (el) => el.opacity(0.5))
      .on_click(action).child(text);
    const local = spaces().filter((s) => !s.machine);
    const task = this.task;
    const icon = (a) => !a.icon ? null : a.tint ? svg(a.icon).size(14).text_color(t.foreground) : image(a.icon).size(14);
    return v_flex().id("task-start").track_focus(this.handle).size_full().min_h(0).p(18).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.keystroke === "cmd-enter") { this.start(cx); cx.stop_propagation(); }
        else if (e.key === "escape") { closeOverlay(props().overlay); cx.stop_propagation(); }
      })
      .child(h_flex().items_center()
        .child(div().flex_1().text_size(15).font_semibold().child("Start an agent"))
        .child(div().text_size(11).text_color(t.dim).child("Esc")))
      .child(div().pt(4).text_size(12.5).text_color(t.muted).truncate().child(task ? `#${task.id} ${task.title}` : this.error ? "" : "Loading the task…"))
      .child(label("Space"))
      .child(h_flex().flex_wrap().gap(6)
        .children(local.map((s) => this.chip(t, `sp-${s.id}`, s.name, this.space === s.id, (_e, cx) => { this.space = s.id; cx.notify(); })))
        .when(Boolean(task?.space) && !local.some((s) => s.name === task.space), (el) =>
          el.child(this.chip(t, "sp-new", `New space “${task.space}”`, this.space === "new", (_e, cx) => { this.space = "new"; cx.notify(); }))))
      .child(label("Agent"))
      .child(h_flex().flex_wrap().gap(6).children(this.agents.map((a) =>
        this.chip(t, `ag-${a.key}`, a.name, this.agent === a.key, (_e, cx) => { this.agent = a.key; cx.notify(); }, icon(a)))))
      .child(label("First message"))
      .child(div().id("task-prompt").flex_1().min_h(120).p(8).rounded(9).border_1().border_color(this.typing ? t.accent : t.input).bg(t.background)
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .child(Textarea.new(this.text).size_full().text_size(12.5).text_color(t.foreground)))
      .when(Boolean(this.error), (el) => el.child(div().pt(8).text_size(11.5).text_color(t.blocked).whitespace_normal().child(this.error)))
      .child(h_flex().pt(16).gap(8).items_center()
        .child(div().flex_1().text_size(11).text_color(t.dim).child("⌘↩ starts it in a new tab"))
        .child(button("ts-cancel", "Cancel", false, () => closeOverlay(props().overlay)))
        .child(button("ts-start", this.busy ? "Starting…" : "Start", true, (_e, cx) => this.start(cx), Boolean(task) && !this.busy)));
  }
}
