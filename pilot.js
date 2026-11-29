// Public entry point. Only Supabase can issue a ticket and sign a private release.
(function () {
  'use strict';
  const config = window.__POLYMAI_SUPABASE_CONFIG__;
  const form = document.querySelector('#pilot');
  const input = document.querySelector('#password');
  const button = form.querySelector('button');
  const status = document.querySelector('#status');
  const ticketKey = config.appStoragePrefix + 'pilot';
  let busy = false;

  async function openClient(credentials) {
    if (busy) return;
    busy = button.disabled = true;
    status.textContent = 'Öppnar …';
    try {
      const response = await fetch(config.functionsBaseUrl + '/lokanalys-api', {
        method: 'POST', cache: 'no-store', referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'application/json', apikey: config.anonKey },
        body: JSON.stringify({ action: 'pilot-open', ...credentials }),
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) {
        if (response.status === 401) {
          sessionStorage.removeItem(ticketKey);
          throw new Error(credentials.ticket ? 'Ange åtkomstkoden igen.' : 'Fel åtkomstkod.');
        }
        if (response.status === 429) throw new Error('För många försök. Försök igen om en stund.');
        if (response.status === 503) {
          const failure = await response.json().catch(() => null);
          if (failure?.error?.code === 'pilot_release') {
            throw new Error('Åtkomsten är godkänd, men appversionen är inte tillgänglig. Kontakta administratören.');
          }
        }
        throw new Error('Piloten kan inte öppnas just nu.');
      }
      const grant = await response.json();
      if (['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)) {
        sessionStorage.setItem(ticketKey, grant.ticket);
        const preview = new URL('app-shell.html', location.href);
        preview.search = location.search;
        preview.hash = location.hash;
        location.replace(preview.href);
        return;
      }
      const url = new URL(grant.url);
      if (url.origin !== new URL(config.url).origin ||
          !/^\/storage\/v1\/object\/sign\/lokanalys-pilot\/client-[a-f0-9]{64}\.gz$/.test(url.pathname)) {
        throw new Error('Appversionen kunde inte verifieras.');
      }
      const download = await fetch(url, { cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(90000) });
      if (!download.ok) throw new Error('Appen kunde inte hämtas. Försök igen.');
      const release = await new Response(download.body.pipeThrough(new DecompressionStream('gzip'))).json();
      if (release.version !== 1 || typeof release.module !== 'string' || typeof release.shell !== 'string') {
        throw new Error('Appversionen kunde inte läsas.');
      }
      // The SDK must be ready before the private module restores a session or recovery link.
      if (!window.supabase?.createClient) {
        await new Promise((resolve, reject) => {
          const sdk = document.createElement('script');
          sdk.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js';
          sdk.onload = resolve;
          sdk.onerror = () => reject(new Error('Inloggningen kunde inte laddas.'));
          document.head.append(sdk);
        });
      }
      const shell = new DOMParser().parseFromString(release.shell, 'text/html');
      sessionStorage.setItem(ticketKey, grant.ticket);
      input.value = '';
      const moduleUrl = URL.createObjectURL(new Blob([release.module], { type: 'text/javascript' }));
      try {
        document.head.replaceChildren(...Array.from(shell.head.childNodes));
        document.body.replaceWith(shell.body);
        await import(moduleUrl);
      } catch {
        document.body.replaceChildren(Object.assign(document.createElement('p'), { textContent: 'Appen kunde inte starta. Ladda om sidan för att försöka igen.' }));
      } finally {
        URL.revokeObjectURL(moduleUrl);
      }
    } catch (error) {
      status.textContent = error instanceof TypeError ? 'Ingen kontakt med tjänsten. Försök igen.' : error.message;
      input.focus();
    } finally {
      busy = button.disabled = false;
    }
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    const password = input.value;
    input.value = '';
    openClient({ password });
  });
  const ticket = sessionStorage.getItem(ticketKey);
  if (ticket) openClient({ ticket });
})();
