//
// A which-key style popup. When the user pauses part way through a key sequence (e.g. after "g" or
// the leader key), this lists the keys which can come next.
//
const WhichKey = {
  delay: 300, // In milliseconds.
  timerId: null,
  hostEl: null,
  onDismiss: null,

  // The names of the key prefixes which have further keys below them.
  groupNames: {
    "<space>b": "tabs",
    "<space>f": "find",
    "<space>s": "search",
  },

  // - keys: the keys typed so far.
  // - mapping: the part of the key-state mapping which is below those keys.
  // - onDismiss: called if the user clicks or leaves the page, to abandon the key sequence.
  schedule(keys, mapping, onDismiss) {
    const wasShowing = this.hostEl != null;
    this.hide();
    this.onDismiss = onDismiss;
    const prefix = keys.join("");
    if (wasShowing) {
      this.show(prefix, mapping);
    } else {
      this.timerId = setTimeout(() => this.show(prefix, mapping), this.delay);
    }
    globalThis.addEventListener("mousedown", this.dismiss, true);
    globalThis.addEventListener("blur", this.dismiss, true);
  },

  // Bound to WhichKey below, so that it can be used as an event listener.
  dismiss(event) {
    // Blur events from elements in the page are also captured here; only the window's matter.
    if (event.type === "blur" && event.target !== globalThis) return;
    this.onDismiss?.();
  },

  hide() {
    clearTimeout(this.timerId);
    this.timerId = null;
    this.hostEl?.remove();
    this.hostEl = null;
    this.onDismiss = null;
    globalThis.removeEventListener("mousedown", this.dismiss, true);
    globalThis.removeEventListener("blur", this.dismiss, true);
  },

  // Returns [{ key, desc, isGroup }], in the order they should be shown.
  getRows(prefix, mapping) {
    const rows = Object.entries(mapping).map(([key, value]) => {
      const isGroup = value.command == null;
      const desc = isGroup
        ? `+${this.groupNames[prefix + key] || `${Object.keys(value).length} keys`}`
        : value.desc || value.command;
      return { key, desc, isGroup };
    });
    return rows.sort((a, b) => (a.isGroup - b.isGroup) || a.key.localeCompare(b.key));
  },

  show(prefix, mapping) {
    if (!document.documentElement || Settings.get("hideHud")) return;
    if (globalThis.innerWidth < 300 || globalThis.innerHeight < 200) return;

    const create = (tag, className, text) => {
      const el = DomUtils.createElement(tag);
      el.className = className;
      if (text != null) el.textContent = text;
      return el;
    };
    const displayKey = (key) => key.replaceAll("<space>", "space ").trim();

    const panelEl = create("div", "panel");
    panelEl.appendChild(create("div", "title", displayKey(prefix)));
    const listEl = create("div", "list");
    for (const { key, desc, isGroup } of this.getRows(prefix, mapping)) {
      listEl.appendChild(create("span", "key", displayKey(key)));
      listEl.appendChild(create("span", "arrow", "→"));
      listEl.appendChild(create("span", isGroup ? "desc group" : "desc", desc));
    }
    panelEl.appendChild(listEl);

    const styleEl = DomUtils.createElement("style");
    styleEl.textContent = this.css;
    this.hostEl = create("div", "vimium-reset");
    // The page's CSS can't reach into a shadow DOM.
    const shadow = this.hostEl.attachShadow({ mode: "open" });
    shadow.appendChild(styleEl);
    shadow.appendChild(panelEl);
    document.documentElement.appendChild(this.hostEl);
    // Use the top layer, if possible, so that we're shown above the page's dialogs.
    if (panelEl.showPopover) {
      panelEl.popover = "manual";
      panelEl.showPopover();
    }
  },

  // The variables are defined in vimium.css.
  css: `
.panel {
  position: fixed;
  inset: auto 16px 16px auto;
  z-index: 2147483647;
  box-sizing: border-box;
  max-width: calc(100vw - 32px);
  max-height: calc(100vh - 32px);
  margin: 0;
  padding: 10px 14px 12px;
  overflow: auto;
  pointer-events: none;
  color: var(--vimium-ui-text);
  background: var(--vimium-ui-background);
  border: 1px solid var(--vimium-ui-border);
  border-radius: 10px;
  box-shadow: var(--vimium-ui-shadow);
  font: 13px/1.6 var(--vimium-ui-font);
  text-align: left;
}
.title {
  margin-bottom: 4px;
  color: var(--vimium-ui-blue);
  font-weight: bold;
}
.list {
  display: grid;
  grid-template-columns: auto auto 1fr;
  column-gap: 10px;
}
.key {
  color: var(--vimium-ui-yellow);
  font-weight: bold;
  text-align: right;
}
.arrow {
  color: var(--vimium-ui-dim);
}
.group {
  color: var(--vimium-ui-purple);
}
`,
};

WhichKey.dismiss = WhichKey.dismiss.bind(WhichKey);

globalThis.WhichKey = WhichKey;
