// Made-up launcher folders and games, for tests. No real game or artwork is involved.
const fs = require('fs');
const path = require('path');

const put = (file, text = 'x') => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); return file; };

function fake(root) {
  const steamDir = path.join(root, 'Steam'), programData = path.join(root, 'ProgramData'), appData = path.join(root, 'AppData');
  const games = path.join(root, 'Games');
  const manifest = (id, name, flags = 4) => put(path.join(steamDir, 'steamapps', `appmanifest_${id}.acf`), `"AppState" { "appid" "${id}" "name" "${name}" "installdir" "${name}" "StateFlags" "${flags}" }`);
  manifest(10, 'Neon Drift'); manifest(20, 'Hollow Signal'); manifest(30, 'Paper Kingdoms');
  manifest(40, 'Still Downloading', 1026); manifest(228980, 'Steamworks Common Redistributables');
  put(path.join(steamDir, 'steamapps', 'libraryfolders.vdf'), '"libraryfolders" { "0" { "path" "' + steamDir.replace(/\\/g, '\\\\') + '" } }');
  put(path.join(steamDir, 'userdata', '1', 'config', 'localconfig.vdf'), '"UserLocalConfigStore" { "Software" { "Valve" { "Steam" { "apps" { "10" { "Playtime" "90" "LastPlayed" "1700000000" } "20" { "Playtime" "640" "LastPlayed" "1690000000" } } } } } }');

  const manifests = path.join(programData, 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
  fs.mkdirSync(path.join(games, 'Quartz'), { recursive: true });
  put(path.join(manifests, 'a.item'), JSON.stringify({ AppName: 'Quartz', DisplayName: 'Quartz Harbour', InstallLocation: path.join(games, 'Quartz'), CatalogNamespace: 'ns', CatalogItemId: 'item1', AppCategories: ['games'] }));
  put(path.join(manifests, 'b.item'), JSON.stringify({ AppName: 'QuartzDLC', MainGameAppName: 'Quartz', DisplayName: 'Extra', InstallLocation: path.join(games, 'Quartz') }));
  put(path.join(programData, 'Epic', 'EpicGamesLauncher', 'Data', 'Catalog', 'catcache.bin'), Buffer.from(JSON.stringify([{ id: 'item1', keyImages: [{ type: 'DieselGameBoxTall', url: 'https://cdn1.epicgames.com/sample/tall.png' }] }])).toString('base64'));

  const folder = (name, exe = `${name}.exe`) => { const dir = path.join(games, name); put(path.join(dir, exe), 'game'); return dir; };
  const keep = folder('Old Keep'), ubi = folder('Tide Runner'), ea = folder('Apex Orbit'), bz = folder('Frost Arena'), rs = folder('City Nights'), riot = folder('Spike Squad'), amz = folder('Lantern');
  const xbox = path.join(games, 'Sky');
  put(path.join(xbox, 'MicrosoftGame.config'), '<Game><ShellVisuals DefaultDisplayName="Sky Atlas"/></Game>');
  fs.mkdirSync(path.join(appData, '.minecraft', 'versions'), { recursive: true });
  const system = {
    installed: [
      { key: '{ea-game}', name: 'Apex Orbit', publisher: 'Electronic Arts', location: ea, icon: path.join(ea, 'Apex Orbit.exe') + ',0' },
      { key: 'Blizzard Game', name: 'Frost Arena', publisher: 'Blizzard Entertainment', location: bz },
      { key: '{rs}', name: 'City Nights', publisher: 'Rockstar Games', location: rs },
      { key: 'Riot Game sample.live', name: 'Spike Squad', publisher: 'Riot Games, Inc', location: riot, uninstall: '"C:\\Riot\\RiotClientServices.exe" --uninstall-product=sample --uninstall-patchline=live' },
      { key: 'AmazonGames/Lantern', name: 'Lantern', location: amz, uninstall: '"C:\\a\\Amazon Game Remover.exe" -m Game -p amzn1.abc' },
      { key: 'Uplay Install 5', name: 'Tide Runner', publisher: 'Ubisoft', location: ubi },
    ],
    gog: [{ id: '77', name: 'Old Keep', path: keep, exe: path.join(keep, 'Old Keep.exe') }],
    ubisoft: [{ id: '5', dir: ubi }],
    startApps: [
      { name: 'Sky Atlas', id: 'Studio.Sky_abc!Game' }, { name: 'Minecraft Launcher', id: 'Microsoft.4297127D64EC6_abc!Minecraft' },
      { name: 'Minecraft for Windows', id: 'Microsoft.MinecraftUWP_8wekyb3d8bbwe!App' },
    ],
    packages: [{ name: 'Studio.Sky', family: 'Studio.Sky_abc', location: xbox }],
  };
  return { steamDir, programData, appData, drives: [], system };
}
module.exports = { fake, put };
