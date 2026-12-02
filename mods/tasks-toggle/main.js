// Toggles the Tasks panel from a key (keys.json: `mod.open:tasks-toggle`).
// A key runs one command, and showing Tasks takes two (select the stack child, show the
// panel), so this mod opens as an invisible 1×1 popup, does what the tab bar's panel
// buttons do, and closes itself:
// - Tasks shown: hide the panel.
// - Panel hidden, or another panel shown: show the panel on Tasks.
// The tabs mod sees the change and remembers it for this space, as for a click.

import { View, div } from "gpui-kit";
import { checking, closeOverlay, layout, props, run } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

export default class TasksToggle extends View {
  init() {
    if (checking()) return;
    try {
      const root = layout(), panel = find(root, "panel"), body = find(root, "panel-body");
      if (panel && body) {
        if (!panel.hidden && body.active === "tasks") run("layout.hide", { id: "panel" });
        else { run("layout.select", { stack: "panel-body", child: "tasks" }); run("layout.show", { id: "panel" }); }
      }
    } finally {
      closeOverlay(props().overlay);
    }
  }

  render() {
    return div();
  }
}
