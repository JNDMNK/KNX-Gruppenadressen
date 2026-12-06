// Setzt das Theme vor dem ersten Rendern, damit kein Aufblitzen entsteht.
(function () {
  try {
    var t = localStorage.getItem('gap-theme');
    if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
  } catch {
    /* ignore */
  }
})();
