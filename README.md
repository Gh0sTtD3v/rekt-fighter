# Rekt Fighter

*i didnt hear no bell*

A Pepe and crypto themed street fighter for [Oncyber](https://www.oncyber.com),
made with three.js. Every shape and
sound in it is made in code; the surface maps and the night sky that lights it
are CC0 scans and a photo from Poly Haven (`public/look`).

```sh
npm install
npx oncyber dev       # play it alone, on a local port
npm test              # the rules, the table and bouts between people, without a browser
npx oncyber check     # build it and check it in a real browser
npx oncyber publish   # build, check, upload; prints the link
```

| Action | Keyboard | Phone | Gamepad |
| --- | --- | --- | --- |
| Move, hold away to block | A D | stick | left stick |
| Jump / crouch | W or Space / S | Jump, stick down | A, stick down |
| Jab (crouching: uppercut) | J or E | Hit | X |
| Kick (crouching: sweep) | K | Kick | Y |
| Throw | L | Throw | right bumper |
| To the moon (full hype) | I or U | Moon | right trigger |

| Combo | Press, as each blow lands |
| --- | --- |
| Pump it * | jab, jab, jab |
| Dump it | jab, jab, kick |
| Triple top | kick, kick, kick |
| Rug pull | jab, kick, crouching kick |
| Buy the dip * | kick, jab, crouching jab |
| Dead cat bounce * | jab, jab, crouching jab |
| Flash crash | kick, kick, crouching kick |
| Short squeeze | kick, jab, jab |
| Bull run | jab, kick, jab, kick |
| Liquidated | jab, kick, jab, jab, kick |

\* launches: with full hype, follow it with the super.

You always fight as your own Oncyber avatar; without one, Pepe steps in. The
four frogs and the Bear are the rivals, each with a fighting style of their own.

Get knocked out with full hype and you get back up, once.

| File | What it holds |
| --- | --- |
| `src/round.js` | The rules: moves, damage, rounds, the CPU, snapshots |
| `src/styles.js` | How each rival likes to fight, as numbers |
| `src/table.js` | Where people find a fight: who is waiting, the countdown, who dropped |
| `src/feed.js` | What spectators are sent, and the replay they watch |
| `src/match.js` | Who runs a bout between people, dropping, taking over |
| `src/fighters.js` | The five fighters, and the poses everyone uses |
| `src/avatarFighter.js` | The visitor's own avatar as a fighter |
| `src/world.js`, `src/effects.js` | The Pit; projectiles, coins and sparks |
| `src/ui.html`, `src/ui.css`, `src/ui.js` | The interface |
| `src/sound.js` | Every sound |
| `src/game.js`, `src/host.js` | The game's screens; its connection to the page |
