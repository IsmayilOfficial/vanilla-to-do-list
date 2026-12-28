import { el, icon, refreshIcons, showToast } from './utils.js';

let deferredPrompt = null;
let isStandalone = false;
let isIOS = false;
let swRegistered = false;
const statusListeners = new Set();

function notifyPWA() {
  for (const fn of statusListeners) {
    try {
      fn(getPWAStatus());
    } catch {
      // ignore listener errors
    }
  }
}

export function getPWAStatus() {
  return {
    isInstallable: Boolean(deferredPrompt),
    isStandalone,
    isIOS,
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
    swRegistered,
  };
}

export function subscribePWAStatus(fn) {
  statusListeners.add(fn);
  return () => statusListeners.delete(fn);
}

export function showIOSInstallInstructions() {
  const modalRoot = document.getElementById('modal-root');
  if (!modalRoot) return;
  modalRoot.innerHTML = '';

  const close = () => {
    backdrop.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
  };

  const backdrop = el(
    'div',
    {
      className: 'modal-backdrop',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'ios-install-title',
      onClick: (e) => {
        if (e.target === backdrop) close();
      },
    },
    [
      el('div', { className: 'modal-dialog modal-sm' }, [
        el('div', { className: 'modal-header' }, [
          el('h2', { id: 'ios-install-title', className: 'modal-title', textContent: 'Install TASKFLOW NEXUS' }),
          el(
            'button',
            { type: 'button', className: 'row-action-btn', ariaLabel: 'Close', onClick: close },
            [icon('x', 16)]
          ),
        ]),
        el('div', { className: 'modal-body' }, [
          el('p', {
            className: 'text-muted',
            style: { marginBottom: '12px', lineHeight: '1.55', fontSize: '0.875rem' },
            textContent: 'To install TASKFLOW NEXUS on your iPhone or iPad home screen:',
          }),
          el('ol', { style: { display: 'flex', flexDirection: 'column', gap: '8px', paddingLeft: '18px', fontSize: '0.875rem' } }, [
            el('li', { textContent: 'Tap the Share button in Safari.' }),
            el('li', { textContent: 'Scroll down and tap "Add to Home Screen".' }),
            el('li', { textContent: 'Tap Add in the top-right corner to launch offline.' }),
          ]),
        ]),
        el('div', { className: 'modal-footer' }, [
          el('button', { type: 'button', className: 'btn btn-primary', textContent: 'Got It', onClick: close }),
        ]),
      ]),
    ]
  );

  modalRoot.appendChild(backdrop);
  refreshIcons(backdrop);
  document.addEventListener('keydown', onKey);
}

export async function triggerPWAInstall() {
  if (isStandalone) return false;
  if (deferredPrompt) {
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      isStandalone = true;
      deferredPrompt = null;
      notifyPWA();
      showToast('TASKFLOW NEXUS installed.', 'success');
      return true;
    }
    return false;
  }
  if (isIOS) {
    showIOSInstallInstructions();
    return false;
  }
  return false;
}

export function renderInstallBannerButton(slotEl) {
  if (!slotEl) return;
  const status = getPWAStatus();
  slotEl.innerHTML = '';

  if (status.isStandalone || (!status.isInstallable && !status.isIOS)) {
    slotEl.hidden = true;
    return;
  }

  slotEl.hidden = false;
  const btn = el(
    'button',
    {
      type: 'button',
      className: 'nav-item pwa-install-nav-btn',
      dataset: { tooltip: status.isIOS ? 'Install on iOS' : 'Install App' },
      onClick: () => triggerPWAInstall(),
    },
    [
      icon('download-cloud', 18, 'nav-icon'),
      el('span', {
        className: 'nav-label',
        textContent: status.isIOS ? 'Install on iOS' : 'Install App',
      }),
    ]
  );
  slotEl.appendChild(btn);
  refreshIcons(slotEl);
}

function renderOfflineIndicator() {
  const root = document.getElementById('offline-banner-root');
  if (!root) return;
  const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
  if (online) {
    root.innerHTML = '';
    return;
  }

  root.innerHTML = '';
  root.appendChild(
    el('div', { className: 'offline-pill', role: 'status' }, [
      el('span', { className: 'offline-dot', ariaHidden: 'true' }),
      el('span', { textContent: 'Offline Mode — Changes saved locally' }),
    ])
  );
}

export function initPWA() {
  isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;
  isIOS = /iphone|ipad|ipod/.test((window.navigator.userAgent || '').toLowerCase());

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    notifyPWA();
  });

  window.addEventListener('appinstalled', () => {
    isStandalone = true;
    deferredPrompt = null;
    notifyPWA();
    showToast('App installed to your device.', 'success');
  });

  window.addEventListener('online', () => {
    renderOfflineIndicator();
    notifyPWA();
    showToast('Back online.', 'info', 2400);
  });

  window.addEventListener('offline', () => {
    renderOfflineIndicator();
    notifyPWA();
  });

  renderOfflineIndicator();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then(() => {
        swRegistered = true;
        notifyPWA();
      })
      .catch((err) => {
        console.warn('Service worker registration skipped:', err);
      });
  }
}
