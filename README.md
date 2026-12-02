# Echo Valley

**Wander an endless, procedurally generated valley in your browser.** Rolling hills and lakes, wind in the grass, a day–night sky, weather that rolls in and out, and herds of wildlife to find. No goals, no sign-up, no backend — free and open source.

![Echo Valley](public/social/share-1200x630.png?raw=true "Echo Valley")

## Play

Requires Node 18 or newer.

```bash
git clone https://github.com/barkerbg001/echo-valley
cd echo-valley
npm install
npm run dev        # http://localhost:5173
```

Production build: `npm run build` writes a static site to `dist/` that any static host can serve (`npm run preview` serves it on http://localhost:4173).

## Controls

| Action | Keyboard / mouse | Touch |
| --- | --- | --- |
| Walk | **W A S D** or arrows | on-screen pad |
| Run | double-tap **W** / **↑** (run until you let go), or hold **Shift** | double-tap ▲, or hold Run |
| Jump / double jump | **Space**, and **Space** again in mid-air (with a flip) | Jump button, tap twice |
| Look around | click the valley, then move the mouse (**Esc** frees the mouse and pauses); or, with *Mouse look* off in Options → Camera, drag | drag |
| Zoom | **+** / **-** | pinch |
| Choose what to hold | scroll wheel, **1**–**5** | tap a hotbar slot |
| Talk to someone nearby, or use the echo stone | **E** (**E** again accepts a favour, **Esc** closes) | *Talk* / *Use* button |
| Choose a character | the *Character* button, or **G** to cycle | *Character* button |
| Next weather | **N**, or the weather button | weather button |
| Fly camera | **V** | — |
| Pointer lock / fullscreen | **P** / **F** | — |
| Mute | **M** | — |
| Build camp pieces | **B** | *Build* in the portrait menu |
| Debug panel | **F3** | — |
| Show the controls | **H**, or the **?** button (bottom right) | — |
| Set down what you hold (walk over found things to pick them up) | **Q** | The *Set down* / *Pick up* button |
| Throw a mushroom you are carrying | **R** | The *Throw it* button |
| Send a postcard of the view | **O**, or the camera button (bottom right) | The camera button (top right) |
| Pause menu | **Esc**, or the **☰** button | **☰** button |

The pause menu holds the valley still. It has a big button back to the game, shortcuts to change character, share the valley, start a new one or see the controls, and an **Options** page. Options has *Sound* (volume, music, valley sounds, mute) and *Camera* (mouse look, look speed, invert up and down, and a *calm camera* with no glide after a flick and a steadier follow when you jump). Settings are kept in the browser for every valley. Leaving the tab pauses the game too. Where a browser will not hand over the mouse, mouse look follows the mouse while it is over the valley instead.

The first time you play, a small hint at the bottom teaches one control at a time (walk, then look, jump and zoom), ticking each off as you try it and ending with where every control lives (Esc, then Controls). **Show control hints** in Options turns them off, or back on to see them again. **Larger text** in Options makes everything on screen a size larger. On phones, tap your portrait for the menu, journal, postcard and character.

## What's in the valley

- **The valley** is generated from a seed, in chunks around you that get more detailed as you get closer, so it never ends. The default seed is `p`. Like most games, Echo Valley keeps the seed out of the way: it is in the pause menu, under **Options → Valley**, where you can copy it, type another to grow a different valley, or open a random one. The seed also goes in the URL (`?seed=hello`), so you can share a valley by its link. The same seed always gives the same valley.
- **Scenery** fills the valley, placed by the seed so it is the same every visit. The valley floors have groves of leafy trees and birches with bushes round them, wildflower meadows, lone trees, rocks and fallen logs with stumps; pine stands and boulders climb the slopes; and now and then there is a ring of old standing stones. Nothing grows in water, on steep ground, on camp, by anyone's home, at the cave or on the lookout trails. Trunks, rocks and stones are solid (low rocks can be jumped over). Trees and rocks are drawn out to about 450 m, so a valley seen from a hilltop is filled in too; flowers and bushes only close by. A tree between the camera and you steps out of the way, so leaves never fill the view. Close by (within about 140 m) the trees, bushes, boulders and standing stones are models from KayKit's Forest Nature Pack (CC0); further out they are simple shapes, so a valley seen from a hilltop stays light to draw.
- **Your camp**: every valley has a campfire with a tall pine and log seats on a flat, dry spot the seed picks near the start. You begin beside it, and its column of smoke rises high enough to be seen from far across the valley. Once you wander off, the top bar points the way back and says how far it is.
- **Favours**: everyone in the valley lives somewhere near camp, and a gold **!** shows who has something to ask. Walk up and press **E** to talk. Each asks one favour in character: Grandpa Ned wants you to get near a deer without scaring it, Dex races you to a marker, Zuri wants to meet on a hilltop in the rain, Mr. Graves wants echoes collected after dark, and so on. Spots a favour leads to are marked with a tall beam of light, and the top bar points to the nearest. Finish a favour and that person walks to camp, sits down on a log by the fire and pitches a tent in their own colour; the fire burns a little bigger for each friend. *At camp* in the top bar counts them, and the valley remembers who is there.
- **You** play one of 18 blocky characters (Kenney's CC0 *Blocky Characters*). They idle, walk and run with matching animations, and can double jump with a forward flip; each has their own stats, quirk and idle habit (see *The characters* below). The game remembers your choice.
- **Other people** are out walking too: small groups of the other blocky characters stroll between spots near their home, stop to look around, and turn to greet you when you walk up. Like the herds, the seed decides who is where.
- **Mountain trails**: worn earth paths wind up from camp to a few of the valley's peaks, the way a walker would go: round the lakes and across a steep face rather than straight up it. A signpost stands where each trail leaves camp and a cairn marks the top. No grass grows on them and no trees stand on them.
- **Your valleys**: the title screen lists every valley you have played in this browser, with its name, friends home and when you last played. Open one, give it a name, or delete it (not the one you are in).
- **The robots hover**: Unit R-7 and Unit H-3 float a little off the ground, gliding rather than walking.
- **Trees and rocks are solid for everyone**: you stop against the bark rather than walking into a trunk, and friends and animals walk round trees, boulders and the cave's walls instead of through them (a herd held up on its way somewhere settles to graze, a friend picks somewhere else to stroll).
- **People and animals are solid**: you bump into them and slide around them rather than walking through, and wanderers wait rather than walk through you. Jump high enough and you clear the small ones (a rabbit, a goat), but not a deer or a person.
- **Echoes** to collect: glowing orbs scattered in clusters and trails that lead you across the valley. Gold *sky echoes* float high and need a double jump. Collected echoes stay collected (saved per seed).
- **The echo stone** at camp is where echoes are spent, on upgrades that last for that valley: a *longer glide* (hold jump while falling; anyone can glide, and the hover robot glides much further), *springier jumps*, *longer power-ups* (25, then 30 seconds) and a *lantern* that points the way to the nearest person with a favour to ask. Each upgrade costs more than the one before (8, 15, 25, 35, 50, 65, 80 echoes), and the stone's bands turn gold when you can afford one.
- **The night festival** ends a valley's story. Once all 17 friends are at camp, lanterns go up round the fire, and the next night you spend at camp brings the festival: the lanterns light, the fire becomes a bonfire, everyone takes turns to jump up and cheer, a festival tune plays, and echoes rise from the meadow and burst over the camp. When it is over, the game offers the next valley (a new seed) or you can keep exploring this one; the lanterns stay and light up every night after.
- **The festival finale**: a few seconds in, your friends get up from their logs and dance in a ring round the bonfire, now and then jumping for joy; as the dance ends, each of them lets a paper sky lantern go, one for every friend who came home, and the lanterns drift slowly up over the valley until they fade from sight. The card at the end keeps a scrapbook of the valley: friends home, echoes, corners made, remembered voices heard, lookouts climbed and animals spotted.
- **Sky lookouts**: four islands float over the meadows round camp, each at the top of a trail of floating stepping stones, with a beam of light rising from its lookout stone so you can spot it from afar. Each trail's stones rise further than the last: the *stepping stones* take a jump, the *high steps* a double jump, the *sky steps* springier jumps from the echo stone (or a Spring), and the *feather steps* the Feather that waits by their first stone. At the foot of each trail you're told whether you can climb it yet, and if not, what would help. The first time you stand on a lookout you get 8 echoes; the top bar counts the lookouts you have climbed.
- **Camper jobs**: every friend who comes home takes on a job at camp, and you can see it. Gatherers (Grandpa Ned, Rowan, Dex, Marcus, Maya, Zuri, Kage) fill a basket by the echo stone with echoes, one each every minute and a bit of play; walk up to it to take them. Gardeners (Old Tam, Kofi, Bram) grow flower beds behind the fire, fire tenders (Grut, Captain Saltbeard, Bumper) keep it burning bigger, lamplighters (Mr. Graves, Officer Reyes and the two robots) light lantern posts round camp at night, and Suki flies a kite over it. By day friends take turns to get up and work, talking to one tells you their job, and the festival thanks everyone for theirs.
- **Building**: press **B** (or *Build* in the portrait menu on phones) to turn what's in your hotbar into camp pieces: a *bench* (2 logs), a *fence* (1 log), *stepping stones* (2 stones), a *planter* (1 stone, 2 flowers), a *mushroom lamp* (1 log, 2 mushrooms) that glows after dark, a *shell chime* (1 log, 2 shells) that sways in the breeze, a *log stool* (1 log), a *table* (3 logs), a *cairn* (3 stones), a *flower arch* (2 logs, 3 flowers) to walk under, a *birdbath* (3 stones, 1 shell), a *well* (4 stones, 1 log), a *signpost* (1 log, 1 stone), a *scarecrow* (2 logs, 1 mushroom) with a mushroom hat, a *picnic rug* (3 flowers), *toadstool seats* (3 mushrooms), a *rock pool* (3 stones, 2 shells) and a *woodpile* (4 logs). A see-through piece shows where it will go, pale green when it fits and red with the reason when it doesn't (water, too steep, too close to the fire, something in the way); **R** turns it, **Q** puts it down, and **B** or Esc stops. You keep placing while you have enough for another. With empty hands, **Q** beside a piece takes it apart and gives back what it was made of. Pieces are solid (jump over the low ones), the first of each kind in a valley is worth 3 echoes, and the nearest friend always has something to say about it. On a controller, *Back* opens building, *LB* turns and *Y* places. Friends use what you build near camp: now and then one gets up from the fire and goes to sit on a bench (two to a bench), a stool, the toadstools or the picnic rug, gather at a table, tend a planter, peer into the well or the birdbath, listen to the chime or stand by a mushroom lamp (their favourite after dark), says a word if you're close, and wanders back to their seat a while later. They go back for the festival, or if you take the piece apart.
- **Water and swimming**: every hollow and basin below the water line is a pond or lake, so each valley has its own. The water's surface is see-through, so you can see the lake bed below, sandy in the shallows and dark where it drops away, with a slow shimmer of ripples; no grass grows under it. Wade in and you slow down; once it's deeper than your chest you swim a front crawl, lying along the water with your head up, or tread water when you stop, with rings spreading round you. Hold **C** (LT on a controller) to dive: you tip head-down and swim under, or sink slowly with your arms up if you're still; **Space** swims back up, and letting go you float up on your own. Bubbles at the top of the screen show your breath, and when it runs out you simply float up for air: no harm done. Jump or fall in from high and you sink a little before bobbing up. You can't go through the lake bed, and you walk out anywhere the bank rises. Captain Saltbeard's *sea legs* knack still speeds you up in water.
- **Camp corners**: found things lie about the valley with a soft glint over them: stones, logs, flowers and mushrooms inland, shells on the shore, and a few waiting just past the tents. Walk over one to tuck it into the **hotbar** along the bottom of the screen: five slots, each a stack of up to nine of one kind. The scroll wheel or **1**–**5** choose a slot, and whatever is in it is held in your character's hands (they bend down and lift things up as they pick them). **Q** sets the held thing down where the ring on the ground shows; with empty hands (an empty slot), **Q** picks back up something you set down. A mushroom can also be thrown: **R** swings your arm back and lobs it ahead in a tumbling arc (on the move too) (further if you are running), it bounces once and lands about ten metres off, ready to be picked up again or to count towards a corner. Animals close to where it lands scatter, and one thrown into water sinks with a plop. Friends react too: land one on someone and they shake their head with a line of their own (Kofi laughs it off, Captain Saltbeard calls it cannon fire), land it beside them and they nod at it curiously, and bonk the same friend twice and they let you know. Three or more of a kind set down together at camp make a corner, and one other kind of thing beside them gives it its character: three stones are a *stone circle*, three stones with a log beside them are *sitting stones*, three shells with flowers are a *mermaid's garden*: 25 corners in all, matched loosely, never by exact placement. The grass is trampled round each one so it shows. Every friend at camp would love a particular corner (the seed picks it from what suits them; talk to them to hear which); build it and it becomes theirs, with their pennant beside it and 10 echoes for you. The **Journal** in the pause menu lists what your friends would love and every corner you have made, in any valley.
- **Campers chat**: while you are near camp, friends sitting by the fire now and then strike up a conversation, shown in speech bubbles over their heads. Some friends have their own exchanges (Grut offers to throw Bumper into the soft grass, Bram and Mr. Graves say good morning and goodnight at once, the two robots compare fan settings); otherwise one says something in character and the other answers. They notice the night, the rain and the festival, and talk about you by your character's name. Talk to a friend at camp and they greet you in character too.
- **Remembered voices**: the echo stone keeps what was said near it, and the valley's first campers said a great deal. Pale lilac echoes with a thread of light above them hold their voices: one in Grut's den, one on each sky lookout and a few out in the valley. Walk into one to hear a line of the story: how the first fire was lit, what the echo stone is, the long quiet when the colour went out, why everyone went their own ways, and the lanterns of the old festival. There are 40 voices in five chapters, and each valley holds 8 of them (at least one from every chapter), so hearing them all takes several valleys. Every voice you have heard, in any valley, is kept in **Remembered voices** in the pause menu, which also says where this valley's other voices are.
- **Knacks**: some friends, once helped, teach you their own way of getting about, for the rest of that valley: Kage a *ninja's leap* (one more jump in the air, enough for the higher lookout steps), Maya a *long jump*, Suki a *kite glide*, Dex *quick feet*, Grandpa Ned *quiet steps* (animals let you come closer), Rowan *echo sense* (nearby echoes drift to you) and Captain Saltbeard *sea legs*. A friend with a knack says so when asking their favour, the lookout hints say whose knack would get you up, and the pause menu lists what you have learned. You cannot learn your own character's knack.
- **The valley comes back to life**: each valley starts a little faded, its grass tinted towards straw, with only the camp lush. Every favour you finish sends colour spreading out round that friend's home and along a green trail from there to camp, and the whole valley brightens a little with every friend helped. With everyone home it is in full colour. It never fades again.
- **Grut's cave**: near the home of Grut, the orc wrestler, the seed puts a big mound of rock with a cave mouth facing his house. Walk in to find a cosy den: a fur bed, a rug, a log stool, glowing mushrooms along the walls and six echoes at the back. The walls are solid, there is no grass on the den's floor, and inside, the camera tucks in so the walls never block the view (or stands back out through the mouth).
- **Sharing**: **Share this valley** (in the pause menu, and on the card at the end of the festival) gives you a link to your valley with a line about how many friends you have brought home. On a phone it opens the share sheet; elsewhere the link is shown ready to copy (and copied, where the browser allows it). Whoever opens it gets the same valley, with the same friends and favours, and is told how far you got, as a friendly challenge.
- **Postcards**: press **O**, the camera button by the menu button, or **Send a postcard** in the pause menu. Everything else steps aside and a cream border shows what will be on the card; walk and turn the camera to frame your view, write a line on it if you like, and take it. You get a picture of the postcard (the view, a stamp, your line, and the valley, time of day and weather in small print) to save, and a link to send. Whoever opens the link stands right where you stood, looking the same way, at the same time of day and in the same weather (even up on a sky lookout), with your postcard on screen. It all travels in the link: no server or account.
- **The title screen** greets you when the game opens: the valley carries on behind it, the camera slowly circling your camp, with **Continue** (the valley's name and how many friends are home) or **Play** for a fresh valley, **A new valley**, your **Character** (with their face), **Options** and **Credits**. Enter or Space starts. Moving to another valley from inside the game (a new valley, a seed, the festival's next valley) goes straight in without it, and anything said while it is up (a shared link's welcome, the valley's mood) waits until you start.
- **The HUD** keeps three things on screen, in one warm panel at the top left: your character (their own face, drawn from their model: click it to change; the character picker shows everyone's face too, and so do the favour cards, the list of favours under way and the speech bubbles at camp), the friends you have brought home (the valley's goal, with a ring that fills as they come) and your echoes. Everything else shows only when it helps: the way to camp appears at the top in the middle once you are more than 40 m away, as a little compass (a dial whose arrow turns the way to go, the place and how far) (and goes once you are back within 30 m), the way to a favour or a friend when you are following one, and the weather, animals spotted and lookouts climbed come up beside the panel for a few seconds when they change. **Show every count** in the options keeps them all on screen.
- **Who is left, and where**: the Journal's **Friends** tab (or a click on the HUD's friends counter) lists all 17 friends with their faces: favours under way first with how they are going, then who still has a favour to ask with roughly where they live ("about 240 m north-east"), then who is home. A new valley starts with a word on what to do (find a gold ! and press E), and if nobody has been found after a minute or so, who is nearest.
- **Controller**: a standard gamepad (Xbox, PlayStation or Switch layout in the browser) plays the whole game: left stick walks, right stick looks (with your look speed and invert settings), A jumps, X talks or pets, Y picks up or sets down, LB throws a mushroom, RB or RT runs, Start opens the menu and B backs out. In menus the d-pad or stick moves the highlight and A presses it; prompts show the pad's buttons while you use it. Unplugging it pauses the game.
- **Your saves** are kept in this browser automatically. **Export saves** (Options, Valley) downloads every valley's progress, the journal and your settings as one small file; **Import saves** brings such a file back, in this browser or another.
- **Toasts**: what just happened slides in at the top right (top middle on a phone) as a little card with an icon, a title and a line under it, as games do: up to three at once, the oldest stepping aside for a new one. Counts such as echoes collected update their card rather than stacking; click a card to dismiss it.
- **Saving**: each valley (seed) keeps its own progress in the browser: echoes collected, who is at camp, how each favour is going (a race starts over), upgrades, whether the festival has happened, and where you were standing (unless that was out in deep water; then you start at camp). Opening the game without a seed carries on with the last valley you played.
- **Power-ups** last 20 seconds and come back a while after you take one: *Swift boots* (60% faster), *Feather* (lighter, higher jumps), *Spring* (an extra jump), *Calm leaf* (animals let you walk right up) and *Magnet* (pulls nearby echoes to you). The badge in the top bar counts down.
- **Day and night** cycle every two minutes, with stars at night.
- **Weather** follows the seed: clear spells, cloud, rain and thunderstorms of about a minute and a half each, blending smoothly into one another. Every valley opens in sunshine. Cloud greys the sky and thickens the fog, rain falls around you, and storms bring lightning and thunder. **N** skips to the next kind of weather.
- **Valley moods**: every valley has one mood that is not right when you arrive: *the lingering mist* (a haze over everything), *the hush* (no birdsong) or *the grey skies* (cloud that hangs on even on fine days). The weather label and the pause menu name it. It lifts a stage when a third of your friends are home, again at two thirds and again when everyone is, with a word each time, and clears for good on festival night; the weather still comes and goes on top of it.
- **Moon echoes**: silvery echoes in little rings of three that only come out after dark, so the night has something of its own. If you would rather play by day, the lantern from the echo stone lets you see them in daylight too.
- **Wildlife**: herds of deer, goats and rabbits, shy foxes in ones and twos, graze and wander near home, and flocks of birds circle overhead. Get too close and they run (or fly) off. The seed places every herd, so walking back finds the same herd in the same place. Spot all four species — the counter in the top bar keeps track. Close by, deer (within about 80 m) are Quaternius's animated Deer and Stag models and rabbits and foxes (within about 60–70 m) are Kenney's Cube Pets bunny and fox, all CC0: they walk with the herd, run when it flees, and graze or look about when it stands still; further out they are the simple shapes. The grass is pressed down round each of these animals, and round you as you walk, so a rabbit in a meadow is not lost in the grass.
- **A fox friend**: foxes are curious. Run at one and it bolts, but walk up gently and it lets you come within a few metres. In about half of all valleys Rowan the tracker asks you to make friends with one: walk up slowly and stand still beside a fox for a few seconds. It trusts you, gets a name (Maple, Ember, Pip and so on, the same for the valley) and trots along behind you for the rest of that valley, sitting when you stop and running to catch up when you go. It is still with you next time you play the valley. Walk up to it and press **E** (or *Pet*) to give it a scratch: it wiggles happily, little hearts float up, and it has something different to say each time.
- **Sound**: wind, birdsong by day, rain and thunder in bad weather, and a gentle music loop. Everything is synthesised in the browser, so it works offline. **M** mutes.

## The characters

Every character plays differently. Pick one from the **Character** button (top left), or press **G** to cycle. Each has their own walk, run and jump, a special quirk, and a habit they fall into when you stand still. The people you meet in the valley are the same characters, and greet you by name.

| Character | Who they are | What is special |
| --- | --- | --- |
| **Old Tam** | Hermit | Animals barely notice him: they let him walk right up |
| **Kofi** | Friendly neighbour | People greet him from twice as far away; Always waves back |
| **Dex** | Speedrunner | Runs 25% faster; Double-tap to run is easier to hit |
| **Bumper** | Crash-test dummy | Bounces back up after a double jump lands |
| **Maya** | Long jumper | The double jump lunges forward almost twice as fast |
| **Zuri** | Storm chaser | 40% faster in rain and storms |
| **Unit R-7** | Overclocked robot | Runs half again as fast; No double jump |
| **Unit H-3** | Hover robot | Hold jump while falling to hover down slowly |
| **Grandpa Ned** | Retired birdwatcher | Spots wildlife from twice as far; Sits down for a rest when you stop |
| **Officer Reyes** | Park ranger on patrol | Animals stay calmer around him; People greet him from further away |
| **Bram** | Early riser | 25% faster in daylight |
| **Mr. Graves** | Night-shift zombie | Shuffles by day, nearly half again as fast at night |
| **Rowan** | Tracker | Spots wildlife from further away; Animals are a little calmer around him |
| **Suki** | Kite flyer | Floaty jumps: falls more gently and hangs in the air |
| **Grut** | Orc wrestler | A double-jump landing shakes the ground and scatters animals nearby |
| **Captain Saltbeard** | Landlocked pirate | 50% faster wading through lakes |
| **Marcus** | Always in a hurry | Walks as fast as some people run; Lower jumps |
| **Kage** | Ninja | Triple jump; Quiet steps: animals notice later |

Profiles live in `sources/Game/characterProfiles.js`: plain data, easy to tweak or extend.

## How it works

The game is plain JavaScript on Three.js (no framework), built with Vite.

```
sources/
  index.js                 page set-up: seed box, HUD, touch pad, sound
  Game/
    Game.js                creates State (what is happening) and View (what is drawn)
    State/                 time, controls, day cycle, sun, player, terrain chunks,
                           weather (+ weatherTimeline.js), wildlife (+ wildlifeLogic.js),
                           wanderers (+ wanderersLogic.js), echoes and power-ups
                           (+ collectiblesLogic.js), the camp (+ campLogic.js),
                           favours (+ favoursLogic.js), the echo stone (+ upgradesLogic.js),
                           the night festival (+ festivalLogic.js), saving (saveLogic.js),
                           sharing links (shareLogic.js), sky lookouts (+ lookoutsLogic.js),
                           Grut's cave (+ caveLogic.js), the valley's colour (restoreLogic.js),
                           knacks friends teach (+ knacksLogic.js),
                           scenery (+ sceneryLogic.js), campers chatting (CampChat.js + chatLogic.js),
                           camper jobs (CampJobs.js + jobsLogic.js),
                           the camera's feel (cameraLogic.js),
  settingsLogic.js         the pause menu's settings, read back safely
                           collisions (collisionLogic.js)
    View/                  renderer, camera, sky, terrain, grass, player, weather, wildlife,
                           wanderers, collectibles, camp, favour markers, festival
      Materials/shaders/   GLSL for terrain, grass, sky, stars
    Workers/Terrain.js     terrain generation (simplex noise) in a Web Worker
  Audio/                   Web Audio engine, ambience mix, synthesised clips
public/characters/         Kenney Blocky Characters (GLB, CC0)
tests/                     Vitest unit tests (run in Node, no browser)
```

- **Terrain** is generated in a worker: layered simplex noise sampled on a grid per chunk, with normals and a data texture for the shaders. Chunks form a quadtree around the player.
- **Grass** is one big instanced field of blades drawn by a vertex shader that reads the terrain texture and sways in the wind.
- **Weather** is a pure function of the seed and the clock (`weatherTimeline.js`). In clear weather every weather hook in the shaders is neutral, so the valley renders exactly as it did before weather existed.
- **Wildlife** herds sit on a 120 m grid placed by the seed (`wildlifeLogic.js`), are moved to dry ground if their home is a lake, and are drawn with a handful of instanced meshes.

## Tests

```bash
npm test           # unit tests (Vitest)
npm run check      # unit tests + production build
```

The tests check that:

- **Terrain generation** is byte-for-byte identical to the original Echo Valley's, comparing against the original worker taken from git history.
- **Weather** is deterministic, opens clear, changes smoothly, and only strikes lightning in storms.
- **Herds** are placed by the seed (and tilt with the slope under them, so no hooves hang in the air), keep out of lakes, wander near home and flee from the player.
- **Jumping** rises about 1.3 m, a double jump about 1 m more, never a third, and a held key counts as one press. **Double-tapping forward** runs until you let go.
- **Every character** has its model, texture and the animations the game uses.
- **Character quirks** really change play: triple jump, glide, bounce, floaty jumps, calmer animals, greeting range, and speed in storms, at night, by day and in water.
- **Collisions** stop the player at a body's edge, slide around it, and let jumps clear only what they are higher than.
- **Echoes and power-ups** are placed by the seed; sky echoes are out of reach of a single jump but within reach of every character's double jump, and the robot with no double jump can reach them with a Spring or Feather.
- **The camp** is placed by the seed on dry, nearly flat ground for every seed tried, with the player starting on dry land facing it; the fire and tree are solid, and the fire can be jumped over. The height it uses to choose the spot matches the terrain worker exactly.
- **Favours**: every character has one, everyone lives on dry land near camp (two close neighbours to meet first), every favour can be planned for every seed (the captain asks for echoes if there is no water nearby), races allow a run but not a walk, a double jump is enough for Maya but the robot needs a Spring, and each kind of favour finishes when it should and not before. Friends who arrive at camp each get their own seat facing the fire, filling the ring evenly and always leaving a way in, and a tent on dry, level ground clear of the tree, for every seed tried.
- **The echo stone**: each upgrade costs more than the last, buying everything takes most but not all of the echoes within reach of camp, the first comes quickly, no upgrade means jumps are exactly as before, and each upgrade does what it says (gliding only while holding jump). The stone stands by the way in on level ground, clear of the tree, seats, tents and path.
- **The night festival** waits for everyone to be home, then for night with you at camp; it lasts at least a while and ends at dawn (or after its longest), and happens once per valley. Its lantern poles stand clear of the tree, the stone, the seats and the way in, the next valley's seed is always new, and the festival tune is a stereo loop.
- **Saving**: a favour's progress survives a reload through JSON (counts, who was greeted or bumped, places visited, time in the water), loading never finishes a favour by itself, a race starts over with a full clock, a failed favour stays failed, bad or missing data starts fresh, the player comes back to the same spot at the ground's height unless it was deep water, and a game opens the valley in the address, else the last one played.
- **Settings**: saved settings are read back with anything odd or out of range falling back to its default, being muted before the menu existed is remembered, muting silences everything, and the calm camera does not glide.
- **The camera** turns smoothly at any frame rate, glides on after a flick but not after holding still, eases into its tilt and zoom limits and never passes them, follows a jump softly but never trails far, and jumps straight to a far-off place.
- **Camper jobs**: everyone has exactly one job, the basket fills at one echo per gatherer per while (small steps adding up the same as big ones) and waits when full, the festival thanks everyone, and the basket, flower beds and lantern posts sit clear of the tree, seats and tents.
- **Camp corners**: five kinds of thing make 25 corners, each with its own name and recipe; found things lie on dry land (shells by the shore), the same every visit, clear of camp, with a few a short walk away for a first corner; three of a kind together make a corner and two or a scattered three do not, a loose chain still counts, the kind most often beside a group gives it its character, and two groups make two corners; a thing is set down a step in front of you; only mushrooms can be thrown, ahead of you from over your head, further when running, bouncing once and settling on slopes at the slope (and settling even over ground not yet loaded); every friend would love a corner that suits them, different in other valleys, and a friend at camp claims a matching corner once, never sharing one with another friend.
- **Remembered voices**: there are 40 different voices in five chapters of eight, each short enough to read at a glance; each valley holds 8 different ones, one from every chapter, the same every visit, and different valleys hold different ones; one waits in the den, one on every lookout clear of its edge, and the rest on dry, gentle ground away from camp and from each other; the journal counts what has been heard and says where the rest are.
- **Campers chatting**: everyone has lines and replies, pair exchanges are between two real characters taking turns, a chat needs two friends by the fire and is only ever between friends who are there, the same roll gives the same talk, pairs use their own exchange, chats notice the moment and the player by name, and no line is ever left with a blank.
- **Scenery** is the same for the same seed, never stands in water, puts no tree on steep ground, fills the land round every start with trees, flowers and rocks, turns up rings of standing stones now and then, keeps clear of camp, homes and anything else asked, and only trees, rocks and stones are solid.
- **Knacks**: every teacher is a real character, knacks come only from friends helped and never from yourself, nothing learned changes nothing, a kite glide is for those who cannot glide yet, and the ninja's leap gets every plain double jumper up the sky steps.
- **The valley's colour**: it starts faded everywhere but camp, colour returns round a helped friend's home and along their trail to camp (spreading over a few seconds, the trail reaching for camp as it grows), the whole valley brightens with every friend helped and is in full colour with everyone home, and the shaders never get more patches than they can hold.
- **Grut's cave**: for every seed tried it sits on flat, dry ground near Grut's home, away from camp, the other homes and the lookouts, with its mouth facing his home; you can walk in through the mouth, walking at the wall anywhere else never gets you in, its echoes are inside, and the camera stays inside with it (unless looking out through the mouth).
- **Sky lookouts**: every seed tried gets four trails, starting on dry land, clear of the ground below, away from camp and from each other, each further out than the last; every hop rises by its trail's amount over the same gap; everyone can climb the first trail from the start, a double jump climbs the second (a Spring for the robot), the third needs more than a plain double jump, the last needs help (the Feather) for nearly everyone, and every character can climb them all with everything. The climbing check treats the stones as solid from the side and below, as the game does.
- **Sharing**: a share link carries only the seed and how many friends are home (debug flags stay behind), odd seeds survive the trip, and a link claiming an impossible count is ignored.
- **Postcards**: a postcard link carries the seed, the view, the time of day, the weather and a one-line note, and nothing else; it reads back to the same view; broken, absurd or overlong links are ignored; the camera is kept within what it allows and the time within a day; notes lose control characters and line breaks and are cut to 60 characters without splitting an emoji; and the time of day is named as the sun shows it.
- **Toasts**: a message becomes a card with a title and a line under it, split where its sentence breaks (a short message stays whole), and stays longer for more words, within limits.
- **Valley moods**: every valley has one of the three moods, the same every visit, and all three turn up; the mood lifts a stage with each third of the friends home, never backwards, and clears only at the festival; a mist only thickens the fog and grey skies only add cloud, never thinning the weather; a hush quietens the birds until it lifts. **Moon echoes** come in rings of three, the same every visit, and show after dark or by day with the lantern.
- **The festival finale**: the friends sit, get up, dance and sit down again; the dancing ring runs between the logs and the lantern poles with everyone spaced round it; the sky lanterns rise steadily, drift with the breeze and fade out high above; and the scrapbook lists what happened, leaving out what never did.
- **A fox friend**: foxes bolt if you come running but let a walker close, and other animals are no more curious than before; about half the valleys ask for a fox friend, the same every visit, and only Rowan asks; the favour is done after standing still beside a fox long enough and starts over if you leave; the friend has the valley's name, trots to just behind you and sits, runs to catch up, and never gets lost.
- **Wanderers** are placed by the seed, stay near home and out of lakes, and greet the player once rather than over and over.

## Ideas for later

- Roads, and cars the player can drive. The characters already include a `drive` animation, and the original racer model is in the git history.

## History and credits

Echo Valley started from Bruno Simon's MIT-licensed [infinite-world](https://github.com/brunosimon/infinite-world). It later absorbed parts of *Uniseed*, a seeded planet simulator (its sound engine and wildlife models); both projects' git histories are kept in this repository. The original README is in [docs/ORIGINAL_README.md](docs/ORIGINAL_README.md).

Third-party assets and their licences are listed in [docs/ASSET_CREDITS.md](docs/ASSET_CREDITS.md).

**Contributing:** see [CONTRIBUTING.md](CONTRIBUTING.md). **Licence:** [MIT](LICENSE).
