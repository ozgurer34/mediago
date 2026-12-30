/* state.js — Uygulama genelinde paylaşılan durum */
 
export const state = {
  // ── Klasör navigasyonu ──────────────────────────────────────────────
  tree:        [],    // Tüm klasör ağacı
  unavailable: [],    // Erişilemeyen izlenen klasörler (disk bağlı değil vb.)
  loaded:      false, // Ağaç en az bir kez yüklendi mi?
  currentNode: null,  // Şu an görüntülenen klasör
  navStack:    [],    // Breadcrumb yığını
 
  // ── Player ──────────────────────────────────────────────────────────
  player: {
    list:      [],    // Açık olan medya listesi
    index:     0,     // Şu an oynatılan index
    isOpen:    false, // Overlay görünür mü?
    markers:   [],    // Şu anki video için marker listesi
    saveTimer: null,  // Pozisyon kaydetme debounce timer'ı
  },
};
 
