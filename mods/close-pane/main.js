// cmd-w (keys.json `mod.open:close-pane`): closes the focused pane, but asks first when a
// program runs in it (an agent such as Claude, an editor, a server): anything but a shell at
// its prompt. A shell and a mod pane close at once. The question is Herdr's `confirm` dialog:
// Enter or Confirm closes the pane, Esc or Cancel keeps it.
// This mod opens as an invisible 1×1 popup and closes itself before it opens the dialog:
// closing a popup gives the keyboard back to the pane under it, so the dialog opens after.

import { View, div } from "gpui-kit";
import { checking, closeOverlay, focused, openOverlay, panes, props, run } from "herdr";

export default class ClosePane extends View {
  init() {
    if (checking()) return;
    const id = focused()?.pane;
    const p = id ? panes().find((x) => x.pane === id) : null;
    closeOverlay(props().overlay);
    // No pane has the keyboard (a layout terminal block, a window): pane.close as before.
    if (!p) return void run("pane.close");
    if (!p.terminal || p.program?.shell) return void run("pane.close", { pane: p.pane });
    openOverlay({
      mod: "confirm",
      kind: "dialog",
      // Room for a two-line detail ("Claude Code is running in it. …") at any zoom.
      width: 420,
      height: 172,
      props: {
        title: "Close this pane?",
        detail: `${p.program?.name || "A program"} is running in it. Closing the pane ends it.`,
        command: { name: "pane.close", args: { pane: p.pane } },
      },
    });
  }

  render() {
    return div();
  }
}
