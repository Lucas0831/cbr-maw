// 首帧前定主题，避免浅色闪白。
// 必须作为外部脚本加载：打包后的 CSP 只允许 'self'，不允许内联脚本。
(() => {
  try {
    let saved = null;
    const rawPrefs = localStorage.getItem('cbr_ui_prefs_v1');
    if (rawPrefs) {
      const parsed = JSON.parse(rawPrefs);
      if (parsed?.state?.theme === 'dark' || parsed?.state?.theme === 'light') {
        saved = parsed.state.theme;
      }
    }
    if (!saved) {
      saved = localStorage.getItem('cbr_theme');
    }
    const dark = saved ? saved === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  } catch {
    document.documentElement.dataset.theme = 'dark';
  }
})();
