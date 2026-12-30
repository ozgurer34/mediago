/* prefs.js — Bu tarayıcıya özel tercihler (localStorage)
 *
 *  Karşılama sayfası: açılışta gösterilsin mi? (varsayılan: evet)
 *  Değişince 'prefs:welcome' olayı yayınlanır; karşılama sayfasındaki kutu ve Ayarlar anahtarı senkron kalır.
 *  config.json'a yazılmaz: her config kaydı önbelleği silip yeniden taramayı tetikler.
 */

const KEY = 'mediago.welcome';

export function welcomeEnabled() {
  try { return localStorage.getItem(KEY) !== '0'; } catch (_) { return true; }
}

export function setWelcomeEnabled(on) {
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (_) {}
  document.dispatchEvent(new CustomEvent('prefs:welcome', { detail: on }));
}
