// cmd-shift-w (keys.json `mod.open:close-tab`): closes the shown tab, but asks first when a
// program runs in one of its panes (an agent such as Claude, an editor, a server): anything but
// a shell at its prompt. Same as `close-pane`, for the whole tab. The question is Herdr's
// `confirm` dialog: Enter or Confirm closes the tab, Esc or Cancel keeps it.
// The last tab of a space closes the space: then the question says so and confirms it too
// (one question, not two). With no program running, `tab.close` runs as before (Herdr
// still asks before closing a space).
// This mod opens as an invisible 1×1 popup and closes itself before it opens the dialog:
// closing a popup gives the keyboard back to the pane under it, so the dialog opens after.

import { View, div } from "gpui-kit";
import { checking, closeOverlay, focused, openOverlay, panes, props, run, spaces } from "herdr";

// "Claude Code", "Claude Code and nvim", "Claude Code, nvim and node".
const list = (names) => names.length < 2 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

export default class CloseTab extends View {
  init() {
    if (checking()) return;
    const tab = focused()?.tab;
    closeOverlay(props().overlay);
    if (!tab) return void run("tab.close");
    const busy = panes().filter((p) => p.tab === tab && p.terminal && !p.program?.shell);
    if (!busy.length) return void run("tab.close", { id: tab });
    const names = [...new Set(busy.map((p) => p.program?.name || "A program"))];
    const last = (spaces().find((s) => (s.tabs ?? []).some((t) => t.id === tab))?.tabs ?? []).length === 1;
    const one = busy.length === 1;
    openOverlay({
      mod: "confirm",
      kind: "dialog",
      width: 420,
      // Room for a two-line detail, three with the last-tab note, at any zoom.
      height: last ? 196 : 172,
      props: {
        title: last ? "Close this tab and its space?" : "Close this tab?",
        detail: `${list(names)} ${one ? "is" : "are"} running in it. Closing the tab ends ${one ? "it" : "them"}.`
          + (last ? " It is the last tab of this space, so the space closes too." : ""),
        command: { name: "tab.close", args: { id: tab, confirmed: true } },
      },
    });
  }

  render() {
    return div();
  }
}
