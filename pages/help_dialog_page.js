import "./all_content_scripts.js";
import * as UIComponentMessenger from "./ui_component_messenger.js";
import { allCommands } from "../background_scripts/all_commands.js";

// The ordering we show key bindings is alphanumerical, except that special keys sort to the end.
function compareKeys(a, b) {
  a = a.replace("<", "~");
  b = b.replace("<", "~");
  if (a < b) {
    return -1;
  } else if (b < a) {
    return 1;
  } else {
    return 0;
  }
}

const ellipsis = "...";
// Truncates `s` and appends an ellipsis if `s` is longer than maxLength.
function ellipsize(s, maxLength) {
  if (s.length <= maxLength) return s;
  return s.substring(0, Math.max(0, maxLength - ellipsis.length)) + ellipsis;
}

// Returns true if the command should be labeled as "advanced" for UI purposes.
function isAdvancedCommand(command, options) {
  // Use some bespoke logic to label some command + option combos as advanced.
  return command.advanced ||
    (command.name == "reload" && options.includes("hard"));
}

// Returns the text which the user can search for to find the given row, in lower case. Keys can be
// searched for as they're shown ("<c-d>") or as they're spoken ("ctrl-d", "space ff").
function getSearchText(command, options, keys) {
  const spokenKeys = keys.map((key) =>
    key.replaceAll("<c-", "<ctrl-").replaceAll("<a-", "<alt-").replaceAll("<m-", "<cmd-")
      .replace(/<([^<>]{2,})>/g, "$1 ")
  );
  return [command.desc, command.name, options, ...keys, ...spokenKeys].join(" ").toLowerCase();
}

