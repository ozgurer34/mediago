/* dialog.js — confirm() / prompt() yerine shadcn "AlertDialog" tarzı pencereler
 *
 *   if (await confirmDialog({ title: 'Silinsin mi?', description: '…', destructive: true })) { … }
 *   const ad = await promptDialog({ title: 'İşaret ekle', label: 'İsim' });   // iptalde null
 *
 * Tarayıcının yerleşik <dialog> elementini kullanır: odak hapsi, Esc ve "en üst
 * katman" davranışı hazır gelir (oynatıcının üstünde de görünür).
 */

let _seq = 0;

function _el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function _dialog(o) {
  return new Promise(resolve => {
    const id = `ui-dlg-${++_seq}`;
    const dlg = _el('dialog', 'ui-dialog');
    dlg.setAttribute('aria-labelledby', `${id}-t`);
    if (o.description) dlg.setAttribute('aria-describedby', `${id}-d`);
    if (o.input) dlg.setAttribute('role', 'dialog'); else dlg.setAttribute('role', 'alertdialog');

    const form = _el('form', 'ui-dialog-form');
    form.noValidate = true;

    const head = _el('div', 'ui-dialog-head');
    const h = _el('h2', 'ui-dialog-title', o.title); h.id = `${id}-t`;
    head.appendChild(h);
    if (o.description) {
      const d = _el('p', 'ui-dialog-desc', o.description); d.id = `${id}-d`;
      head.appendChild(d);
    }
    form.appendChild(head);

    let input = null;
    if (o.input) {
      const wrap = _el('div', 'ui-field');
      if (o.input.label) {
        const lb = _el('label', 'ui-label', o.input.label);
        lb.htmlFor = `${id}-i`;
        wrap.appendChild(lb);
      }
      input = _el('input', 'ui-input');
      input.id = `${id}-i`;
      input.type = 'text';
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.maxLength = o.input.maxLength ?? 120;
      input.placeholder = o.input.placeholder ?? '';
      input.value = o.input.defaultValue ?? '';
      wrap.appendChild(input);
      form.appendChild(wrap);
    }

    const foot = _el('div', 'ui-dialog-foot');
    const btnCancel = _el('button', 'ui-btn ui-btn-outline', o.cancelText ?? 'Vazgeç');
    btnCancel.type = 'button';
    const btnOk = _el('button', 'ui-btn ' + (o.destructive ? 'ui-btn-destructive' : 'ui-btn-primary'), o.confirmText ?? 'Tamam');
    btnOk.type = 'submit';
    foot.append(btnCancel, btnOk);
    form.appendChild(foot);
    dlg.appendChild(form);

    // Boş isim girilemesin
    if (input) {
      const sync = () => { btnOk.disabled = !input.value.trim(); };
      input.addEventListener('input', sync);
      sync();
    }

    let done = false;
    const finish = ok => {
      if (done) return;
      done = true;
      const value = input ? input.value.trim() : null;
      dlg.dataset.closing = '1';
      setTimeout(() => {
        try { dlg.close(); } catch (_) {}
        dlg.remove();
        resolve(ok ? (input ? value : true) : (input ? null : false));
      }, 120);
    };

    form.addEventListener('submit', e => { e.preventDefault(); if (!btnOk.disabled) finish(true); });
    btnCancel.addEventListener('click', () => finish(false));
    dlg.addEventListener('cancel', e => { e.preventDefault(); finish(false); });   // Esc

    // Sayfa kısayolları (1-9, W, boşluk, Esc…) diyalog açıkken çalışmasın
    dlg.addEventListener('keydown', e => e.stopPropagation());

    // Tam ekrandaki oynatıcının içinde de görünebilsin
    (document.fullscreenElement || document.body).appendChild(dlg);
    dlg.showModal();

    setTimeout(() => {
      if (input)            { input.focus(); input.select(); }
      else if (o.destructive) btnCancel.focus();   // yıkıcı işlemde varsayılan odak "Vazgeç"
      else                    btnOk.focus();
    }, 30);
  });
}

export function confirmDialog(opts = {}) {
  return _dialog({ confirmText: 'Onayla', ...opts });
}

export function promptDialog(opts = {}) {
  const { label, placeholder, defaultValue, maxLength, ...rest } = opts;
  return _dialog({ confirmText: 'Tamam', ...rest, input: { label, placeholder, defaultValue, maxLength } });
}
