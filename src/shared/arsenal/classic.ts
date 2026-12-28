import type { PackSource } from './index'

/** Expansion packs of the PC Collector's Edition. A trailing ~ marks approximate behavior. */
export const CLASSIC: PackSource[] = [
  ['Deluxe', '#f6b24a', 'fire', `
Potholes :: A spray of twenty-one rounds that pocks the ground. :: n=21 jit=5 gap=1 look=bullet size=2.2|b(11,6,0.4)
Crater Maker :: Carves an enormous crater with modest points. :: look=bomb size=5|b(85,30,1.2)
Flash Blast :: Blinding flash that scores without touching the terrain. :: star|flash(55,45) :: #fff6c9/plasma
Laser Battery :: Deploys a battery that fires a volley of lasers. :: turret|turret(laser,12,6,260,9,12) :: #ff5c7a/plasma
Late Bloomer :: Tunnels through cover, then bursts into a ring of blasts. :: dig=seek dt=110 dr=5|chain(cross,8,24,22,22,4)
Fission Bomb :: Each charge splits into yet more charges. :: ring|burst(up,3,4,0,{ring apex|burst(up,3,4,0,{apex|burst(up,2,3.5,0,{size=2|b(11,10,0.4)})})})
Sprinkler :: Sprays popping shots in flight and blows up on landing. :: emit=8{burst(radial,2,3,0,{bead look=ice size=2|b(7,8,0.3)})}|b(24,50)
Minigun :: Seven quick armor-chewing rounds. :: n=7 gap=3 jit=1.5 look=bullet|b(9,12,0.4)
Super Tracer :: Nine harmless ranging rounds map your aim. :: trace(9) :: #67e8f9
Jump Jets :: Launches your own tank along your aim. :: self|jump(1) :: #9ad1ff/plasma
Digger :: Bores a narrow escape tunnel straight ahead. :: self|cut(tube,14,300) :: #b9875a/dirt
Well Digger :: Clears a deep, wide cone in front of your tank. :: self|cut(cone,30,320) :: #b9875a/dirt
Super Skipper :: Skips six times and lands a heavy blast. :: ball b=6 spring=0.8|b(42,50)
Laser :: A straight beam that scores big on a direct hit. :: beam(75,1,0,4,2) :: #ff4d6d/plasma
Popcorn :: Every bounce pops loose more bouncing kernels. :: ball b=6 onb={burst(up,3,3,0,{ball b=2 size=2|hit(12,8,0.4)}),hit(16,8)}|hit(18,12)
Color Bomb :: A rainbow bomb that sprays bouncing colors from midair. :: air=90|burst(radial,9,3.5,0,{star b=3 walls|b(10,9,0.4)}) :: #ff6fd8/firework
Mud Pie :: A thick, wide pie of mud to bury the enemy. :: bead|build(mound,80,40),build(ball,40) :: #9a6b3f/dirt
Pin Cushion :: Explodes near a tank and shoots long crackling needles. :: spike prox=80|b(26,40),rays(12,8,110,3),burst(seek,5,4,3,{spike home=100|b(10,10)})
Cannon Ball :: Heavy iron ball that rolls and bounces. 100 points on a direct hit. :: ball size=5 b=12 spring=0.75 fuse=360 direct|hit(22,100,2) :: #8a93a6
Wacky Tank~ :: A large blast with an unpredictable extra kick. :: b(48,40,2),shove(random,70,5) :: #c084fc/firework
Glue Bomb :: Splashes sticky glue that holds tanks and shells in place. :: bead|flow(goo,22,0,100,2.5,glue),stick :: #d9f99d
Fire Bolt :: A long, fast stream of fire. :: n=16 gap=2 jit=1.5 look=fire g=0.5 v=1.3|flow(fire,2,2,100,1) :: #ff7a2a
Boomerang :: Lands and races back toward its target. :: blade roll=back t=180|b(40,40)
Bouncy Dirt :: Covers the area in springy rubber that bounces shots. :: ball|build(mound,70,30,rubber),build(coat,80,0,rubber) :: #f472b6
Big Dirtball :: A huge ball of dirt. :: rock size=5|build(ball,75) :: #9a6b3f/dirt
Super Zapper :: Longer reach and a harder shock than the Zapper. :: look=zap prox=80|b(14,30),zap(100,50) :: #7dd3fc/electric
Cruball :: Drives along the ground and leaves a ball of dirt. :: roll=fwd t=120|build(ball,50) :: #9a6b3f/dirt
Mega Cruiser :: An oversized cruiser with a big blast. :: ball roll=fwd t=200 size=5|b(48,40,1.3)
Roller :: Rolls downhill until it finds its mark. :: ball roll=down t=200|b(36,35)
Heavy Roller :: A heavier downhill roller with a bigger bang. :: ball roll=down t=220 size=5|b(46,42,1.3)
`],
  ['Nuke', '#d4f04a', 'nuke', `
Nuke :: Stacked atomic blasts with devastating power. :: look=bomb size=5.5|b(50,40),wait(8),b(40,35),wait(8),b(30,35),wait(8),b(20,30)
Mega Nuke :: Flattens the landscape with a colossal mushroom cloud. :: look=bomb size=7|b(105,30,2),wait(8),b(95,28,1.5),wait(8),b(85,25),wait(8),b(75,20)
Pillow Fight :: Bonks with a pillow and fills the air with feathers. :: cube size=5|hit(26,40,1.6),burst(up,8,4,2,{feather drag=0.02 g=0.4|b(10,8,0.5)}) :: #f8fafc/plasma
Sink and Swim :: Drops the tank into a flooded crater. :: bead|b(45,12),wait(15),flow(water,24,3,160,1.5) :: #4fb8ff/water
Hot Foot :: A fiery charge that races under tanks and flares up. :: dig=seek dt=90 dr=5|rep(6,8,{b(16,14)}),chain(wave,10,12,8,14,4) :: #ff6b2c/fire
`],
  ['Ambush', '#e0743c', 'fire', `
Ambush :: Ten crawlers fan out in both directions. :: n=5 sp=2|burst(up,2,1.5,0,{ball roll=fwd t=110|b(10,10)}),burst(up,1,1.4,0,{ball roll=back t=110|b(10,10)})
Beehive :: Releases a swarm of homing bees when close. :: air=70|swarm(14,5,140) :: #facc15
Blast Off :: Blows away your cover and rockets your tank forward. :: self|cut(cone,26,60),jump(1.15) :: #fb923c
Fire in the Hole :: Clears the ground, fills it with fire, then buries the burn. :: cube|cut(pit,40),flow(fire,14,3,120,1.2),wait(70),build(ball,40) :: #ff8a2a
Lob-o-Matic :: A mortar emplacement that lobs a stream of shells. :: turret|turret(bomb,14,5,260,10,10)
Rainbow Dirt :: Stacks seven colorful layers of dirt. :: build(mound,70,40,candy),build(ball,45,0,candy) :: #ff6fd8/firework
Super Laser :: A powerful beam that keeps cutting through dirt. :: beam(75,1,1,8,3) :: #ff3b5c/plasma
Ground Shocker :: Sends shock waves down into buried tanks. :: spike|hit(20,25,1.2),chain(down,6,16,10,10,4),zap(70,15,2) :: #a5b4fc/electric
Bouncy Wall :: Raises a tall wall of springy rubber. :: build(wall,10,140,rubber) :: #f472b6
Lodestones :: Twenty-five magnetic stones that curve toward tanks. :: n=20 jit=8 gap=1 rock home=150 size=2.4|b(8,6,0.3) :: #c4b5fd
Particle Bomb :: Unleashes a dense storm of ballistic particles. :: ring prox=50|burst(radial,24,4.5,1,{line fuse=16 size=1.8|b(8,7,0.3)}) :: #67e8f9/plasma
Magic Forest :: Grows a stand of trees around the impact point. :: clover|build(forest,80,90,leaf) :: #4ade80/dirt
Buckshot :: Fifteen pellets in a shotgun blast. :: n=15 jit=7 gap=1 look=bullet size=2|b(8,6,0.4)
Quad Missile :: Splits midair into four homing warheads. :: look=missile air=100|burst(radial,4,4,0,{look=missile home=200|b(26,20)})
Carpet Bomb :: Eleven bombs laid out in a line. :: n=11 rng=0.02 gap=2 look=bomb size=3|b(16,11,0.5)
`],
  ['Flamethrower', '#ff6a2a', 'fire', `
Flamethrower :: Hurls a torrent of fire from your barrel. :: n=18 gap=2 jit=3 look=fire size=3|flow(fire,2,3,110,1)
Skimmer~ :: Skims across the ground, bouncing many times. :: blade b=10 spring=0.85 fuse=260|b(22,30) :: #7dd3fc
Volcano :: Raises a volcano that erupts molten rock and ash. :: build(cone,50,50,tar),wait(12),flow(lava,24,4,170,3.5),hit(30,25),pel(20,2,120,rock)
Pedestal :: Lifts your tank high on a tiered pedestal. :: self|lift(me,110) :: #c8a27a/dirt
Fire Storm :: A burst of burning embers rains down. :: b(16,12),pel(40,3,160,fire)
`],
  ['Meteor', '#ff9a3c', 'fire', `
Meteor Shower :: Meteors streak down onto the marked area. :: star|strike(meteor,12,16,14,90)
Roman Candle :: Six candle shots that each pop colorful bursts. :: n=6 gap=8 rng=0.015|hit(24,10),burst(up,2,3,0,{star size=2|hit(18,7)}) :: #f472b6/firework
Flying Digger :: Flies ahead and drills a tunnel where it lands. :: dig dt=70 dr=16|b(18,12) :: #b9875a/dirt
Comet~ :: An icy comet that rebounds again and again. :: crystal b=8 spring=0.85 onb={b(8,6,0.3)}|b(16,22) :: #7dd3fc/ice
Sunburn~ :: Burns with roaming orbs of sunlight. :: b(48,30),orbit(5,45,6,100)
Riptide~ :: A surge of churning water and debris. :: flow(water,14,3,120,3),burst(up,8,3,0,{bead look=ice b=1|b(9,6)}) :: #38bdf8/water
Buzzsaw :: Spinning saw that cuts with every bounce. :: saw b=7 onb={b(15,14,0.6)}|b(18,20) :: #cbd5e1/plasma
Static Ball :: A crackling ball that keeps zapping as it bounces. :: look=zap b=8 onb={zap(70,9)}|b(16,20),zap(80,12,2) :: #93c5fd/electric
Mystery Bombs :: Four surprise bombs of random effect. :: n=4 sp=3 cube|b(30,10),chaos(1) :: #c084fc/firework
Flower Power :: Blossoms through cover and scatters bouncing petals. :: clover|chain(ring,8,10,5,24,3),burst(radial,9,3,0,{clover b=3 ghost home=90 fuse=90|b(9,7)}) :: #f9a8d4/firework
Turn and Burn :: Leaps your tank ahead and blasts the spot it lands on. :: self|jump(1),wait(55),me({land(60,70)}) :: #f97316
Dome Protect :: Wraps your tank in a protective dirt dome. :: self|build(dome,34) :: #b9875a/dirt
Backfire :: Kicks your tank backward away from trouble. :: self|land(24,10),jump(1,1) :: #fb923c
Old Faithful :: A geyser that gushes water again and again. :: bead|rep(6,14,{flow(water,8,4,140,2.5)}) :: #4fb8ff/water
Bouncy Bomb :: A wide blast that leaves springy rubber behind. :: ball|b(46,15,1.5),wait(5),build(coat,60,0,rubber)
`],
  ['Chaos', '#c084fc', 'plasma', `
Chaos Grenade :: Detonates a jumble of random weapon effects. :: ball|b(18,10),chaos(3) :: #ff6fd8/firework
Tar Ball :: A sticky explosion that coats and buries in tar. :: ball|hit(40,25),build(mound,60,40,tar),build(coat,60,0,tar) :: #4b5563/dirt
Lightning Strike :: Calls a barrage of lightning down from the sky. :: look=zap prox=60|b(30,25),strike(lightning,10,18,10,70) :: #a5b4fc/electric
Acid Rain :: A cloud of acid rain eats into the ground. :: bead|rain(acid,50,3,80),cloud(60,120,1,0.1) :: #8dff3a/acid
Porcupine :: Fires a burst of quills that pierce cover. :: spike prox=50|rays(14,8,80,2),burst(radial,10,5,0,{line spike pierce=8 fuse=18|b(7,5)}) :: #fbbf24/fire
`],
  ['Power', '#60a5fa', 'electric', `
Power Grid :: Sets up a grid of crackling electric nodes. :: look=zap|orbit(6,40,3,90),zap(90,10,6)
Shadow Blast :: A dark shockwave that hurts without digging. :: ghost|flash(60,50),rep(4,5,{hit(40,6,0.5)}) :: #818cf8/plasma
X-Ray Cannon :: Sixteen rays that pass straight through terrain. :: n=16 gap=2 jit=2 line ghost look=bullet|hit(14,7,0.3) :: #a7f3d0/plasma
Bazooka :: A slow, straight rocket with an enormous blast. :: line look=missile v=0.8 size=5 fuse=300|b(80,120,2) :: #f97316/fire
Lucky Shot :: Cuts a notch, then releases homing shots. :: clover|cut(shaft,10,50),b(20,20),burst(up,2,3,0,{look=missile home=160|b(14,10)}) :: #4ade80/firework
Shelter :: Builds a rubber shelter around your own tank. :: self|build(dome,32,0,rubber) :: #f472b6/dirt
Fire + Ice :: Burns and freezes at the same time. :: bead|flow(fire,12,4,140,2.5),pel(30,3,150,glass) :: #fb7185/fire
Anvil :: Drops a crushing anvil that flattens the ground. :: anvil g=1.3 size=6|hit(30,40,1.5),cut(pit,22) :: #94a3b8/dirt
Flare :: Hangs in the air and sheds burning flares. :: air=50|hit(20,8),burst(down,3,1.5,10,{star g=0.6 home=120|b(22,22)}) :: #fb923c/fire
Super Flare :: A brighter flare that sheds twice as many charges. :: air=100|hit(20,10),burst(rain,6,1,6,{star g=0.5|b(18,18)}) :: #f43f5e/firework
Fracture :: Splits the ground open in jagged cracks. :: rock|cut(crack,6,120),chain(down,3,12,10,14,5) :: #d6a46b/dirt
Claymore~ :: Sprays a cone of shrapnel forward. :: spike prox=40|burst(seek,16,7,0,{line fuse=14 look=bullet size=2|hit(10,6,0.4)}) :: #facc15/fire
Phantom :: Ghosts drift through terrain to haunt the nearest tank. :: ghost prox=60|swarm(8,7,160,1) :: #e2e8f0/plasma
Earth Mover :: Wipes away a gigantic section of the map. :: look=bomb size=6|b(150,0) :: #d97706/dirt
Flak :: Fills the sky with a dense barrage of flak. :: n=30 gap=1 jit=6 line v=0.9 fuse=90 look=bullet size=2|burst(radial,2,3,0,{fuse=8 size=1.5|b(6,4,0.2)}) :: #fdba74/fire
`],
  ['Super', '#f43f5e', 'fire', `
Fireball :: A raging fireball that blazes with each bounce. :: look=fire size=6 b=10 spring=0.85 onb={hit(34,12,0.6),b(8,0)}|hit(45,25) :: #ff7a2a
Flea Circus :: Fifteen leaping fleas that bite their way forward. :: n=15 jit=8 gap=1 look=spark size=2|burst(forward,1,4,0,{b=3 look=spark size=1.8|hit(14,6)}) :: #fda4af/firework
Super Star :: A homing star that drills a narrow hole and spirals on. :: star home=140|b(18,20),cut(shaft,14,70),orbit(3,25,4,90),swarm(6,4,90,1) :: #fde047/firework
Drillers :: Fifteen drills that bore toward the enemy. :: n=12 jit=5 gap=1 spike dig=seek dt=80 dr=4|b(12,8) :: #cbd5e1/dirt
Gamma Blaster :: A stream of gamma rays that homes through solid ground. :: n=24 gap=1 jit=10 line ghost home=400 look=bullet size=2.2 fuse=160|hit(12,4,0.2) :: #86efac/plasma
`],
  ['Gravity', '#a78bfa', 'plasma', `
Gravity Well :: Drags tanks inward and gnaws at the ground. :: ring|pull(160,120,4) :: #a78bfa
Hot Potato :: Grows more dangerous the longer you juggle it. :: ball b=4 onb={b(14,8)}|b(70,50,1.5),wait(6),b(50,30) :: #f59e0b/fire
Funnel :: Builds a rubber funnel that traps particles around a tank. :: build(funnel,90,120,rubber),cut(shaft,14,40) :: #f472b6/dirt
Crazy Wall :: Two walls with a crazed ball ricocheting between them. :: build(walls,36,110),wait(20),burst(up,1,5,0,{ball b=25 spring=1 fuse=200 onb={hit(12,3,0.2)}|hit(12,6)}) :: #e879f9/firework
Burnt Popcorn :: Popcorn that leaves fire wherever it pops. :: ball b=6 onb={flow(fire,3,4,90,1.5),burst(up,1,3,0,{ball b=2 size=2|flow(fire,2,3,70,1)})}|flow(fire,6,4,100) :: #fb923c/fire
`],
  ['Fireworks', '#ff6fd8', 'firework', `
Fireworks :: Clusters of shells burst into sparkling fireworks. :: star|burst(up,7,5,6,{star apex|burst(radial,6,3,0,{star fuse=40 size=1.8|b(8,7,0.2)})})
Super Nova :: Erupts into expanding waves of cosmic energy. :: star prox=50|rep(4,10,{chain(ring,10,12,5,40,1),flash(50,8)}) :: #c4b5fd/plasma
Great Wall :: Raises a towering wall all the way to the sky. :: build(wall,20,320) :: #c8a27a/dirt
Snowblower :: Blasts a heap of snow across the field. :: rain(snow,20,0,40),build(mound,80,40,ice),pel(30,0,80,snow) :: #e0f2fe/ice
Lava Cannon :: Drives a lava charge underground and bursts it open. :: dig dt=40|b(16,25),flow(lava,20,4,150,3) :: #ff4d1a/fire
Solar Flare :: A blazing stream of solar particles. :: n=40 gap=1 jit=6 line v=0.7 fuse=80 drag=0.004 size=2|b(6,4,0.2) :: #fbbf24/fire
10 Shot :: Ten shells fired in a wide fan. :: n=10 sp=1.2 size=2.4|b(20,11) :: #facc15/fire
Stinger :: A swarm of tiny stinging shots. :: n=30 gap=1 jit=5 spike size=2|b(9,4,0.2) :: #fde047/fire
Mega Reaction :: A runaway chain of large explosions. :: chain(scatter,18,34,9,70,4),b(30,10) :: #f472b6/fire
Ant Farm :: Releases tunneling ants that scurry toward tanks. :: prox=80|burst(down,10,2.5,0,{spike dig=seek dt=90 dr=3|hit(14,8)}),build(mound,30,20) :: #a16207/dirt
Sonic Blast~ :: A rippling shockwave of sound through the earth. :: ring prox=40|rep(6,6,{flash(60,9,electric)}),chain(ring,8,8,0,40,1) :: #67e8f9/electric
Rockslide :: A tumbling cascade of heavy rocks. :: rock|burst(up,14,3,2,{rock b=3 roll=down t=50|hit(14,6,0.8)}),build(rubble,50) :: #a8a29e/dirt
Lightning Rod :: Plants a rod that draws down a heavy bolt. :: spike|build(wall,6,40,metal),wait(25),strike(lightning,3,24,25,12),zap(80,10,3) :: #93c5fd/electric
Star Dust :: Drifting, bouncing motes of starlight. :: star prox=80|orbit(8,30,2,80),burst(radial,12,2.5,0,{star b=10 g=0.3 fuse=120 size=2|b(8,4,0.2)}) :: #fde68a
Water Balloons :: Six balloons that splash a torrent of water. :: n=6 sp=1.5 gap=3 bubble|hit(25,10),flow(water,6,3,120,2) :: #38bdf8/water
`],
  ['Snowball', '#bae6fd', 'ice', `
Snowballs :: Ten snowballs that roll downhill and splat. :: n=10 jit=3 gap=2 ball roll=down t=40|hit(16,15),build(ball,6,0,ice)
Sledgehammer :: A crushing hammer blow that smashes a wide pit. :: hammer size=6|hammer(2,24,20),cut(bowl,50),hit(30,15) :: #94a3b8/dirt
Collide-o-scope~ :: Eight homing prisms that careen off each other. :: n=8 sp=1 crystal b=10 home=150 fuse=200|b(12,8,0.4) :: #e879f9/firework
Neon Blast :: A neon flash that pulses outward. :: ring|b(25,10),rep(5,5,{flash(45,8)}) :: #22d3ee/plasma
Island :: Carves a ring around a tank and leaves it on an island. :: ring|cut(island,40,14) :: #fbbf24/dirt
`],
  ['Gold', '#fbbf24', 'fire', `
Golden Bullet :: A hail of weak rounds. One golden bullet packs a huge punch. :: n=20 gap=2 jit=4 look=bullet size=2|b(6,3,0.2),lucky(50,110,0.12)
Melt Down :: A meltdown that spews lava and leaves a deep crater. :: cut(bowl,40),hit(30,20),wait(20),rep(3,15,{flow(lava,8,4,140,3)}) :: #ff4d1a
Streamers :: A cloud of bouncing streamers. :: n=30 gap=1 jit=8 feather b=4 size=2.2|b(8,4,0.2) :: #f472b6/firework
Mass Driver :: Shoots a slug skyward that sends an asteroid crashing down. :: look=missile prox=60|strike(meteor,1,90,110,0) :: #94a3b8
Molten Plastic :: Three globs that spread sticky plastic. :: n=3 sp=3 bead|flow(mud,8,3,100,2.5,rubber),hit(14,8) :: #f9a8d4
Spinner :: Spinning blades whirl outward through the ground. :: saw prox=80|b(28,20),orbit(10,55,4,90),cut(spiral,60) :: #e2e8f0/plasma
Flying Discs :: A flight of zapping discs. :: n=15 gap=2 jit=6 ring prox=50 size=3|zap(70,4) :: #67e8f9/electric
Phaser :: Three instant phaser beams. :: beam(22,3,0,3,1,laser,1.5) :: #f87171/plasma
Shredder :: Tears into a nearby tank and shreds the ground. :: saw prox=100|hit(24,40,1.2),burst(up,6,3,0,{saw b=1|hit(12,8)}),cut(crack,4,60) :: #cbd5e1/plasma
Aqua Bomb :: Bursts into a flood of water. :: bead prox=70|flow(water,36,4,170,3) :: #38bdf8/water
Tunnel :: Drills a long, narrow tunnel ahead of your tank. :: self|cut(tube,16,700) :: #b9875a/dirt
Lava :: Spills a flood of searing lava. :: bead|hit(28,30),flow(lava,30,5,180,2.5) :: #ff4d1a
Bouncy Ball :: Bounces and coats each landing with rubber. :: ball b=6 onb={build(ball,14,0,rubber),hit(16,8)}|b(24,30) :: #f472b6/firework
Laser Strike :: A beam that keeps firing pulses into the target area. :: rep(10,6,{zap(80,6,1,laser)}) :: #f87171/plasma
Whiplash~ :: Whips out a flurry of homing lashes. :: blade prox=120|burst(seek,12,5,2,{line blade home=200 pierce=6 fuse=60|b(8,6)}) :: #c084fc/plasma
`],
  ['Fuzz', '#f9a8d4', 'plasma', `
Fuzz Ball :: A fuzzy ball that sheds homing fuzz as it bounces. :: bubble b=8 onb={swarm(2,4,60)}|b(14,20)
Burning Rubber :: Leaves behind a slick of flaming rubber. :: flow(fire,14,4,140,2.5),flow(mud,12,2,110,2,rubber) :: #fb7185/fire
Side Kick :: Kicks a tank sideways and flings off secondary rounds. :: hit(25,25,2.5),shove(push,50,7),burst(forward,4,4,0,{b=4|b(18,10)}) :: #fbbf24/fire
Blockade :: Throws up a wall of debris. :: build(rubble,60),build(wall,30,80) :: #a8a29e/dirt
Stun Gun :: A small, precise round with a big jolt. :: look=bullet direct|hit(16,60,0.6) :: #7dd3fc/electric
`],
  ['Tornado', '#94a3b8', 'plasma', `
Tornado :: A wandering tornado hurls tanks into the sky. :: vortex|field(tornado,40,180,4)
Thor's Hammer :: Hammers the target with lightning. :: hammer prox=80|b(22,40),strike(lightning,4,16,10,30) :: #93c5fd/electric
Stampede~ :: Charges across the terrain, trampling as it goes. :: roll=fwd t=160 emit=10{hit(14,5,0.5)}|hit(20,25,2) :: #d6a46b/dirt
Hot Coals :: Scatters a shower of glowing coals. :: n=20 gap=1 jit=8 rock size=2.4 b=2|flow(fire,1,5,140,1) :: #ff6a2a/fire
Fizz Bombs :: Fifteen fizzing bombs that leave a toxic haze. :: n=10 gap=2 jit=6 bubble|hit(14,4),cloud(18,70,1,0.1) :: #a3e635/acid
Graviton :: A massive gravity core that draws in orbiting motes. :: ring prox=80|b(50,70),swarm(16,4,100) :: #a78bfa
Shield :: Wraps your tank in a rubber shield. :: self|build(dome,30,0,rubber) :: #f472b6/dirt
Firefly :: Fireflies phase through dirt and burn the nearest tank. :: swarm(16,5,170,1) :: #bef264/fire
Glue Storm :: Buries the area under a storm of glue. :: build(mound,80,40,glue),flow(goo,16,2,90,3,glue),stick :: #d9f99d/dirt
Glue Gun :: Squirts damaging glue across the field. :: prox=80|flow(goo,20,4,120,2.5,glue),stick :: #bef264/acid
Run 'n' Gun :: Sprays bullets in flight and bounces onward. :: b=3 emit=10{burst(aim,2,5,0,{look=bullet size=2|b(7,5,0.3)})}|b(40,30) :: #fcd34d/fire
Scorcher :: Crawls along the ground leaving a trail of fire. :: roll=fwd t=140 emit=5{flow(fire,1,4,80,0.5)}|flow(fire,8,4,100) :: #ff7a2a/fire
Saucer Attack :: Saucers cruise overhead and bombard tanks below. :: n=2 gap=20 saucer drop size=6|b(40,60,1.5),turret(laser,8,8,160,5,60) :: #5eead4
Tractor Beam :: Lifts a nearby tank and drags it through the air. :: ring|pull(120,90,3),shove(up,100,6,10) :: #86efac
Smoke Bomb :: A bouncing cloud of choking smoke. :: b=3 onb={cloud(30,70,1,0.2)}|cloud(45,110,2),flow(fire,4,3,70) :: #9ca3af/dirt
`],
  ['Nano', '#2dd4bf', 'electric', `
Nanobots :: A cube releases a cloud of zapping nanobots. :: cube|swarm(12,5,140),zap(80,5,5)
Phase Missile :: Phases through hills and grows stronger as it travels. :: line ghost look=missile home=200 v=0.8 fuse=200|b(40,70) :: #c084fc/plasma
Gyro Glue :: Three spinning globs of stinging glue. :: n=3 sp=3 ring|flow(goo,8,3,100,2,glue),stick :: #d9f99d
Warp Gate :: Opens a gate that spews homing shots. :: ring|turret(missile,12,6,240,6,30) :: #818cf8/plasma
Tesla Coil :: Erects a coil that throws bolts of lightning. :: build(wall,10,50,metal),wait(20),zap(130,12,6),strike(lightning,2,16,10,20) :: #93c5fd
`],
  ['Magic', '#e879f9', 'firework', `
Magic Beans :: Beans sprout into tall walls around the target. :: n=8 gap=2 jit=4 clover|hit(18,6),wait(30),build(wall,5,70,leaf) :: #4ade80
Grab Bag :: Pulls out a random weapon effect. :: cube|chaos(1)
Railgun :: Twenty hypersonic slugs fired dead straight. :: n=20 gap=1 line v=2.4 look=bullet size=2|b(10,5,0.3) :: #7dd3fc/plasma
Sand Storm :: A rolling storm of sand that buries what it passes. :: cloud(50,140,3,1.2),build(mound,60,25) :: #e5c07b/dirt
Lemon :: A lemon. It does almost nothing. :: ball|b(6,1) :: #fde047/fire
`],
  ['Acid', '#a3e635', 'acid', `
Acid Bombs :: Seven bombs that splash acid wherever they bounce. :: n=7 sp=1.5 bead b=3 onb={flow(acid,2,3,80,1)}|flow(acid,4,3,90)
Chroma Blaster :: Eighteen colorful bouncing rounds. :: n=18 gap=1 jit=5 star b=2 size=2.4|b(10,6,0.3) :: #ff6fd8/firework
Cauldron :: A cauldron rises and boils over with acid. :: build(ball,25,0,tar),cut(pit,18),rep(4,12,{flow(acid,8,4,140,2)})
Zipper :: Ten zipping shots that pass through cover. :: n=10 gap=3 line ghost look=bullet fuse=180|b(12,10,0.8) :: #fde047/plasma
Bubble Wrap :: Encases the target in rubber bubbles. :: bubble|build(ring,30,0,rubber),build(rubble,40,0,rubber) :: #e0f2fe/plasma
Chalk Dust :: Choking clouds of chalk dust. :: n=4 sp=2|b(8,10),cloud(35,110,2,0.4) :: #f1f5f9/dirt
Mower~ :: A spinning mower shreds the ground around it. :: saw|b(20,10),field(grind,50,120,4),chain(scatter,16,6,3,40,3) :: #cbd5e1/plasma
Trailblazer~ :: Blazes a trail of bouncing bursts. :: b=6 onb={burst(up,2,3,0,{b=3 size=2|b(7,5)})}|b(16,15) :: #fb923c/fire
Bulldozer :: Levels the terrain in front of your tank. :: self|cut(strip,10,500) :: #facc15/dirt
Lead Balloon :: Flies erratically and lands with a colossal blast. :: bubble size=6 wob=0.6 g=0.9 v=0.95|b(85,120,2) :: #64748b/nuke
Dive Bomb :: Hovers over the target and dives repeatedly. :: air=90|burst(up,4,2,8,{look=missile home=250|b(16,18)}) :: #f87171/fire
Toaster~ :: A widespread scorch that burns a huge area. :: flash(120,50,fire),chain(scatter,10,10,0,80,3) :: #fb923c/fire
Time Bomb :: Bounces around, then detonates on a timer for big points. :: cube b=20 spring=0.6 fuse=200|b(42,80,1.5) :: #f43f5e/fire
Burn Barrel :: Rolls downhill and bursts into flame. :: barrel roll=down t=150|b(35,30),flow(fire,12,4,120) :: #ff7a2a/fire
Char :: A drizzle of scorching droplets. :: n=30 gap=1 jit=8 bead size=2|b(5,2,0.2),flow(fire,1,2,90,0.5) :: #f97316/fire
`],
  ['Rocket', '#f87171', 'fire', `
Pop Rocket :: Tunnels in and pops a tank high into the air. :: look=missile dig dt=40|shove(up,60,9,40)
Sky Strike :: Calls a precise salvo down from the sky. :: strike(missile,5,20,28,15) :: #fbbf24
Power Washer :: Blasts the area with a high-pressure jet. :: bead|b(18,40),rep(8,6,{flow(water,3,4,100,3),chain(scatter,2,5,2,30,1)}) :: #38bdf8/water
Cheap Shot~ :: A sneaky point-blank strike. :: line look=bullet direct|hit(20,30,0.5) :: #94a3b8/tiny
Blackout~ :: Smothers the area in darkness and debris. :: cloud(70,140,2,0),build(mound,50,20,tar) :: #1f2937/dirt
`],
  ['Laser', '#ff4d6d', 'plasma', `
Space Laser :: Summons a beam from orbit that sweeps the target area. :: strike(laser,12,12,8,50) :: #f87171
Bunker Buster :: Drills through cover and levels what's underneath. :: look=missile dig=seek dt=60 dr=5|b(70,35,1.5) :: #f97316/fire
Bushwhack~ :: Sprouts a thicket of lashing thorns. :: clover|chain(scatter,20,6,4,50,2),build(spike,50,30,leaf) :: #4ade80/dirt
Repeater :: Hammers the same spot with repeated downward strikes. :: rep(12,6,{strike(missile,1,12,9,6)}) :: #facc15/fire
Puddle Jumper :: Leaps from puddle to puddle, splashing as it goes. :: bead b=5 onb={flow(water,4,4,90,1.5),hit(14,6)}|b(25,35) :: #38bdf8/water
Elevator :: Raises the nearest tank up on a column of earth. :: build(tower,34,110) :: #c8a27a/dirt
Breakout :: Blasts a path out and launches your tank across. :: self|cut(cone,40,220),jump(1.2) :: #fb923c/fire
Orbiter~ :: An orbiting satellite zaps anyone below. :: saucer|orbit(4,60,6,120),zap(110,8,3) :: #93c5fd/electric
Bouncy Tunnel :: Carves a rubber-lined tunnel ahead. :: self|cut(tube,14,400),wait(2),me({build(coat,40,0,rubber)}) :: #f472b6
Barrage :: Marks a spot for a homing missile barrage. :: hit(14,15),strike(missile,7,18,18,40) :: #fbbf24/fire
Fire Hose :: Sprays a steady jet of water. :: rep(10,5,{flow(water,3,4,110,2)}) :: #4fb8ff/water
Bumpers :: Tall rubber bumpers flank the target. :: build(walls,50,250,rubber) :: #f472b6/dirt
Web :: Spins a sticky web that snares and stings. :: look=spider|build(ring,26,0,glue),swarm(6,6,100),stick :: #e2e8f0
Blowtorch :: A continuous jet of searing flame. :: n=30 gap=1 g=0.3 v=1.5 look=fire size=2.5|hit(8,3),flow(fire,1,4,70,0.5) :: #ff7a2a/fire
Mudslide :: Unleashes a slide of heavy mud. :: rock|b(14,20),burst(up,10,2.5,2,{rock b=4 size=3|build(ball,6),hit(10,4)}),flow(mud,12,2,100) :: #9a6b3f/dirt
`],
  ['Party', '#ff6fd8', 'firework', `
Party Popper :: Pops into a party of homing confetti. :: prox=100|b(22,25),burst(radial,6,3.5,0,{star home=150 b=2|b(10,12)}),pel(20,2,100,candy)
Torpedo :: A straight-running torpedo that bores through hills. :: line look=missile pierce=60 dr=6 size=5 fuse=220|b(70,70,1.5),flow(water,10,3,100) :: #38bdf8/water
Dazzler :: Dazzling bursts that reach tanks through cover. :: rep(6,5,{flash(45,15)}) :: #fef08a
Trick Shot :: Bounces around until it finds its target. :: ball home=150 b=10 fuse=260 direct|hit(20,70,1.2) :: #a5f3fc
Glue Stick :: Raises a wall of sticky, stinging glue. :: flow(goo,14,5,120,2,glue),wait(50),build(wall,10,110,glue) :: #d9f99d
`],
  ['Blast', '#fb923c', 'fire', `
Bubble Blast :: Releases a swarm of drifting bubbles. :: bubble|burst(radial,16,3,1,{bubble g=0.25 b=8 fuse=140 size=3|hit(12,5,0.3)}) :: #7dd3fc/plasma
Spectra Laser :: A prism hangs midair and fires rainbow lasers. :: crystal air=120|turret(laser,12,5,260,7,0) :: #ff6fd8/firework
Leap Frog :: Your tank hops forward, zapping as it goes. :: self|jump(0.7,0,3),rep(6,15,{me({zap(120,6)})}) :: #4ade80/electric
Cluster Bombs :: Seven cluster bombs that scatter homing bomblets. :: n=5 sp=2 look=bomb|b(20,8),burst(up,3,3,0,{home=100 size=2|b(8,6,0.2)})
Showdown~ :: Raises cover and squares off both tanks. :: build(wall,14,60),foe({lift(foe,60)}),me({lift(me,60)}) :: #c8a27a/dirt
Corkscrew :: Corkscrews a narrow shaft into the ground. :: saw|hit(20,30),cut(shaft,16,110),wait(20),cut(spiral,25) :: #cbd5e1/dirt
Booster Rocket :: Flies your tank to wherever the rocket lands. :: look=missile|leap(1),wait(60),me({land(40,30)})
Hedge :: Grows a prickly hedge along the ground. :: clover|hit(15,15),build(forest,70,30,leaf),flow(mud,8,2,70,2,leaf) :: #22c55e/dirt
Quicksand :: Drags a tank down into shifting sand. :: hit(30,20),sink(60),wait(30),build(coat,60,0,glue) :: #e5c07b/dirt
Laser Tracer :: Twenty-one straight ranging beams. :: trace(11,1) :: #67e8f9/plasma
Shock Wave :: A crackling wave that races along the ground. :: look=zap|chain(wave,16,10,6,14,3),rep(4,12,{zap(70,5)}) :: #a5b4fc/electric
Gummy Worms :: Wriggling worms that leave gooey trails. :: burst(down,6,2.5,0,{look=worm dig=arc dt=60 dr=4|hit(14,12),build(coat,12,0,rubber)}) :: #f472b6/firework
Jump Rope :: A spinning rope that lashes everything in its arc. :: ring|orbit(6,50,4,90),rep(3,20,{hit(24,8,0.4)}) :: #fde047/plasma
Super Funnel :: A bigger, bouncier funnel to catch fire. :: build(funnel,130,160,rubber),cut(shaft,16,50) :: #f472b6/dirt
Bunker :: Digs your tank into a reinforced bunker. :: self|build(dome,30,0,rubber),build(walls,44,40) :: #94a3b8/dirt
`],
  ['Ice', '#7dd3fc', 'ice', `
Ice Crush :: Crushes the target under a pile of shattering ice. :: crystal|chain(wave,10,12,6,14,3),pel(30,2,120,glass),build(rubble,40,0,ice)
Liquid Nitrogen :: A flood of freezing liquid that hardens the ground. :: bead|flow(water,30,5,170,2.5,ice)
Flash Freeze :: Instantly freezes the area in a burst of frost. :: crystal b=1|hit(24,20),rep(3,8,{flash(45,10,ice)}),build(coat,60,0,ice),pel(20,2,100,glass)
Avalanche :: Sends a thundering avalanche down the slope. :: burst(forward,14,2.5,2,{ball roll=down t=60 size=3|hit(14,6,1),build(ball,6,0,ice)})
Snowdrift :: Piles up a deep drift of snow. :: rain(snow,40,5,50),wait(40),build(mound,90,50,ice)
`],
  ['Fire', '#ff7a2a', 'fire', `
Bonfire :: Lights a roaring bonfire that keeps burning. :: build(mound,25,15),rep(6,15,{flow(fire,4,4,90,2)}),cloud(30,110,2,0)
Eruption :: The ground erupts in a spray of lava and fire. :: hit(14,10),rep(4,12,{flow(lava,6,4,140,4)}),cut(shaft,8,40)
Blaze :: Flames spread rapidly across the ground. :: hit(14,10),burst(up,2,1.5,0,{look=fire roll=fwd t=90 emit=6{flow(fire,1,4,70,0.5)}|flow(fire,3,4,80)}),flow(fire,10,4,130,3)
Heat Lamp :: A lamp hovers overhead and beams down intense heat. :: air=90|turret(laser,14,6,140,6,0),cloud(30,90,2,0)
Zinger :: A darting firebolt that seeks out a tank. :: look=fire home=220 v=1.1|hit(20,40,1.5)
`],
  ['Space', '#818cf8', 'plasma', `
Space Cannon :: Calls down fire from an orbiting cannon. :: strike(laser,10,14,10,30),wait(90),strike(laser,1,30,30,0)
Pulsar :: Pulses out homing sparks while it bounces. :: star b=5 onb={swarm(2,4,60)}|b(25,35)
Scrambler :: Scrambles a swarm of seekers out of cover. :: hit(22,15),swarm(12,5,110,1)
Laser Grenade :: A grenade that sprays lasers. :: ring b=1|hit(10,10),rays(8,8,100,2),zap(100,5,4,laser) :: #f87171
Gyrobots :: Four spinning robots that hunt tanks. :: n=4 sp=2 ring home=180 b=1|b(14,12)
Badger :: Four badgers burrow through the ground. :: n=4 sp=2 dig=seek dt=80 dr=5|b(10,12),build(ball,5) :: #a16207/dirt
Pot o' Gold :: Spills a shower of golden coins. :: cube|hit(14,20),pel(50,3,180,gold) :: #fbbf24/firework
Crackdown~ :: Rains down a punishing cascade of strikes. :: chain(wave,14,8,5,10,3),strike(lightning,6,10,6,60) :: #a5b4fc/electric
Glacier :: A crawling glacier of ice. :: crystal roll=fwd t=120 emit=8{build(ball,8,0,ice),hit(12,3,0.2)}|build(mound,60,30,ice),pel(20,2,120,glass) :: #bae6fd/ice
Paddle Ball :: Bats a homing ball back and forth at the target. :: ball prox=80|tether(8,4),burst(seek,3,4,6,{line ball home=200 b=6 fuse=100|hit(16,10)}) :: #f472b6/firework
Tidal Wave :: A huge wave sweeps across the land. :: bead|field(wave,50,120,3),flow(water,30,3,160,4) :: #38bdf8/water
Pounder :: Pounds the ground with repeated strikes. :: hammer|hammer(8,14,12) :: #94a3b8/dirt
Frostbite :: Frost creeps out in both directions. :: crystal|hit(20,10),chain(wave,12,6,3,14,4),flow(water,12,2,100,2,ice) :: #bae6fd/ice
Explode-a-Tron :: A machine that sets off ever-bigger explosions. :: turret|chain(scatter,14,18,7,30,5),wait(75),b(32,15) :: #f97316/fire
Excavator~ :: Digs out a large pit with a heavy blow. :: cut(bowl,60),hit(40,30,1.5) :: #facc15/dirt
`],
  ['Plasma', '#c084fc', 'plasma', `
Plasma Orb :: Encloses a tank in a crackling orb. :: build(ring,40,0,metal),wait(10),rep(4,10,{zap(60,12)})
Bubble Gun :: A stream of floating bubbles. :: n=16 gap=1 jit=3 g=0.6 bubble|burst(up,1,1.5,0,{bubble g=0.05 drag=0.02 home=160 prox=12 fuse=160|hit(12,6,0.3)}) :: #7dd3fc
Star Cruiser :: Cruises the terrain launching seeking stars. :: star roll=fwd t=160 emit=12{burst(seek,1,4,0,{star home=200 fuse=80|hit(10,4,0.3)})}|b(18,15) :: #fde047/firework
Lock Box :: Locks a tank inside a rubber box. :: cube|hit(20,20),build(box,28,40,rubber) :: #f472b6
Carbon Crawler :: Crawlers leave burning, sooty trails. :: roll=fwd t=140 emit=6{flow(fire,1,4,90,0.5,tar)}|cloud(30,80,2),flow(fire,6,4,90) :: #78716c/fire
`],
  ['Energy', '#22d3ee', 'electric', `
Energy Spike :: Crawls along zapping anything it passes. :: spike roll=fwd t=140 emit=8{zap(70,4)}|zap(80,10,2)
Laser Net~ :: Casts a net of crisscrossing lasers. :: rep(3,12,{rays(8,5,70,2)}),zap(80,6,3,laser) :: #f87171/plasma
Tachyon Beam~ :: A burst of faster-than-light homing beams. :: ring prox=100|flash(30,10),swarm(10,6,100,1),zap(110,8,2,laser) :: #a78bfa/plasma
Fire Wall :: Raises a blazing wall of fire. :: rep(5,10,{flow(fire,4,5,100,2)}),wait(50),build(wall,12,80,tar) :: #ff7a2a/fire
Freeze Ray :: Burying blasts of frost coat the target in ice. :: n=12 gap=2 line jit=2 crystal|hit(12,4,0.2),build(mound,20,10,ice) :: #bae6fd/ice
Buzzbots :: Crawling robots release buzzing drones. :: saw roll=fwd t=100 emit=15{swarm(2,4,70,1)}|swarm(6,5,90) :: #facc15
Wildfire :: Flames race toward the nearest tank. :: look=fire|flow(fire,10,4,130,3),swarm(6,5,110),chain(wave,10,8,4,14,3) :: #ff6a2a/fire
Robotic Worm :: A robotic worm that tunnels and strikes. :: dig=arc dt=110 dr=6 emit=15{hit(12,4,0.2)}|b(22,30) :: #94a3b8/dirt
Hot Spring :: A steamy spring bubbles up from below. :: cut(shaft,10,40),rep(5,10,{flow(water,5,4,120,2.5)}),cloud(30,100,2,0) :: #38bdf8/water
Mirror Ball :: A disco ball that throws dazzling beams. :: ball|hit(24,25),rep(4,10,{rays(10,4,90,0)}),orbit(5,40,3,60) :: #f0abfc/firework
Twist Rockets :: Spiraling homing rockets. :: n=7 gap=3 jit=6 look=missile home=180 wob=3|b(20,14) :: #fb7185/fire
Black Forest :: Grows a dark, smoking forest. :: build(forest,80,80,tar),cloud(50,110,3,0.4) :: #57534e/dirt
Rubber Paint :: Paints the ground with bouncy rubber. :: bead|hit(10,10),flow(paint,20,3,120,3,rubber) :: #f472b6/firework
Yo-yo~ :: Swings out and snaps back for a hard hit. :: ring|b(18,10),wait(20),b(20,40,1.3) :: #f43f5e/plasma
Cavern :: Hollows out an underground cavern. :: cut(cave,50,60),cut(shaft,10,40),hit(30,10) :: #b9875a/dirt
`],
  ['Toy', '#f472b6', 'firework', `
Toy Hammer :: Squeaky hammer blows leave rubber-lined craters. :: hammer b=2 onb={hit(20,12,1.2),wait(1),build(coat,22,0,rubber)}|hammer(3,16,10),wait(45),build(coat,26,0,rubber)
Glitter Gun :: Sprays glittering specks that seek out tanks. :: star prox=100|swarm(14,3,110,1),pel(20,1,100,candy),build(rubble,30,0,candy)
Beach Ball :: A big bouncing beach ball that knocks tanks around. :: ball size=7 b=4 onb={hit(25,12,1.5)}|hit(30,20,1.8)
Bounce House :: Builds a bouncy rubber house around your tank. :: self|build(box,30,40,rubber)
Lollipop :: Plants a giant candy lollipop. :: b(16,12,0.5),pel(24,4,110,candy),wait(40),build(lollipop,28,80,candy)
`],
  ['Cyclone', '#5eead4', 'plasma', `
Cyclone :: A whirling cyclone that hunts down tanks. :: vortex|field(tornado,50,160,4),orbit(6,40,3,100)
Slingshot~ :: Leaps forward and launches a heavy shot. :: line look=bomb|b(32,60)^jump(0.6) :: #fbbf24/fire
Hot Seat :: Sets the ground under a tank ablaze. :: hit(22,10),rep(5,12,{flow(fire,3,4,90,0.8)}),build(coat,30,0,tar) :: #ff7a2a/fire
Rapids :: Rushing water cuts a channel through the land. :: bead|flow(water,24,3,160,4),chain(line,10,8,4,14,4) :: #38bdf8/water
Slammer :: Slams the target from above. :: hammer|hammer(6,12,10) :: #94a3b8/dirt
Blender :: A whirling blender that chops up the ground. :: saw|field(grind,40,110,3),cut(spiral,40),chain(scatter,14,5,3,30,4) :: #cbd5e1
Robot Blimps :: Four blimps float overhead and drop charges. :: n=4 sp=3 saucer air=80|turret(bomb,4,10,200,14,0) :: #a5b4fc
Slime Ball :: A wobbling slime ball that oozes slime. :: bubble|flow(goo,18,5,130,2.5),hit(14,10) :: #a3e635/acid
Paintball Gun :: Eighteen colorful paintballs. :: n=18 gap=2 jit=4 ball size=2.4|b(6,5,0.2),build(coat,8,0,candy) :: #ff6fd8/firework
Whirlwind :: A whirlwind that lifts tanks skyward. :: vortex|field(tornado,40,100,3),shove(up,80,8,20)
Phoenix :: A blazing phoenix that rises and burns again. :: feather|flow(fire,10,4,120,3),wait(40),burst(up,1,5,0,{feather apex|burst(radial,8,3,0,{look=fire|flow(fire,2,4,90,1.5)})}),flow(lava,8,4,120) :: #fb923c/fire
Sneak Attack :: Burrows up from beneath the enemy. :: under|b(18,40,1.5) :: #a16207/dirt
Pipeline :: Cuts a narrow pipeline and fills it with water. :: cut(shaft,12,90),flow(water,14,4,140,1) :: #60a5fa/water
Magnet :: Magnetically drags a nearby tank in and blasts it. :: ring|pull(140,60,2),wait(60),b(40,45) :: #f87171/electric
Super Magnet :: A powerful magnet with a massive final blast. :: ring|pull(220,80,2),wait(80),b(75,80,1.5) :: #f43f5e/electric
`],
  ['Quantum', '#a5b4fc', 'plasma', `
Quantum Cube :: Releases a swarm of bullets that home through solid ground. :: cube|b(22,20),swarm(18,4,150,1)
Missile Turret :: Sets up a turret that fires low-damage, high-kick missiles. :: turret|turret(missile,12,8,300,8,10) :: #fbbf24/fire
Ion Cannon :: A bouncing shell unleashes a wide beam that bores down. :: crystal b=2|b(20,10),chain(down,14,20,8,12,3) :: #67e8f9
Backtrack :: A direct hit flings the enemy. Your tank recoils either way. :: look=bullet direct|hit(20,60,3)^jump(0.8,1) :: #e2e8f0/tiny
Oil Slick :: A leaky barrel rolls downhill, then a match sets it ablaze. :: barrel roll=down t=120 emit=4{flow(oil,1,0,60,0.3,tar)}|wait(20),flow(fire,20,5,140,3),cloud(30,80,1) :: #78716c/fire
`],
]
