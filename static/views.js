/* views.js — Kütüphane / karşılama görünümü geçişi (bağımlılıksız)
 * data-view: "library" | "welcome"
 */
const main = () => document.getElementById('main');

export function showWelcome() { main().dataset.view = 'welcome'; }
export function showLibrary() { main().dataset.view = 'library'; }
