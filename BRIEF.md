# Brief: Rekt Fighter

## Game

A one against one street fighter in a city that trades all night. Every
visitor fights as their own Oncyber avatar, gloves on; there is no fighter to
pick. Alone their rivals are four frogs and a bear, each made in code: Pepe
(the OG, good at everything), Diamond Hands (slow and heavy), Rug Puller (fast
and fragile), Moonboy (floats) and The Bear. An avatar is exactly as strong as
Pepe, whoever wears it. Every fighter has a jab, a kick, a sweep, an
uppercut, a jumping attack, a projectile (green and red candles, diamonds, a
sliding rug, a rocket) and a super, To the moon, that needs a full hype meter.
Holding away blocks; sweeps go under a standing guard, jumping attacks go over
a crouching one. "format" is "world": the plaza is one place for everyone at
the game's link, and that is what lets people who came separately fight.

Blows that land chain into the next press. Ten strings are combos with their
own moves, a finisher and a name the announcer calls: jab, jab, jab is Pump it;
jab, jab, kick is Dump it; kick, kick, kick is Triple top; jab, kick, crouching
kick is Rug pull; kick, jab, uppercut is Buy the dip; jab, jab, uppercut is
Dead cat bounce; kick, kick, crouching kick is Flash crash; kick, jab, jab is
Short squeeze; jab, kick, jab, kick is Bull run; and jab, kick, jab, jab, kick
is Liquidated. Pump it, Buy the dip and Dead cat bounce launch, and the super
can follow them into the air. Each
blow in a row does less, every string ends in a knockdown, and a blocked one
leaves its finisher open to punish. The CPU knows them too, more often the
better it is.

The tagline is a rule: a fighter knocked out while their hype is full gets
back up once per bout with a little health. They didnt hear no bell. So a full
meter is a choice: spend it on the super, or keep it as a second life.

Alone, the reason to play again is the streak: each win brings the next rival,
who is better than the last, with The Bear every fourth fight. One loss ends it.
Every rival also has a style of their own (`src/styles.js`), named on the
fight card: Pepe is the all-rounder; Diamond Hands is the wall, who blocks,
punishes a miss and holds full hype for the bell; Rug Puller is the trickster,
in and out and always at your feet; Moonboy is the high flyer, with rockets
from afar and kicks out of the air; The Bear is the brawler, who hardly blocks
and does not stop swinging. The streak sets how well they do it.

## Players

Everyone at the link walks one plaza and sees the others as their avatars. One
to eight are in a bout, one fighter a side at a time, and several bouts can be
on at once. Alone, a visitor fights the CPU.

Find a match sits the visitor at a table (the runtime's matchmaker,
`src/table.js`). The first to sit starts a fifteen second countdown; everyone
else on the plaza sees who is waiting and can join with one press; the first to
sit can start as soon as somebody is in. If nobody comes, the CPU takes the
bet. "Run it back" after a bout sits both down again and starts as soon as
everyone from the last bout is back.

Anyone who is not fighting can be a spectator. While a fight between people is
on, the plaza says who is in it with a Watch button, and the fight card has it
as a third choice. A spectator sees the bout from ringside about a second
behind, with the fighters' own avatars, names, health and rounds, has nothing to
press but the way out (or another fight, when more are on), and gets the result
at the end. They hold no seat, cannot touch the bout, and report no result. Solo
streaks are not shown to others. The room lets a table show everyone one line of
256 characters about four times a second, so a line is where the bout stood and
what both fighters held in the third of a second after it, and the spectator's
browser plays that out (`src/feed.js`). Only a table that is not parallel may
show anything, so there are three rings, one fight in each.

One player's browser runs the bout and sends it as snapshots on the table's
channel; the others send what they hold (`src/match.js`). When it ends the
host closes the table with the score.

## Formats

-   1 player: Win streak (best of three against the CPU, harder each win), or
    Find a match with whoever else is on the plaza.
-   2 players: Find a match gives a duel (best of three against each other), or
    Win streak.