const HelpDialogPage = {
  dialogElement: null,

  // This setting is pulled out of local storage. It's false by default.
  getShowAdvancedCommands() {
    return Settings.get("helpDialog_showAdvancedCommands");
  },

  init() {
    if (this.dialogElement != null) {
      return;
    }
    this.dialogElement = document.querySelector("#dialog");

    const closeButton = this.dialogElement.querySelector("#close");
    closeButton.addEventListener("click", (event) => {
      event.preventDefault();
      this.hide();
    }, false);

    // "auxclick" handles a click with the middle mouse button.
    const optionsLink = document.querySelector("#options-page");
    for (const eventName of ["click", "auxclick"]) {
      optionsLink.addEventListener(eventName, (event) => {
        event.preventDefault();
        chrome.runtime.sendMessage({ handler: "openOptionsPageInNewTab" });
      }, false);
    }

    document.querySelector("#toggle-advanced a").addEventListener(
      "click",
      HelpDialogPage.toggleAdvancedCommands.bind(HelpDialogPage),
      false,
    );

    this.searchInput = document.querySelector("#search input");
    this.searchInput.addEventListener("input", () => this.filterRows());
    // This handler goes on top of the normal and insert modes' handlers, so it gets keys first.
    globalThis.handlerStack?.push({
      _name: "help-dialog-search",
      keydown: (event) => this.onKeydown(event),
    });

    document.documentElement.addEventListener("click", (event) => {
      if (!this.dialogElement.contains(event.target)) {
        this.hide();
      }
    }, false);
  },

  onKeydown(event) {
    const key = KeyboardUtils.getKeyCharString(event);
    if (document.activeElement !== this.searchInput) {
      if (key !== "/") return handlerStack.continueBubbling;
      this.searchInput.focus();
      this.searchInput.select();
      return handlerStack.suppressEvent;
    }
    if (KeyboardUtils.isEscape(event)) {
      // If there's a query, then keep its results and leave the input, so that Vimium's usual keys
      // work. Otherwise, there's nothing to go back to.
      if (this.searchInput.value.trim() === "") {
        this.hide();
      } else {
        this.searchInput.blur();
      }
      return handlerStack.suppressEvent;
    }
    const container = document.querySelector("#container");
    const line = 60;
    const page = container.clientHeight / 2;
    const scrollAmount = {
      "<down>": line,
      "<c-j>": line,
      "<c-n>": line,
      "<up>": -line,
      "<c-k>": -line,
      "<c-p>": -line,
      "<c-d>": page,
      "<c-u>": -page,
    }[key];
    if (scrollAmount == null) return handlerStack.continueBubbling;
    container.scrollTop += scrollAmount;
    return handlerStack.suppressEvent;
  },

  // Shows only the rows which contain every word of the search query. This includes advanced
  // commands, whether or not they're otherwise shown.
  filterRows() {
    const terms = this.searchInput.value.toLowerCase().split(/\s+/).filter((s) => s.length > 0);
    const isSearching = terms.length > 0;
    this.dialogElement.classList.toggle("searching", isSearching);
    let count = 0;
    for (const groupEl of this.dialogElement.querySelectorAll("[data-group]")) {
      let groupCount = 0;
      for (const rowEl of groupEl.querySelectorAll(".row")) {
        const isMatch = terms.every((term) => rowEl.dataset.search.includes(term));
        rowEl.classList.toggle("no-match", !isMatch);
        if (isMatch) groupCount++;
      }
      // Hide the heading of a group with no matches, along with the empty cell to its left.
      const headingEl = groupEl.previousElementSibling;
      headingEl.hidden = groupCount === 0;
      headingEl.previousElementSibling.hidden = groupCount === 0;
      count += groupCount;
    }
    document.querySelector("#search-count").textContent = isSearching
      ? (count === 0 ? "No matches" : `${count} match${count === 1 ? "" : "es"}`)
      : "";
    document.querySelector("#container").scrollTop = 0;
  },

  // Returns the rows to show in the help dialog, grouped by command group.
  // Returns: { group: [[command, args, keys], ...], ... }
  getRowsForDialog(commandToOptionsToKeys) {
    const result = {};
    const byGroup = Object.groupBy(allCommands, (o) => o.group);
    for (const [group, commands] of Object.entries(byGroup)) {
      const list = [];
      for (const command of commands) {
        // Note that commands which are unbound won't be present in this data structure, and that's
        // desired; we don't want to show unbound commands in the help dialog.
        const variations = commandToOptionsToKeys[command.name] || {};
        for (const [options, keys] of Object.entries(variations)) {
          list.push([command, options, keys]);
        }
      }
      result[group] = list;
    }
    return result;
  },

  getRowEl(command, options, keys) {
    const rowTemplate = document.querySelector("template#row").content;
    const keysTemplate = document.querySelector("template#keys").content;

    const rowEl = rowTemplate.cloneNode(true);
    rowEl.querySelector(".help-description").textContent = command.desc;
    if (isAdvancedCommand(command, options)) {
      rowEl.querySelector(".row").classList.add("advanced");
    }
    rowEl.querySelector(".row").dataset.search = getSearchText(command, options, keys);
    const keysEl = rowEl.querySelector(".key-bindings");
    for (const key of keys.sort(compareKeys)) {
      const node = keysTemplate.cloneNode(true);
      node.querySelector(".key").textContent = key;
      keysEl.appendChild(node);
    }

    const maxLength = 40;
    const descEl = rowEl.querySelector(".help-description");
    let desc = command.desc;
    if (options != "") {
      const optionsString = ellipsize(options, maxLength - command.desc.length);
      desc += ` (${optionsString})`;
      const isTruncated = optionsString != options;
      if (isTruncated) {
        // Show the full option string on hover.
        descEl.title = `${command.desc} (${options})`;
      }
    }
    descEl.textContent = desc;
    return rowEl;
  },

  async show() {
    document.getElementById("vimium-version").textContent = Utils.getCurrentVersion();

    const commandToOptionsToKeys =
      (await chrome.storage.session.get("commandToOptionsToKeys")).commandToOptionsToKeys;
    const rowsByGroup = this.getRowsForDialog(commandToOptionsToKeys);

    for (const [group, rows] of Object.entries(rowsByGroup)) {
      const container = this.dialogElement.querySelector(`[data-group="${group}"]`);
      container.innerHTML = "";
      for (const [command, options, keys] of rows) {
        const el = this.getRowEl(command, options, keys);
        container.appendChild(el);
      }
    }

    this.showAdvancedCommands(this.getShowAdvancedCommands());

    // "Click" the dialog element (so that it becomes scrollable).
    DomUtils.simulateClick(this.dialogElement);

    this.searchInput.value = "";
    this.filterRows();
    this.searchInput.focus();
  },

  hide() {
    this.searchInput?.blur();
    UIComponentMessenger.postMessage({ name: "hide" });
  },

  //
  // Advanced commands are hidden by default so they don't overwhelm new and casual users.
  //
  toggleAdvancedCommands(event) {
    const container = document.querySelector("#container");
    const scrollHeightBefore = container.scrollHeight;
    event.preventDefault();
    const showAdvanced = HelpDialogPage.getShowAdvancedCommands();
    HelpDialogPage.showAdvancedCommands(!showAdvanced);
    Settings.set("helpDialog_showAdvancedCommands", !showAdvanced);
    // Try to keep the "show advanced commands" button in the same scroll position.
    const scrollHeightDelta = container.scrollHeight - scrollHeightBefore;
    if (scrollHeightDelta > 0) {
      container.scrollTop += scrollHeightDelta;
    }
  },

  showAdvancedCommands(visible) {
    const caption = visible ? "Hide advanced commands" : "Show advanced commands";
    document.querySelector("#toggle-advanced a").textContent = caption;
    if (visible) {
      HelpDialogPage.dialogElement.classList.add("show-advanced");
    } else {
      HelpDialogPage.dialogElement.classList.remove("show-advanced");
    }
  },
};

function init() {
  UIComponentMessenger.init();
  UIComponentMessenger.registerHandler(async function (event) {
    await Settings.onLoaded();
    await Utils.populateBrowserInfo();
    switch (event.data.name) {
      case "hide":
        HelpDialogPage.hide();
        break;
      case "show":
        HelpDialogPage.init();
        await HelpDialogPage.show(event.data);
        // If we abandoned (see below) in a mode with a HUD indicator, then we have to reinstate it.
        Mode.setIndicator();
        break;
      case "hidden":
        // Abandon any HUD which might be showing within the help dialog.
        HUD.abandon();
        break;
      default:
        Utils.assert(false, "Unrecognized message type.", event.data);
    }
  });
}

globalThis.HelpDialogPage = HelpDialogPage;
globalThis.isVimiumHelpDialogPage = true;

const testEnv = globalThis.window == null;
if (!testEnv) {
  document.addEventListener("DOMContentLoaded", async () => {
    await Settings.onLoaded();
    DomUtils.injectUserCss(); // Manually inject custom user styles.
  });
  init();
}

export { HelpDialogPage };
