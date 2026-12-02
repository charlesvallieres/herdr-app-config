// The task list comes from the `tasks` CLI (~/Projects/herdr-tasks). This mod only shows it:
// every change goes through the CLI, which rewrites `signal/changed` after each write.
// We watch that folder, never the database folder: a read changes its -wal and -shm files.

import { agents, checking, exec, notify, terminals, watchFolder, window } from "herdr";

// Runs the CLI as the person. Rejects with the CLI's own error text.
export async function tasks(args) {
  const r = await exec("tasks", ["--json", "--by", "person", ...args], { timeout: 15000 });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout || `tasks exited with ${r.code}`).trim().replace(/^tasks: /, ""));
  const out = r.stdout.trim();
  return out ? JSON.parse(out) : null;
}

export const OPEN = new Set(["todo", "doing", "review"]);

// One copy's view of the list: loads, then reloads on each signal.
export class TaskList {
  constructor() {
    this.items = [];
    this.error = null;
    this.loaded = false;
    this.loading = false;
    this.again = false;
  }

  start(cx) {
    if (checking()) { this.loaded = true; return; }
    cx.spawn(async (cx) => {
      await this.reload();
      cx.notify();
      let signal = null;
      try { signal = (await tasks(["where"]))?.signal; } catch {}
      // A watch can end without a change (reclaimed): reload anyway, then watch again.
      for (let fails = 0; signal && fails < 5;) {
        try {
          this.watch = watchFolder(signal);
          await this.watch;
          fails = 0;
        } catch {
          fails++;
          await cx.sleep(2000);
        }
        await this.reload();
        cx.notify();
      }
    });
    // Safety net while the window shows: a lost watch, or a CLI that was missing at start.
    cx.timer.every(30000, (cx) => {
      if (window()?.visible === false) return;
      cx.spawn(async (cx) => { await this.reload(); cx.notify(); });
    });
  }

  async reload() {
    if (this.loading) { this.again = true; return; }
    this.loading = true;
    try {
      do {
        this.again = false;
        this.items = (await tasks(["ls", "--all", "--done-within", "7", "--events"])) ?? [];
        this.error = null;
      } while (this.again);
    } catch (e) {
      this.error = /not found|No such file|ENOENT/i.test(String(e?.message ?? e))
        ? "The tasks CLI is missing: run ~/Projects/herdr-tasks/install.sh"
        : String(e?.message ?? e);
    } finally {
      this.loading = false;
      this.loaded = true;
    }
  }

  // A change from the UI: run it, then reload at once (the watch reloads again, harmlessly).
  act(args, cx, done) {
    cx.spawn(async (cx) => {
      let result = null;
      try { result = await tasks(args); }
      catch (e) { notify({ title: "Task not changed", body: String(e?.message ?? e), level: "error" }); }
      await this.reload();
      done?.(result);
      cx.notify();
    });
  }

  get(id) {
    return this.items.find((t) => t.id === id) ?? null;
  }
}

// The live terminal behind a task's assignee: its agent status and pane, or null when it's gone.
export function agentOf(task) {
  if (!task?.assignee) return null;
  const a = agents().find((x) => x.address === task.assignee);
  if (a) return { address: a.address, pane: a.pane, status: a.status, program: a.program, name: a.pane_name || a.program?.name || a.address };
  const term = terminals().find((x) => x.address === task.assignee);
  if (term) return { address: term.address, pane: null, status: null, program: term.program, name: term.name || term.program?.name || term.address };
  return null;
}
