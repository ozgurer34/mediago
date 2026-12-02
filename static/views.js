/* views.js — Ana sayfa / klasör görünümü geçişi (bağımlılıksız) */
const main = () => document.getElementById('main');

export function showHome() { main().dataset.view = 'home'; }
export function showView() { main().dataset.view = 'view'; }
export function isHome()   { return main().dataset.view !== 'view'; }
