(() => {
  const here = new URL(location.href);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(here.hostname);

  if (!document.body.hasAttribute('data-routing-map-service')) {
    window.magpie?.ready.then(() => {
      const service = window.magpie.service;
      if (!service || service !== new URL('_magpie/service/', here).href) return;
      if (here.protocol === 'https:' || (here.protocol === 'http:' && loopback)) {
        location.replace(service);
      }
    }).catch(() => {});
    return;
  }

  if (here.protocol !== 'https:' && !(here.protocol === 'http:' && loopback)) return;

  const unlockPanel = byId('snapshot-unlock');
  const unlock = byId('unlock-snapshot');
  const input = byId('snapshot-access-key');
  const actions = byId('live-snapshot-actions');
  const update = byId('refresh-live-snapshot');
  const clear = byId('clear-live-snapshot');
  const confirm = byId('confirm-live-clear');
  const cancel = byId('cancel-live-clear');
  const remove = byId('confirm-clear-snapshot');
  const status = byId('live-snapshot-status');
  let accessKey = null;
  let busy = false;

  function updateControls(message = '') {
    unlockPanel.hidden = Boolean(accessKey);
    actions.hidden = !accessKey;
    for (const control of [input, unlock, update, clear]) control.disabled = busy;
    if (message) status.dataset.text = message;
    else delete status.dataset.text;
    status.textContent = message ? routingTranslator(view.locale)(message) : '';
  }

  async function call(route, method, key) {
    const response = await fetch(new URL(`api/${route}`, here), {
      method, headers: { 'X-Routing-Map-Key': key },
      credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
    });
    if (response.status === 204) return null;
    const result = await response.json();
    if (response.ok) return readSnapshotEnvelope(result);
    if (response.status === 404 && result.error === 'snapshotMissing') return null;
    throw new Error(result.error);
  }

  const knownErrors = new Set([
    'accessDenied', 'accessUnconfigured', 'collectorUnconfigured', 'snapshotBusy', 'unauthorized',
  ]);
  async function perform(route, method, key, pending, success) {
    if (busy) return;
    busy = true;
    updateControls(pending);
    let message = success;
    try {
      const source = await call(route, method, key);
      accessKey = key;
      useSource(source);
    } catch (error) {
      message = knownErrors.has(error.message) ? error.message : 'serviceUnavailable';
      if (message === 'accessDenied' || message === 'accessUnconfigured') {
        accessKey = null;
        if (view.source?.kind === 'magpie') useSource(null);
      }
    } finally {
      busy = false;
      updateControls(message);
    }
  }

  unlock.addEventListener('click', async () => {
    const key = input.value.trim();
    input.value = '';
    if (!/^[a-f0-9]{64}$/.test(key)) {
      updateControls('accessDenied');
      input.focus();
      return;
    }
    await perform('snapshot', 'GET', key, 'readingFile', '');
    (accessKey ? update : input).focus();
  });
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) unlock.click();
  });
  update.addEventListener('click', () =>
    perform('refresh', 'POST', accessKey, 'refreshingSnapshot', 'snapshotRefreshed'));
  clear.addEventListener('click', () => {
    confirm.showModal();
    cancel.focus();
  });
  cancel.addEventListener('click', () => confirm.close());
  remove.addEventListener('click', async () => {
    confirm.close();
    await perform('clear', 'POST', accessKey, 'clearingSnapshot', 'snapshotCleared');
    (accessKey ? update : input).focus();
  });
  document.addEventListener('DOMContentLoaded', () => {
    window.magpie?.ready.then(() => requestAnimationFrame(() => updateControls())).catch(() => {});
  }, { once: true });
})();
