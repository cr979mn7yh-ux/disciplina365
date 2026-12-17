export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// localStorage sin excepciones: si está lleno o bloqueado, la app sigue funcionando.
export function lsGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
export function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } }

export function toast(msg, ms = 2600) {
  const el = document.createElement('div');
  el.className = 'toast'; el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), ms);
}

export function formData(form) {
  const fd = new FormData(form);
  const out = {};
  for (const [k, v] of fd.entries()) {
    if (out[k] !== undefined) out[k] = [].concat(out[k], v); else out[k] = v;
  }
  return out;
}

export const STATUS_LABEL = { cumplido: 'Cumplido', parcial: 'Parcial', incumplido: 'Incumplido', justificado: 'Impedimento', pendiente: 'Pendiente de verificación' };
export const STATUS_CLASS = { cumplido: 'ok', parcial: '', incumplido: 'bad', justificado: '', pendiente: 'pend' };
export const SOURCE_LABEL = { declarado: 'Declarado', evidencia: 'Con evidencia', integracion: 'Verificado por integración' };

export function pill(status) { return `<span class="pill ${STATUS_CLASS[status] || ''}">${STATUS_LABEL[status] || esc(status)}</span>`; }
export function srcPill(src) { return src ? `<span class="pill">${SOURCE_LABEL[src]}</span>` : ''; }

// En el iPhone, una app web instalada en la pantalla de inicio no descarga archivos: se usa la hoja
// de compartir (Calendario, Archivos, Correo…). En el resto de dispositivos, descarga normal.
export const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export function download(name, content, type = 'application/json') {
  const blob = new Blob([content], { type });
  if (isIOS() && typeof File === 'function' && navigator.canShare) {
    const file = new File([blob], name, { type });
    if (navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: name }).catch(err => {
        if (err?.name !== 'AbortError') openBlob(blob);
      });
      return 'share';
    }
  }
  if (isIOS()) { openBlob(blob); return 'open'; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return 'download';
}
function openBlob(blob) {
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank');
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function readFile(file) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsText(file); });
}

export const ICONS = {
  hoy: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>',
  dios: '<svg viewBox="0 0 24 24"><path d="M12 3v18M6 9h12"/></svg>',
  progreso: '<svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  informes: '<svg viewBox="0 0 24 24"><path d="M6 3h9l4 4v14H6z"/><path d="M9 12h7M9 16h7M9 8h4"/></svg>',
  mentor: '<svg viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4z"/></svg>',
  telefono: '<svg viewBox="0 0 24 24"><rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/></svg>',
  ajustes: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/></svg>',
};
