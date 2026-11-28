/* anycubic-drop-card: drop a .gcode / .gcode.3mf on the card, confirm, and it is sent to
 * anycubic.print_file. UNTESTED in a real Home Assistant.
 *
 * NOTE: print_file uploads AND STARTS the print. That is why a dropped file only waits
 * until you press "Upload and print".
 *
 * Install: copy to /config/www/anycubic-drop-card.js, then Settings > Dashboards >
 * Resources > add /local/anycubic-drop-card.js (JavaScript module).
 *
 * Card config:
 *   type: custom:anycubic-drop-card
 *   printer: <device id>   # optional with one printer; see Settings > Devices, the URL
 *   title: Print a file    # optional
 */
const MAX_BYTES = 100 * 1024 * 1024; // the integration's own cap
const OK_NAME = /\.(gcode|3mf)$/i;

class AnycubicDropCard extends HTMLElement {
  setConfig(config) {
    this._config = config || {};
    this._file = null;
    this._busy = false;
    this._msg = "";
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
  }

  getCardSize() {
    return 3;
  }

  _render() {
    if (!this._root) {
      this._root = this.attachShadow({ mode: "open" });
    }
    const title = this._config.title || "Print a file";
    this._root.innerHTML = `
      <style>
        ha-card { padding: 16px; }
        .zone { border: 2px dashed var(--divider-color); border-radius: 8px; padding: 24px;
                text-align: center; color: var(--secondary-text-color); cursor: pointer; }
        .zone.over { border-color: var(--primary-color); color: var(--primary-text-color); }
        .row { display: flex; gap: 8px; margin-top: 12px; align-items: center; }
        button { padding: 8px 14px; border-radius: 6px; border: 0; cursor: pointer;
                 background: var(--primary-color); color: var(--text-primary-color, #fff); }
        button.secondary { background: var(--secondary-background-color);
                           color: var(--primary-text-color); }
        button:disabled { opacity: .5; cursor: default; }
        .msg { margin-top: 8px; font-size: 0.9em; }
        .err { color: var(--error-color); }
      </style>
      <ha-card header="${title}">
        <div class="zone" id="zone">
          ${this._file
            ? `<b>${this._escape(this._file.name)}</b><br>${(this._file.size / 1048576).toFixed(1)} MB`
            : "Drop a .gcode or .gcode.3mf here, or click to choose"}
        </div>
        <input id="input" type="file" accept=".gcode,.3mf" hidden>
        ${this._file ? `
          <div class="row">
            <button id="go" ${this._busy ? "disabled" : ""}>Upload and print</button>
            <button id="cancel" class="secondary" ${this._busy ? "disabled" : ""}>Clear</button>
          </div>` : ""}
        <div class="msg ${this._isErr ? "err" : ""}">${this._escape(this._msg)}</div>
      </ha-card>`;

    const zone = this._root.getElementById("zone");
    const input = this._root.getElementById("input");
    zone.addEventListener("click", () => !this._busy && input.click());
    zone.addEventListener("dragover", (e) => { e.preventDefault(); zone.classList.add("over"); });
    zone.addEventListener("dragleave", () => zone.classList.remove("over"));
    zone.addEventListener("drop", (e) => {
      e.preventDefault();
      zone.classList.remove("over");
      if (!this._busy) this._pick(e.dataTransfer.files[0]);
    });
    input.addEventListener("change", () => this._pick(input.files[0]));
    const go = this._root.getElementById("go");
    if (go) go.addEventListener("click", () => this._send());
    const cancel = this._root.getElementById("cancel");
    if (cancel) cancel.addEventListener("click", () => { this._file = null; this._msg = ""; this._render(); });
  }

  _escape(text) {
    const d = document.createElement("div");
    d.textContent = text;
    return d.innerHTML;
  }

  _say(msg, isErr = false) {
    this._msg = msg;
    this._isErr = isErr;
    this._render();
  }

  _pick(file) {
    if (!file) return;
    if (!OK_NAME.test(file.name)) return this._say("Only .gcode and .gcode.3mf files.", true);
    if (file.size > MAX_BYTES) return this._say("The file is over 100 MB.", true);
    this._file = file;
    this._say("");
  }

  async _send() {
    if (!this._file || !this._hass) return;
    this._busy = true;
    this._say("Uploading to Home Assistant, then to the printer. This can take minutes...");
    try {
      const form = new FormData();
      form.append("file", this._file);
      const res = await this._hass.fetchWithAuth("/api/file_upload", { method: "POST", body: form });
      if (!res.ok) throw new Error(`Home Assistant refused the upload (${res.status}).`);
      const { file_id } = await res.json();
      const data = { file: file_id };
      if (this._config.printer) data.printer = this._config.printer;
      await this._hass.callService("anycubic", "print_file", data);
      this._file = null;
      this._busy = false;
      this._say("Sent. The printer confirmed the start.");
    } catch (err) {
      this._busy = false;
      this._say(err && err.message ? err.message : String(err), true);
    }
  }
}

customElements.define("anycubic-drop-card", AnycubicDropCard);
window.customCards = window.customCards || [];
window.customCards.push({
  type: "anycubic-drop-card",
  name: "Anycubic drop card",
  description: "Drop a G-code file to send it to an Anycubic printer",
});
