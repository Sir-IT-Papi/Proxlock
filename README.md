# ProxLock

Unofficial proximity voice chat for Deadlock, including public Street Brawl. You hear players who also have ProxLock, louder when they are close to you on your minimap.

This is a proof of concept to show why Deadlock should have proximity chat. If Valve adds it, this project will be archived.

Status: test version. It passes simulated matches, but not every part has been confirmed in real ones.

## Install

1. Open the ProxLock page and click **Download mod**. The page writes its own address into the file.
2. Put `pak90_dir.vpk` in `Deadlock/game/citadel/addons`.
3. If you have never used mods, open "First time using mods?" on the page. It adds the needed lines to your own `gameinfo.gi`, without uploading it.
4. In the Hideout, press Escape and click **Open voice page**. Check that the code matches, click the link button, and allow the microphone.

After that it joins and leaves by itself. The same file works on Windows and on Linux with Proton.

## What it does

- Voice depends only on distance on your minimap: full volume next to someone, then a fade to 5% at the edge of your range. If someone goes out of sight or leaves the range, you hear them for 2 more seconds.
- Everyone hears everyone before the match, in each buying phase, and for 15 seconds after the match.
- The match ends when a Street Brawl team reaches 3, or at the end screen in other modes. Then the microphone and all voice connections close.
- If Deadlock closes, voice stops after 15 seconds and the page shuts down after 2 minutes.

## How it works

- `mod/` reads only what Deadlock's interface already shows you. It does not read game memory or inject code.
- The room code is made from the Steam account numbers and heroes in the match. The numbers are public IDs that stay on your PC. If they can't all be read, for example with bots, it uses the heroes alone. Names can't be used, because Deadlock shows Steam nicknames.
- Each hero in the match has one seat. Others are refused. The page shows whether a player's name matches the one in your game.
- `src/` is the voice page. Players find each other and talk through public MQTT relays.
- Messages are signed, and voice can only be decoded by seat holders, who are always shown on the page.
- Deadlock doesn't say whose icon is whose. Players share only their own speed, and `src/match.js` compares it with the icons you can see. Positions are never sent to other players.

## Good to know

- Other players can't see your IP address. The free public relays that carry the voice can, like any website you visit.
- The relays are meant for light use, so they can be slow or unavailable.
- Valve has not published rules for interface mods. Use at your own risk.

## Development

```
npm install
npm run build
npm test
```

`src/version.js` and `VERSION` in `mod/proxlock.js` must match. You need Node 22, Python 3 and Chrome. Themes are listed in both `mod/proxlock.js` and `docs/index.html`. The published page is the `docs` folder. Third-party licences are in `docs/LICENSES.txt`. Hero artwork belongs to Valve and is loaded from deadlock-api.com, not stored here.

## Temporary test page

`docs/test.html` lets a device join a room without Deadlock. Before sharing ProxLock widely, delete `docs/test.html`, `docs/test.js`, `docs/test.js.LEGAL.txt`, `src/test.js` and `test/manual.mjs`, the `src/test.js` line in `build.sh`, the `allowTest` option in `docs/index.html`, and `p.test` in `src/voice.js` and `src/room.js`.

ProxLock is not made or approved by Valve.
