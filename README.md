# Portal Games

One library for the games on your Windows PC. It finds installed games, starts them through their own
launchers, and counts how long you play them. It can open or close other programs with a game, remind you
to take a break, pick a game for you and fill the screen for a controller.

**Download:** [PortalGamesSetup.exe](https://github.com/Unknown-Guest/Portal-Games/releases/latest/download/PortalGamesSetup.exe)

## What it reads

- Steam, Epic, GOG, Ubisoft, EA, Battle.net, Xbox, Rockstar, Riot, Amazon and Minecraft installs, from the
  files and Windows entries those launchers keep on the PC.
- The list of running programs, to count playtime.

It never asks for a password, never signs in to a store, never changes a game or launcher file, and never
injects anything into a game. Copy protection and anti-cheat are left alone.

Library and playtime stay in a file on the PC. The only downloads are app updates from this repository and,
unless switched off in Settings, each Epic cover once from Epic's servers. No game artwork is part of the
app or this repository.

Portal Games is not made, endorsed by or affiliated with any game store or publisher. All names belong to
their owners.

## Development

    npm ci
    npm test
    npm start

Every push to `main` is tested, built into an installer on Windows and published as a release.
