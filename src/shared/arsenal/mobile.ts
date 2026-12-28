import type { PackSource } from './index'

/**
 * Later mobile-only packs (Puzzle, Battery, Neutron, Twenty, Turbo, Spark,
 * Chasm, Stomper, Booster, Gamma, Danger). Pack membership outside Turbo is
 * mostly inferred, and weapons with no known pack share the Mobile Mix group.
 * A trailing ~ marks approximate behavior.
 */
export const MOBILE: PackSource[] = [
  ['Puzzle', '#f0abfc', 'firework', `
Puzzle Box~ :: Unlocks a puzzle of interlocking blasts. :: cube|chain(cross,12,12,8,16,3),orbit(4,40,4,70)
Sticker Shock~ :: A sticky charge that releases a jolt. :: bead|stick,b(14,10),zap(70,10,4) :: #d9f99d/electric
Charmed~ :: Charms a flock of seekers toward the target. :: clover|swarm(10,6,120) :: #e879f9
`],
  ['Battery', '#fde047', 'electric', `
Battery~ :: Recharges as it bounces, discharging sparks and flames on each landing. :: cube b=4 onb={zap(70,8),flow(fire,2,3,70,1)}|b(28,40)
`],
  ['Neutron', '#86efac', 'plasma', `
Neutron Beam~ :: A dense particle beam that cuts straight through hills. :: beam(70,1,1,6,2)
`],
  ['Turbo', '#38bdf8', 'plasma', `
Turbo Cannon~ :: Rapid energy rounds that bend toward the nearest tank. :: n=4 gap=4 line home=300 look=bullet|b(18,20) :: #22d3ee
Bombs Away~ :: Your tank soars across the map and drops a bomb overhead. :: look=bomb|leap(1),wait(25),burst(down,1,2,0,{look=bomb|land(45,45)}) :: #fbbf24/fire
Boring Missiles~ :: Drill missiles burrow through dirt and come out under tanks. :: n=4 jit=4 gap=4 look=missile dig=seek dt=100 dr=5|b(16,22) :: #fb923c/fire
Crash Dive~ :: Plunges down onto a tank for a devastating impact. :: look=missile drop v=1.1|b(45,90,2),chain(down,3,20,15,14,5) :: #f43f5e/fire
Matter Blaster~ :: Pulls in nearby dirt, then releases one enormous blast. :: ring|pull(110,40,1),cut(pit,30),wait(40),b(75,60,1.5) :: #c084fc
`],
  ['Chasm', '#a78bfa', 'dirt', `
Chasm~ :: Opens a deep rift in the earth that drags tanks down into it. :: b(14,10),cut(vee,60,90),pull(140,50,3),wait(50),b(30,20)
`],
  ['Booster', '#fb923c', 'fire', `
Booster Worm~ :: A jet-propelled borer that chews through ground before detonating. :: look=missile dig dt=100 dr=7 emit=12{b(8,4)}|b(36,35)
`],
  ['Gamma', '#4ade80', 'acid', `
Gamma Goo~ :: Dissolves the ground into a lingering radioactive ooze. :: bead|cut(bowl,30),flow(acid,20,5,170,1.5),cloud(30,110,2,0)
`],
  ['Danger', '#ef4444', 'fire', `
Danger Rope~ :: Catches a tank on a live wire and yanks it your way. :: ring|zap(70,10,2),shove(toward,80,8,20) :: #f87171/electric
Earthquake~ :: Sets off a wide tremor that throws nearby tanks around. :: roar(12) :: #d6a46b/dirt
Fling~ :: Hurls a nearby tank onward in the direction of the shot. :: shove(toss,70,10,30) :: #fb923c
Topsy-Turvy~ :: Spirals the ground into corkscrew cuts and scattered rubble. :: cut(spiral,70),wait(30),build(rubble,50),shove(random,80,5,15) :: #c084fc/plasma
`],
  ['Mobile Mix', '#e2e8f0', 'fire', `
Airburst~ :: Pops above the ground and sprays pellets downward. :: air=70|burst(down,10,4,0,{look=spark size=2|b(10,10,0.4)}) :: #fcd34d
Auto Turrets~ :: Deploys automatic turrets that spray fire around the area. :: turret|turret(bolt,16,3,240,6,8),turret(spray,8,6,200,4,8) :: #94a3b8
Icicles~ :: A fan of ice blades curves in around the target. :: n=6 sp=2 crystal home=180|hit(14,10),build(spike,10,12,ice) :: #bae6fd/ice
Sparkatron~ :: A weaponized gyroscope that sparks off every surface. :: ring b=10 walls onb={zap(60,6)}|b(20,20) :: #93c5fd/electric
Reflex Missile~ :: A missile that reacts instantly to a nearby tank. :: look=missile home=220 v=1.2 prox=40|b(30,40),burst(seek,4,5,2,{line look=missile home=200 fuse=60|b(12,12)}) :: #f87171
Sticks 'n Stones~ :: A scatter of boulders and dynamite that rolls downhill. :: n=6 jit=5 gap=2 rock roll=down t=60|b(18,16) :: #a8a29e
Retreat~ :: Bolts your tank backward and fires on the way out. :: self|jump(1.1,1),rep(6,8,{me({burst(seek,1,8,0,{look=missile g=0.6 home=220 fuse=200|land(18,12)})})}) :: #7dd3fc
Super Retreat~ :: A bigger escape with heavier covering fire. :: self|jump(1.3,1),rep(10,7,{me({burst(seek,1,8,0,{look=missile g=0.6 home=220 fuse=200|land(20,14)})})}) :: #38bdf8
Flywheel~ :: A heavy disc that grinds through tanks and terrain. :: saw roll=fwd through t=140 dr=10 emit=6{hit(16,5,0.5)}|b(30,20) :: #cbd5e1/plasma
Sandstone~ :: A sandy slurry that hardens into a dome of cover. :: flow(mud,12,4,100,2.5),wait(40),build(dome,34) :: #e5c07b/dirt
Rocket Launch~ :: Launches your tank to the landing spot with a thump. :: look=missile|leap(0.8),wait(50),me({land(30,30)}) :: #fb7185
Bump Rockets~ :: Little rockets that shove tanks across the ground. :: n=6 jit=2 gap=2 look=missile home=100|hit(22,12,2.5),shove(push,40,5) :: #fbbf24
Bumper Bowling~ :: A frantic ball that rebounds between bumpers. :: ball size=5 b=12 walls spring=0.95 onb={hit(20,6,1)}|b(30,30,2) :: #e879f9/plasma
Wrecker~ :: Grabs a tank and slams it back and forth. :: ball size=6|hammer(4,16,12),tether(6,3) :: #64748b
Wiggle Worm~ :: An acrobatic worm that tumbles underground toward its target. :: look=worm dig=seek dt=140 dr=6 emit=10{hit(14,4,0.3)}|b(30,35) :: #f472b6/dirt
Warp Missiles~ :: Warheads that wrap around the edge of the map. :: n=3 jit=6 gap=5 look=missile wrap home=120 fuse=280|b(26,40) :: #818cf8/plasma
Zap Stix~ :: A skipping bolt that zaps whatever it passes. :: spike b=4 home=100 onb={zap(70,10)}|b(16,20) :: #a5b4fc/electric
Barbed Wire~ :: Strings barbed wire that snags and cuts. :: spike|build(spike,60,25,metal),rep(6,8,{hit(30,6,0.3)}),chain(wave,8,6,4,12,4) :: #94a3b8/plasma
Six Shooter~ :: Six trick bullets that skip once and explode. :: n=6 gap=6 jit=1.5 look=bullet b=1|b(16,12) :: #fcd34d
Ricochet Rifle~ :: A zero-gravity sniper round that ricochets off every surface. :: line walls b=6 spring=1 v=2 look=bullet direct fuse=200|hit(16,90,1.5) :: #f8fafc/plasma
Rampart~ :: Raises your tank onto a rampart of high ground. :: self|lift(me,100),build(walls,26,20) :: #a8a29e/dirt
Flash Flood~ :: A sudden rush of water surges across the ground. :: bead|flow(water,30,3,150,4),field(wave,40,80,2) :: #38bdf8/water
Bungee Bomb :: Skips, latches onto a tank, and makes it bounce around. :: ball b=3|tether(10,5) :: #a3e635/firework
Hover Blocks~ :: Floating blocks hang in the sky above the target. :: cube|build(float,24,140,metal) :: #94a3b8/plasma
Fix-it Foam~ :: Sprays expanding rubber foam. :: bead|build(mound,50,40,rubber),build(wall,10,120,rubber) :: #f9a8d4/dirt
Gravity Grenade~ :: Crushes dirt and tanks into a sphere of floating rubble. :: ring|cut(pit,50),pull(120,50,3),wait(50),build(ball,22),b(30,20) :: #a78bfa/plasma
Steamroller~ :: A massive roller flattens everything in its path. :: ball size=7 roll=fwd through t=180 dr=16 emit=8{hit(18,5,1)}|b(30,25,2) :: #78716c/dirt
Lava Flow~ :: A stream of lava that hardens into a ridge. :: flow(lava,18,4,140,3),wait(100),build(wall,10,50,tar) :: #ff4d1a
Sinker~ :: Drives the nearest tank deep into the ground and buries it. :: anvil|hit(20,20),sink(60),wait(40),build(ball,30) :: #64748b/dirt
Vacuum Cannon~ :: Grabs a tank and hurls it up and toward you. :: ring|pull(120,30,2),wait(30),shove(toward,140,9,20) :: #5eead4/plasma
Knockback~ :: A flurry of missiles hammers a tank into the ground. :: n=6 gap=3 look=missile|b(12,8,2),shove(toss,30,4) :: #fb923c
Dash~ :: Your tank races forward and bashes anything in its way. :: self|dash(300,50) :: #fde047
Mineshaft~ :: Homes over a tank, then drills straight down. :: home=160 dig=down dt=50 dr=10|b(36,35) :: #a16207/dirt
Concrete~ :: Pumps out concrete slurry that walls a tank in. :: flow(mud,14,2,90,2,metal),wait(60),build(walls,24,60,metal) :: #cbd5e1/dirt
Bridge~ :: Builds a bridge from where it lands back to your tank. :: build(bridge,6) :: #c8a27a/dirt
Grenade Towers~ :: Raises two towers that lob live grenades. :: build(walls,40,80),wait(20),turret(bomb,8,8,200,10,70) :: #facc15
Trench~ :: Cuts a deep, narrow trench. :: cut(shaft,14,140),hit(20,15) :: #b9875a/dirt
Spike Pit~ :: Digs a deep pit with a nasty surprise at the bottom. :: cut(shaft,24,80),wait(40),chain(down,4,14,10,20,3),wait(20),build(spike,14,15,metal) :: #94a3b8/dirt
Strip Mine~ :: Peels a wide layer off the surface. :: chain(wave,20,14,4,12,2) :: #d6a46b/dirt
Sand Blast~ :: A high-speed wave of sand erodes the terrain. :: field(wave,40,90,4),cloud(30,60,2,2) :: #e5c07b/dirt
Electric Putty~ :: Blocks of electrified clay zap tanks nearby. :: n=3 sp=2 cube|build(ball,10,0,glue),zap(60,8,2) :: #bef264/electric
Mudrunner~ :: An underground stream bursts up in a muddy deluge. :: dig dt=30|flow(mud,18,4,120,3),shove(up,50,6,10) :: #9a6b3f/dirt
Barrier-Be-Gone~ :: Strips away cover and leaves a smouldering fire. :: cut(pit,50),flow(fire,10,4,120,1.5) :: #fb923c
Magnablobs~ :: Magnetized goo glues a tank in place. :: n=4 sp=2 bead home=120|hit(14,8),stick,build(coat,20,0,glue) :: #60a5fa/electric
Snow Cone~ :: Builds an icy cone around a tank. :: crystal|hit(16,10),build(cone,26,60,ice) :: #bae6fd/ice
Howitzer~ :: A guided artillery round that buries itself before going off. :: home=140 dig dt=20|b(40,50) :: #f59e0b
Displacer Beam~ :: A broad force beam that passes through ground and knocks tanks away. :: beam(25,1,1,14,12) :: #a78bfa/plasma
Upheaval~ :: Rises out of cover and calls a beam down onto a tank. :: self|cut(pit,24),wait(10),foe({strike(laser,3,20,15,10)}) :: #facc15/plasma
Spin Lasers~ :: Bouncing spheres that laser tanks in sight. :: n=3 sp=2 ball b=6 walls onb={zap(110,8,1,laser)}|zap(110,10,1,laser) :: #f87171/plasma
Rebound Lasers~ :: Bouncy laser beams that reflect off terrain and walls. :: n=3 sp=3 line b=4 walls spring=1 v=1.5 look=bullet fuse=160 onb={hit(12,6)}|b(14,14) :: #ff4d6d/plasma
Nail Gun~ :: A barrage of steel spikes that pierce terrain. :: n=5 sp=2.5 line spike pierce=25 dr=3 fuse=150|hit(12,14,0.8) :: #cbd5e1/plasma
Flying Wall~ :: Shells fly out in an expanding formation. :: n=5 row=22 line v=0.9|b(18,14) :: #fbbf24
Bombardment~ :: Calls cruise missiles down from every corner of the sky. :: strike(missile,8,20,14,80),burst(sky,4,6,8,{look=missile|b(18,10)}) :: #f97316
Spark Storm~ :: Flings burning metal that smoulders on the ground. :: flow(fire,8,3,110,2),burst(up,10,2.5,1,{spike|flow(fire,2,4,120,0.6),wait(60),build(ball,3,0,metal)}) :: #fb923c
`],
]
