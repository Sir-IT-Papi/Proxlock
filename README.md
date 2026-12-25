# ProxLock

**Proximity voice chat for Deadlock.** The closer you are to someone, the louder you hear them, enemies included.

It works in public Street Brawl, between players who have ProxLock. There is no account to create and no program to install: just one mod file and a browser page.

### [Open the ProxLock page and download the mod](https://sir-it-papi.github.io/Proxlock/)

> **The goal:** ProxLock is a fan-made proof of concept. It exists to show how fun proximity chat is in Street Brawl, and to encourage Valve to add it officially. If that happens, this project will be archived.

## How proximity works

![You hear players at full volume next to you, fading to 5% at the edge of your range, and not at all outside it](images/proximity.svg)

ProxLock uses the distance between you and the other player on **your own minimap**.

| Distance (share of the minimap's width) | What you hear |
|---|---|
| Up to 3% | 100% |
| 4% | 78% |
| 5% | 54% |
| 6% | 35% |
| 7% | 19% |
| 9 to 10% | 5% |
| More than 10% | Nothing |

These are the default settings.

- **Not on your minimap means no voice.** You can only hear an enemy that your minimap shows.
- **Short hold.** If someone goes out of sight, you hear them for 2 more seconds at the last volume, so voices don't cut off in the middle of a word. Someone who walks out of range stays faint for 2 seconds.
- **Teammates too.** They follow the same rule while you are alive, or you can switch them off in the settings.

**Sometimes everyone hears everyone**, at any distance:

- before the match starts
- in each buying phase
- for 15 seconds after the match

## Ghost chat

Dead players get their own voice chat, with both teams in it.

| | Dead players | Living teammates | Living enemies |
|---|---|---|---|
| **You are alive** | Silent | By distance | By distance |
| **You are dead** | 100% | 50%, anywhere on the map | Silent |

- **Last words:** after a death, players who were near each other still hear each other for 2 seconds.
- **Your team's volume while you are dead** can be changed to 100% or off with "Hear whole friendly team" in the settings.
- When you respawn, distance takes over again.

## What a match is like

1. You load into a match. ProxLock finds the other players who have it and connects by itself.
2. During the buying phase, everyone can talk.
3. When the round starts, distance takes over. You hear enemies as they come close.
4. If you die, you join ghost chat until you respawn.
5. Hold Tab to see who is connected.
6. After the match you have 15 seconds to say good game. Then your microphone and the voice connection close.

You can mute yourself or leave voice at any time, in the game or on the page. In the game, press Escape and click **ProxLock**. The settings there explain themselves when you point at them, and include 12 color themes.

**Don't want it in a match?** Press Escape, click **ProxLock**, then **Turn off ProxLock**. It leaves voice, hides everything, and stays off until you turn it back on. It reminds you once when Deadlock starts, and you can switch that reminder off too.

## Install

1. Open the [ProxLock page](https://sir-it-papi.github.io/Proxlock/) and click **Download mod**.
2. Put `pak90_dir.vpk` in `Deadlock/game/citadel/addons`.
3. If you have never used mods, open **First time using mods?** on the page. It prepares the one game file that needs a change, without uploading it.
4. Start Deadlock. In the Hideout, press Escape and click **Open voice page**. If you don't see it, click the **ProxLock** button first.
5. Check that the code on the page matches the game, link them, and allow the microphone.

You only link and allow the microphone once. After that, keep the voice page open while you play, and it joins and leaves by itself. The same file works on Windows, and on Linux with Proton.

**Headphones are recommended**, so your microphone doesn't pick up other players.

## How it works

```mermaid
flowchart LR
  A["Your game<br>with the mod"] -->|"distance and heroes"| B["Your voice page"]
  M["Your microphone"] --> B
  B <-->|"encrypted voice"| R["Public relays"]
  R <-->|"encrypted voice"| C["Other players'<br>voice pages"]
```

- **The mod** reads only what Deadlock's interface already shows you. It does not read game memory or inject code.
- **The voice page** handles the microphone and the sound, because a mod can't use the microphone.
- **The room** is worked out from the players and heroes in your match, so everyone in the same match finds the same room. Steam account numbers are used for this on your PC and are not sent.
- **The relays** are free public servers that pass on the encrypted voice.

## Privacy

- Other players can't see your IP address. The relays can, like any website you visit.
- Voice is encrypted. Only the players shown on your voice page can decode it.
- Players in your room see your name and hero. Your position on the map is never sent to them. The page shares how fast you are moving instead, to work out which minimap icon is yours.
- ProxLock does not record voice.
- The page can show about how many people are using ProxLock. For that, each page sends one random number a minute while Deadlock is running, and nothing about you or your match.

## Before you try it

- **This is an early test version.** Expect bugs. So far it has been tried by only a few people.
- **Use it at your own risk.** ProxLock is not made or approved by Valve, and Valve has not published rules for interface mods.
- The relays are free and meant for light use, so voice can sometimes be slow or drop out.
- A Deadlock update can switch mods off. If ProxLock disappears, repeat the "First time using mods?" steps.

## Feedback

Clips and bug reports are welcome. For a bug, open **Dev** on the voice page, click **Copy details**, and describe what happened. If you want proximity chat in Deadlock, tell Valve on the official Deadlock forum.

## Development

```
npm install
npm run build
npm test
```

`src/version.js` and `VERSION` in `mod/proxlock.js` must match. `STILL_WORKS` lists older mods that can still use the page. You need Node 22, Python 3 and Chrome. Themes are listed in both `mod/proxlock.js` and `docs/index.html`. The published page is the `docs` folder. Third-party licences are in `docs/LICENSES.txt`. Hero artwork belongs to Valve and is loaded from deadlock-api.com or from your own game, not stored here. The character in `docs/fun.gif` belongs to Valve too.

ProxLock is not made or approved by Valve.
