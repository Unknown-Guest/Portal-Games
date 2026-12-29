// Keeps the installed app up to date from its GitHub releases. New versions download by themselves and
// are installed when the app closes, so a running server is never interrupted.
function updater({ app, autoUpdater, onChange = () => {} }) {
  let status = '', ready = '';
  const say = (text) => { status = text; onChange(); };
  const check = async () => {
    if (!autoUpdater || ready) return;
    try { await autoUpdater.checkForUpdates(); } catch { say('Could not check'); }
  };
  if (autoUpdater) {
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.on('checking-for-update', () => say('Checking'));
    autoUpdater.on('update-not-available', () => say('Up to date'));
    autoUpdater.on('update-available', (i) => say(`Downloading ${i.version}`));
    autoUpdater.on('update-downloaded', (i) => { ready = i.version; say(`${i.version} ready`); });
    autoUpdater.on('error', () => say('Could not check'));
    setTimeout(check, 10000).unref?.();
    setInterval(check, 6 * 3600000).unref?.();
  }
  return { check, get: () => ({ version: app.getVersion(), status, ready }) };
}
module.exports = { updater };
