// fallow-ignore-file unused-file
/*
 * The look at first paint. A classic script of the page's <head> (the CSP forbids inline scripts), loaded before the stylesheet: it reads the
 * device's look synchronously and sets <html data-theme>, <meta name="color-scheme"> and <meta name="theme-color"> before anything paints, so a
 * start or a reload never shows a frame of the other theme.
 *
 * The look is the shell's value in the Electron window (window.onartShell.look, answered from the shell's memory by the preload) and
 * localStorage "onart.look" in a browser. What it does with them is src/shared/lib/device-look.ts `lookAttributes`; a test holds the two to
 * each other, so a change is made in both. A device that has not chosen reads as the system in both (the module writes its first look later).
 */
(function () {
  var look = { language: 'system', theme: 'system' };
  var dark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  try {
    var shell = window.onartShell && window.onartShell.look;
    if (shell && shell.look) {
      look = shell.look;
      dark = shell.dark === true;
    } else {
      var kept = JSON.parse(window.localStorage.getItem('onart.look') || 'null');
      if (kept && (kept.theme === 'dark' || kept.theme === 'light' || kept.theme === 'system')) {
        look = kept;
      }
    }
  } catch (e) {
    // a storage that refuses or a text that is not a look: the system's theme
  }
  var theme = look.theme === 'dark' || look.theme === 'light' ? look.theme : undefined;
  var root = document.documentElement;
  if (theme) root.setAttribute('data-theme', theme);
  var scheme = document.querySelector('meta[name="color-scheme"]');
  var colour = document.querySelector('meta[name="theme-color"]');
  var bar = { dark: '#181818', light: '#eeeeee' };
  if (scheme) scheme.setAttribute('content', theme || 'dark light');
  if (colour) colour.setAttribute('content', bar[theme || (dark ? 'dark' : 'light')]);
})();
