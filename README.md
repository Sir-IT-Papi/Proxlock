# ProxLock

Unofficial proximity voice chat for Deadlock, including public Street Brawl. You hear players who also have ProxLock, louder when they are close to you on your minimap.

Status: first test version. It passes a simulated two-player test but is not yet confirmed in real matches.

## Install

1. Open the ProxLock page and click **Download mod**. The page writes its own address into the file.
2. Put `pak90_dir.vpk` in `Deadlock/game/citadel/addons`.
3. If you have never used mods, add the three `gameinfo.gi` lines shown on the page.
4. In the Hideout, press Escape, click **Open voice page**, and allow the microphone.

Leave the page open. You join and leave match rooms automatically. The same file works on Windows and on Linux with Proton.

## How it works

- `mod/` reads only what Deadlock's interface already shows you. It does not read game memory or inject code.
- The room code is made from the player names, plus the match ID when it is readable.
- `src/` is the voice page. Voice goes directly between players over WebRTC. Public MQTT relays help them connect.
- An enemy who is hidden on your minimap is silent. Positions are never sent to other players.
- Deadlock doesn't say whose icon is whose. Players share only their own speed, and `src/match.js` compares it with the icons you can see.

## Known limits

- Players in a room may be able to see each other's IP addresses.
- Anyone who knows every player name in a match could work out its room code.
- Some home networks block direct connections.
- Valve has not published rules for interface mods. Use at your own risk.

## Development

```
npm install
npm run build
npm test
```

You need Node 22, Python 3 and Chrome. The published page is the `docs` folder. Third-party licences are in `docs/LICENSES.txt`.

ProxLock is not made or approved by Valve.