-   3 players: Find a match gives a relay (two corners, one fighter each at a
    time; the loser's next in line steps in, the winner stays on; the smaller
    corner's fighters come round again), or Win streak.
-   4 players: the same relay, or Win streak.
-   5 to 8 players: the same relay, or Win streak.
-   Late, dropped and extra players: someone who arrives while a fight is on
    can watch it, or start another beside it. The CPU plays for a player
    who has dropped, left or hidden their tab, and gives the fighter back if
    they return. If they were running the bout another player carries it on. A
    fight seats eight; a ninth gets the next ring, and with all three taken a
    visitor is told so and fights the CPU.

## Arrival

A visitor from the lobby stands in the middle of the plaza in the lobby's last
view (the locomotion kit's arrival helper), crouched, and stands up when the
page reveals the game. They can walk, run, jump and look around: the stage and
its crowd ahead, a golden statue behind. Starting is a choice: the Fight
button, or J or E (Hit on a phone, X on a gamepad), opens the fight card, where
they choose between Find a match and Win streak. A direct visit sees a title card first, then
the same plaza. Leaving a bout, and the result, return to the plaza where the
visitor stood. game.json says "arrival" is walkable.

## Devices

Desktop, phone and gamepad. On the plaza: W A S D, Up and Down, the touch
stick, the left stick or the d-pad to walk; Left and Right turn; Shift, Run or
the left trigger to run; Space, Jump or A to jump; drag or the right stick to
look. In a bout: left and right move (away blocks), up or jump jumps, down
crouches; jab is J or E, Hit, X; kick is K, Kick, Y; throw is L, Throw, the
right bumper; the super is I or U, Moon, the right trigger. On the fight card
up and down choose the way to play, jab confirms and
Backspace or B goes back. On the plaza K or Y joins whoever is waiting, or
starts early, and Backspace or B leaves the table. Every button is an ordinary button too. A phone shows
only the touch buttons the screen it is on uses.

## Interface

Drawn from the Pit, in `src/ui.html`, `src/ui.css` and `src/ui.js`. The palette
is the plaza's dark green, the chart's green for up and red for down, the
coins' gold for what can be pressed or was won, and a chalk white for words.
Everything is drawn physically: scanned leather, jersey, denim, metal, asphalt
and concrete, lit by a photographed night in Shanghai and by the arena's own
neon. The ground is wet and mirrors the signs, the fighters throw shadows, the
city sinks into haze. Edges are smoothed over time, quick moves blur, and the
crowd is out of focus during a bout. A phone leaves out the mirrored rays,
corner shading and soft focus; a computer that
falls behind first draws at every second, third or fourth refresh of a fast
screen (60 steady frames beat 100 uneven ones, `src/pacing.js`), then gives up
pixels, then the same three (`src/pipeline.js`,
`src/materials.js`). A visitor who asked for less motion gets no motion blur.

Blows, blocks, supers and projectiles throw sparks, embers, smoke, flames and
shockwaves from one particle system (`src/particles.js`), and solid coins. A
phone gets about half of them; a visitor who asked for less motion gets half,
and much dimmer flashes.

The typeface is Bangers. The icon is the frog's face, in each fighter's own
colours, with the bear's for the bear and a boxer's for an avatar. Everything is cut at the slant of a
price going up.

The title stamps itself on, a word at a time, and the line about the bell lands
under it. Buttons slide into their hard shadow. A health bar loses its piece in
white first, the corner shakes with the blow, the face trembles when it is
nearly over, and full hype runs with colour. The announcer lands across the
middle: LFG, Rekt, To the moon, I didnt hear no bell. Combos count as leverage. The fight card lists the ten strings in the keys or
buttons the visitor has.

## Kits

The avatar kit draws the visitor and everyone else on the plaza as their
Oncyber avatars, with name tags and the arrival pose, on the lobby's own
animations. A visitor with no avatar walks as Pepe. The locomotion kit does the
walking, the camera and the arrival. The interface kit's motion helpers
(`@oncyber/game-ui/juice`) move the interface and its shelf gives the typeface.
In a bout the game borrows the loaded avatar of everyone who fights and bends its bones into the fighters' poses
(`src/avatarFighter.js`, the kit's `manual`); it is given back before the plaza
is shown. Pepe stands in for an avatar that is missing or still loading. The
five others are the game's own.

## Sound and pausing

All sound is synthesised and goes through the SDK's one output: the plaza's
murmur, a beat under a bout that opens up as somebody runs low, and blows,
blocks, throws, the crowd and the bell. The page owns volume and mute. One
pause path (sessionPausing): alone, a hidden tab, the page's menu and typing
suspend the game. A bout other people are in never pauses: a hidden member's
fighter goes to the CPU and they ask for it back when shown.

## Leaving and results

A finished bout shows its result, then the plaza, or the next bout. A bout left
early reports nothing. Every way to the lobby goes through the departure: the
visitor stands on the plaza in third person, the interface is hidden and the
world fades to black around them. One finished bout reports exactly one result:
two sides, rounds won (knockouts in a relay) as the score. Someone who only
watched reports nothing.

## Saved data

One key, `best` (each visitor's own): their longest win streak against the CPU,
as `{ "streak": 3 }`. Read once when the game is entered, written when a streak
beats it, never before it was read. The streak in progress is not saved.

## Inspect

`screen`, `position` and `arrival` (the standard three), and `phase` (idle,
wait, intro, fight, ko or over), `format` (solo, duel or relay), `role` (solo, authority, guest or spectator), `fights` (how many can be watched), `table` (gathering while the visitor waits
for a fight, waiting while someone else does), `choice` (what the fight
card is on), `frog` and `rival` (which fighters, by id), `act` (what the visitor's fighter is doing), `hp`,
`rivalHp` and `hype`, `wins` and `losses` (rounds in this bout), `left`
(seconds on the clock), `players` (people in the bout), `streak` and `best`,
`quality` (full or light picture) and `drawScale` (its share of the pixels).

## Bot

bot.json asks for a short bout (`?round=20`: one 20 second round decides it).
It holds "up" to walk toward the stage, presses "hit" to open the card and
"down" and "hit" for the solo streak, then walks in and throws everything it has until the result
shows, waits a second and presses "hit" to return to the plaza. scenario.json
is the lifecycle half: a lobby arrival, a walk, the card, a solo bout started,
and a kick once the round is on.
