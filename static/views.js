/* views.js — Ana sayfa / klasör görünümü geçişi (bağımlılıksız)
 * data-view: "home" | "view";  data-page: açık sayfanın türü (dock vurgusu için)
 */
const main = () => document.getElementById('main');

export function showHome()       { main().dataset.view = 'home'; main().dataset.page = ''; }
export function showView(page = '') { main().dataset.view = 'view'; main().dataset.page = page; }
export function isHome()         { return main().dataset.view !== 'view'; }
