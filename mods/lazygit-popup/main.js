// Migrated from the herdr TUI's [[keys.command]] popup (ctrl+alt+g → lazygit, 80% × 80%).
// keys.json opens this mod with `mod.open:lazygit-popup`. It starts lazygit in the
// focused pane's folder (on that space's machine), shows it in a modal dialog and closes
// itself. The dialog closes when lazygit exits. Pressing the key again while lazygit is
// open ends it (a toggle, like the TUI popup).

import { View, div } from "gpui-kit";
import { checking, closeOverlay, focused, hc, notify, openOverlay, props, run, setShared, shared, spaces, terminals } from "herdr";

const KEY = "lazygit-popup";

export default class LazygitPopup extends View {
  init(_props, cx) {
    if (checking()) return;
    cx.spawn(async (cx) => {
      try {
        await this.toggle(cx);
      } catch (err) {
        notify({ title: "Lazygit popup failed", body: String(err?.message ?? err), level: "error" });
      } finally {
        closeOverlay(props().overlay);
      }
    });
  }

  async toggle(cx) {
    const open = shared(KEY);
    if (open?.terminal && terminals().some((t) => t.address === open.terminal)) {
      closeOverlay(open.overlay);
      run("terminal.kill", { terminal: open.terminal });
      setShared(KEY, null);
      return;
    }

    const f = focused();
    const machine = spaces().find((s) => s.id === f?.space)?.machine ?? null;
    const args = ["run", "--bg", "--json", "--rm", "--no-parent", "--no-notify"];
    if (machine) args.push("--on", machine);
    if (f?.cwd) args.push("--cwd", f.cwd);
    args.push("--", "lazygit");

    const r = await hc(args);
    const terminal = JSON.parse(r.stdout || "{}").address;
    if (!terminal) throw new Error((r.stderr || r.stdout || "hc run gave no address").trim());

    // The app learns about the new terminal a moment later; a block for an
    // unknown terminal would close at once.
    for (let i = 0; i < 40 && !terminals().some((t) => t.address === terminal); i++) await cx.sleep(50);

    // Close this launcher popup first: closing it gives the keyboard back to the pane it
    // opened over, so closing it after the dialog took the keyboard from lazygit.
    // No await from here on: this copy's task stops once its popup is gone.
    closeOverlay(props().overlay);
    const overlay = openOverlay({
      kind: "dialog",
      modal: true,
      width: 0.8,
      height: 0.8,
      layout: { type: "block", content: { terminal } },
    });
    setShared(KEY, { terminal, overlay });
  }

  render() {
    return div();
  }
}
