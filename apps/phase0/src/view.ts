// The test app's single screen. Static markup; main.ts wires the buttons.

export const $ = (id: string): HTMLElement => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing #${id}`);
  return el;
};

/** Shows a result: text as is, anything else as formatted JSON. */
export function show(value: unknown): void {
  $('output').textContent = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
}

export function renderShell(help: { providerName: string; tokenName: string }): void {
  $('app').innerHTML = `
    <h1>Phase 0 data test</h1>
    <p class="note">Checks that market data works on this phone. Reads prices only, with your own
    read-only ${help.providerName} ${help.tokenName}. It never places orders.</p>

    <section class="card">
      <h2>1. Your ${help.providerName} ${help.tokenName}</h2>
      <p class="status" id="token-status"></p>
      <label for="token-input">Paste token</label>
      <input id="token-input" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" />
      <button class="primary" id="token-save">Save and test</button>
      <button id="token-test">Test again</button>
      <button id="token-remove">Remove</button>
      <p class="note">Stored only in this phone's keystore. Never shown, logged or exported.</p>
    </section>

    <section class="card">
      <h2>2. One-tap checks</h2>
      <button id="check-contracts">Contracts and instrument list</button>
      <button id="check-candles">Candles: today and last 5 days</button>
      <button id="check-expired">Expired contracts</button>
      <button id="check-complete">After the close: are today's candles complete?</button>
      <button id="stats">Phone data and battery</button>
    </section>

    <section class="card">
      <h2>3. Live session</h2>
      <p class="note">Start before 9:15 AM and leave the app open. It stops by itself at 3:31 PM.</p>
      <label for="socket-kind">Connection</label>
      <select id="socket-kind">
        <option value="webview">Webview socket</option>
        <option value="native">Native socket</option>
      </select>
      <div>
        <button class="primary" id="session-start">Start</button>
        <button id="session-stop" disabled>Stop</button>
      </div>
      <p class="status" id="session-status">Not running.</p>
      <pre id="session-log"></pre>
    </section>

    <section class="card">
      <h2>4. Background job and export</h2>
      <button id="background">Show background runs</button>
      <button id="saved">List saved results</button>
      <button class="primary" id="export">Export all results</button>
    </section>

    <pre id="output">Results appear here.</pre>
  `;
}
