(() => {
  const here = new URL(location.href);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(here.hostname);
  const host = window.magpie;
  const servicePage = document.body.hasAttribute('data-routing-map-service');
  const update = byId('refresh-live-snapshot');
  const restore = byId('restore-live-snapshot');
  const remove = byId('clear-live-snapshot');
  const confirm = byId('confirm-live-clear');
  const status = byId('live-snapshot-status');
  const format = /^[0-9a-f]{64}$/;
  const hex = bytes => Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
  const known = new Set(['accessDenied', 'accessUnconfigured', 'collectorUnconfigured',
    'snapshotBusy', 'unauthorized', 'noHost']);
  let busy = false;
  let checking = false;

  function display(message, failed = false) {
    if (message) status.dataset.text = message;
    else delete status.dataset.text;
    status.toggleAttribute('data-error', failed);
    status.textContent = message ? routingTranslator(view.locale)(message) : '';
    renderSnapshotStatus();
  }

  function fail(error) {
    const message = known.has(error?.message) ? error.message : 'serviceUnavailable';
    if (message === 'accessDenied' || message === 'accessUnconfigured') {
      view.saved = false;
      confirm.close();
      if (view.source?.saved) useSource(null);
    }
    display(message, true);
  }

  async function options() {
    try {
      const value = await host.options.get();
      if (!isRecord(value)) throw new Error();
      return value;
    } catch {
      throw new Error('accessDenied');
    }
  }

  async function credential() {
    const key = (await options()).routingMapSecret;
    if (typeof key !== 'string' || !format.test(key)) throw new Error('accessDenied');
    return key;
  }

  async function request(path, method = 'GET', headers = {}) {
    const response = await fetch(new URL('api/' + path, here), {
      method, headers, credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
    });
    if (response.status === 204) return null;
    const body = await response.json();
    if (response.status === 404 && body.error === 'snapshotMissing') return null;
    if (!response.ok) throw new Error(body.error);
    return body;
  }

  async function call(path) {
    const method = path === 'snapshot' ? 'GET' : 'POST';
    const { nonce } = await request('challenge');
    if (!format.test(nonce)) throw new Error();
    const encode = text => new TextEncoder().encode(text);
    const key = await crypto.subtle.importKey('raw', encode(await credential()),
      { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const bytes = await crypto.subtle.sign('HMAC', key, encode([method, '/api/' + path, nonce].join('\n')));
    return request(path, method, { 'X-Routing-Map-Proof': nonce + '.' + hex(new Uint8Array(bytes)) });
  }

  async function perform(action) {
    if (busy || view.reading) return;
    busy = true;
    const controls = [update, restore, remove, byId('show-demo'), byId('open-snapshot'), byId('clear-snapshot')];
    for (const button of controls) button.disabled = true;
    try {
      const initial = action === 'open';
      let path = initial ? 'snapshot' : action;
      display({ snapshot: 'readingFile', refresh: 'refreshingSnapshot', clear: 'clearingSnapshot' }[path]);
      let response = await call(path);
      if (initial && !response) {
        display('refreshingSnapshot');
        path = 'refresh';
        response = await call(path);
      }
      const source = response && readSnapshotEnvelope(response);
      if (path === 'refresh' && !source) throw new Error();
      if (source) await credential();
      view.saved = Boolean(source);
      useSource(source ? { ...source, saved: true } : null);
      display(path === 'clear' ? 'snapshotCleared' : path === 'refresh' ? 'snapshotRefreshed' : '');
    } catch (error) {
      fail(error);
    } finally {
      busy = false;
      for (const button of controls) button.disabled = false;
    }
  }

  async function checkLogin() {
    if (busy || checking || !view.saved) return;
    checking = true;
    try {
      await credential();
    } catch (error) {
      fail(error);
    } finally {
      checking = false;
    }
  }

  async function start() {
    for (const id of ['show-demo', 'clear-snapshot', 'snapshot-file']) {
      byId(id).addEventListener(id === 'snapshot-file' ? 'change' : 'click', () => display(''));
    }
    if (!host?.ready || !host.options?.get || !crypto.subtle ||
        !(here.protocol === 'https:' || (here.protocol === 'http:' && local))) throw new Error('noHost');
    display('signingIn');
    await host.ready;
    if (!servicePage) {
      if (host.service !== new URL('_magpie/service/', here).href) throw new Error('noHost');
      const current = await options();
      if (!Object.hasOwn(current, 'routingMapSecret')) {
        display('setupAccess');
        try {
          await host.options.set({ ...current, routingMapSecret: hex(crypto.getRandomValues(new Uint8Array(32))) });
        } catch {
          // Another tab may have initialized the same plugin concurrently.
          await credential();
        }
      }
      await credential();
      location.replace(host.service);
      return;
    }
    update.hidden = false;
    update.addEventListener('click', () => perform('refresh'));
    restore.addEventListener('click', () => perform('snapshot'));
    remove.addEventListener('click', () => confirm.showModal());
    byId('cancel-live-clear').addEventListener('click', () => confirm.close());
    byId('confirm-clear-snapshot').addEventListener('click', () => {
      confirm.close();
      perform('clear');
    });
    host.onVisibility?.(visible => { if (visible) checkLogin(); });
    window.addEventListener('focus', checkLogin);
    document.addEventListener('visibilitychange', checkLogin);
    setInterval(checkLogin, 15000);
    await perform('open');
  }

  document.addEventListener('DOMContentLoaded', () => start().catch(fail), { once: true });
})();
