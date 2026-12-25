# M3 Physics, Traffic and AI

M3 moves everything on the roads. It has two parts. The physics part turns throttle, brake and steering into speed, direction and position. It finds collisions, decides when a motorcycle falls, and adds the effect of obstacles and earthquakes to the motion. The traffic part finds routes and travel times on the road network, moves the NPC cars that make the traffic, and drives the AI bots that fill the empty places in a game. A bot makes the same control record that a phone sends, so for M1 a bot and a human player look the same. The physics code also runs on the phone, where it guesses the player's own motorcycle before the server answers.

| Runs on | Technology | Requirements |
|---|---|---|
| Main computer inside the game server, called by M1 in every tick. The physics part also runs in the phone browser for prediction | TypeScript, a 3D physics engine that runs on the web, our own shortest path search (Dijkstra), a car following model for NPC cars, a state machine and path following for bots, seeded random numbers | R1 R2 R3 R4 R6 R7 R11 |

## Inputs and outputs

| **Direction** | **Data** | **From / to** | **Content** |
|---|---|---|---|
| In | City plan | Shared file | Roads, lanes, intersections, blocks, buildings, stores and possible delivery points |
| In | Controls | M1 | Every tick: throttle and brake from 0 to 1, steer from −1 to 1, for humans and bots, and a speed factor for each player |
| In | Game data | M1 | Players, obstacles with type, road, lane and position, the earthquake area and the motorcycles that fall |
| In | Parameters | M5, through M1 | Top speed, grip, fall speed, grip in a puddle and in an earthquake, number of NPC cars, traffic effects, bot skill |
| Out | Poses | M1 | Position, direction, speed, lean, sliding, fallen |
| Out | Events | M1 | Collisions (with what and how fast) and falls |
| Out | NPC cars | M1, then M4, M5 | Position, direction, speed, lane, size |
| Out | Bot controls | M1 | The same record as a phone: throttle, brake, steer |
| Out | Travel times | M1 | Seconds from each team store to every possible delivery point |
| Out | Traffic metrics | M1, then M5 | Number of NPC cars, mean NPC speed, bot route changes |
| Out | Predicted pose | M4 | The player's own motorcycle before the server answers |

## Planned layout

```
src/
  physics/
    bike/        M3-1  motorcycle model
    predictor/   M3-1  prediction on the phone
    collide/     M3-2  colliders, collision solver, fall judge, earthquake effect
  traffic/
    graph/       M3-3  road graph
    routes/      M3-3  route planner, travel time table
    npc/         M3-4  NPC traffic, traffic metrics
    bots/        M3-5  bot drivers
test/
  fakes/         M3-1  fake M1
debug/           M3-1  test page with keyboard driving
demo/            five scenarios with terminal and web reports
```

Shared by all M3 packages:

```
src/
  common/
    rng.ts       seeded random numbers (never use Math.random in M3)
    types.ts     game data from M1: players, obstacles, world coordinates
    coords.ts    the one place that converts contracts/ coordinates (x east, z south, degrees)
                 and M3 coordinates (x east, y north, radians)
  traffic/graph/
    types.ts     RoadGraph interface (M3-3 builds the real graph)
    laneGeometry.ts  lane positions and turn kinds
test/fakes/
  fakeRoadGraph.ts   6 x 6 grid city, 36 intersections, 60 roads
```

Each part can be built and tested alone with test data, as the module document describes.

## Running

The tools are the same as in M1 and M2: TypeScript 7, Vitest 5, `NodeNext`. So relative
imports end in `.js` (`from './types.js'`), also in the files that run in the browser.

```
npm install
npm test            # all tests
npm run typecheck
```

## Module demo

Use Node.js 24 or newer and run these commands from the M3 directory.

```sh
npm ci
npm run demo:web                # open the web demo on 127.0.0.1:7003
npm run demo                    # all five scenarios
npm run demo -- --step          # press Enter between scenarios in the terminal
npm run demo -- collisions      # one scenario
```

| Scenario | Input change and visible output |
|---|---|
| `drive` | Throttle, steering and brake change speed, heading and position. An authoritative position correction at 0 and 133 ms one-way delay shows the position error and replayed controls. |
| `collisions` | A 4 vs 8 m/s impact shows collision and fall events. Roadwork adds a physical barrier, wet ground and quake increase lateral slip, and an accident limits speed. |
| `routes` | Example road-speed inputs change the route and ETA. Closing and reopening the road shows how reachability updates in the travel-time table. |
| `npc` | More requested cars, heavy traffic, a road closure and a standing motorcycle change counts, speeds and following distance. |
| `bots` | A timeline compares the same order at skill 0 and 1. A third run closes a road after pickup and records the new route and completed delivery. |

The terminal report compares inputs and measured outputs in Turkish with tables, bars, and a final summary. The command returns a nonzero exit code if a check fails. The city, seed and tick schedule are fixed. The demo runs without a server and uses only files inside M3. The bot scenario uses the local M1 pickup and delivery test fixture. The existing `demo:routes`, `demo:npc` and `demo:bots` scripts select their respective scenarios.

From the repository, choose M3 in `demos/Demo.command` or `demos/Demo.bat` to open the web demo. **Tanıtım** opens first. **Demo Senaryoları** offers five editable A/B comparisons with measured outputs and logs for both runs (`demo/comparisons.ts`). Select a scenario with its button, the arrow keys, or Page Up / Page Down. **Demo** contains keyboard driving and the interactive city with traffic, bots, obstacles and route queries. The city simulation advances while its view is open.

Use `Demo.command m3 --step` or `Demo.bat m3 --step` to present in the terminal. For standalone keyboard driving during development, use `npm run debug`.

## NPC traffic (M3-4)

`src/traffic/npc/` — M1 calls `NpcTraffic.step()` once per tick, before the physics part.

- In: `dt`, players, obstacles, car hits from physics, changed admin parameters (`TrafficInput`).
- Out: NPC car poses (`NpcCarPose`) and traffic metrics (`TrafficMetrics`).
- Car following: Intelligent Driver Model (`idm.ts`).
- Intersections: each box has four quarter cells; a car enters only after it locks all cells
  of its path and its exit lane has room (`intersections.ts`).
- The car count moves to the admin value a few cars per tick; new cars never appear near a player;
  stuck cars are removed and added again elsewhere; heavy traffic adds slow cars on its road.
- Obstacles: a car stops at the near end of road work or an accident, over the whole length the
  admin drew (`obstacleSize.ts`, the same sizes as the solid shapes in the physics); none appears
  inside it. A car that is under a new obstacle stays and is taken away. When a road closes, a car
  on its way to it picks another road, unless it is already too close to stop (6 m/s²).
- Car hits (`CarHit` from M3-2): below `offroadImpactSpeed` (7 m/s) the car stops for
  `hitStopTime`; above it the car is moved a little in the direction of the hit (0.1 m per m/s,
  at most 1.5 m, over 0.4 s, slowing down) and removed after `offroadTime`. Until then the cars
  behind stop for it. M3-2 gives the direction as `pushX, pushY` (the contact normal turned round);
  without it the car moves to its right side.
- Road speeds for the route planner (M3-3) and the bots (M3-5): `roadSpeeds(traffic.graph, cars)`
  gives the mean speed of the driving cars on each road (m/s, key = road id). Hit cars and cars off
  the road do not count, so one hit car does not make a road look blocked; a real queue still does.
  M1 passes it to `RoutePlanner.update(obstacles, roadSpeeds(...))` each tick.

**Pause and new game.** While the game is paused M1 does not call `step()`, so nothing moves and
no timer runs. For a new game M1 calls `reset(seed)` (or makes a new `NpcTraffic`): all cars and
counters go, the admin parameters stay. Extra heavy traffic cars belong to an obstacle id, so an
old instance must not be used for a new game without `reset`.

**Border to M1** (`contract.ts`, in the language of `contracts/`):

```ts
const traffic = new NpcTraffic(graph, { seed });
// every tick, before physics:
const { cars, metrics } = traffic.step({
  dt,                                                  // s, must be > 0; cut to 0.1
  players: fromContractPlayers(m1.players),            // x, z, heading in degrees, speed, fallen
  obstacles: fromContractObstacles(m1.obstacles.items, graph), // type 'heavy_traffic', segment, lane 0-4, pos 0-1
  carHits,                                             // from the physics step before
  params: trafficParamChanges(changedAdminValues),     // registry names, see below
});
const forM4andM5 = cars.map((c) => toContractCar(c, graph)); // x, z, heading in degrees, segment, lane 1-4
```

Bad input (unknown segment, lane, type, `dt` <= 0, a parameter out of range) throws `RangeError`.
M1 checks these values before, so an error means a bug.

**Admin parameters** owned by M3-4 (`params.ts`; limits are a proposal for M1's `param-list.ts`):

| Name | Range | Start | Traffic parameter |
|---|---|---|---|
| `physics.npc_count` | 0–60 | 20 | `carCount` |
| `physics.npc_speed_mps` | 5–20 | 11 | `maxSpeed` |
| `physics.npc_hit_stop_s` | 0–10 | 2.5 | `hitStopTime` |
| `obstacles.heavy_traffic.effect` | 0–1 | 0.5 | extra cars `round(8 × effect)`, speed factor `1 − 0.8 × effect` |

The other values in `DEFAULT_TRAFFIC_PARAMS` stay at their start values.

## Team

Abdullatif Yılmaz, Hasan Alperen Elmas, Batuhan Yanar, Selim Barut, Muhib Taha Boy

## Documents

- Modules and Requirements v2.1: [PDF](../docs/modules-and-requirements/Cilgin_Kurye_Modules_and_Requirements.pdf) · [Markdown](../docs/modules-and-requirements/Cilgin_Kurye_Modules_and_Requirements.md)
- Plan for the 4 December demo: issue #25

## Bots (M3-5)

`src/traffic/bots/` drives the AI bots. `BotFleet` owns the route planner (M3-3) and the bots;
M1 calls `fleet.update(obstacles, roadSpeeds)` when the obstacles change and
`bot.tick({ pose, carrying, delivery, neighbours }, dt)` every tick. The answer is the same
`control` record a phone sends (`seq`, `throttle`, `brake`, `steer`).

- State machine: `toStore` → `pickup` (in the store's pickup area) → `toDelivery` → `deliver`
  (stands still at the point, M1 delivers) → `toStore` again.
- Where it goes (`BotCityPlan`, the fields of `contracts/city_plan.json`): to the store it leaves
  the lane and drives into the middle of `stores[].pickup`; to a delivery point it comes along
  the side of the road that has the point (`delivery_candidates[].side`, the place of M1's
  `candidatePositions`) and stops in the lane next to it. If it stands at a point for 4 s and
  M1 does not take the package, it comes round again. A plan without these fields: it stops at
  the store crossing and in the middle of the road, as before.
- Path following: looks at a point on the lane a little ahead (further when faster), slows
  before corners and before the goal.
- Cars in front: a car (or motorcycle) near the bot's own route, measured along the route, so a
  car in the next road after a turn counts too. The bot wants a free space of 2 m + 0.8 s ×
  its speed (`followGap`, `followHeadway`), slows early enough to reach the car's speed at that
  space, falls back when it is closer, brakes fully below 1 m, and speeds up again as soon as
  the lane is free. The car length comes in `neighbours[].length`.
  Tested in NPC traffic (M3-4, 80 cars, 5 seeds): all deliveries done, no running into a car in
  the bot's lane.
- Obstacles: the bot sees the same solid shapes as the physics (`obstacleShapes`), as long as the
  admin drew them. It rides round an accident in its lane and never into road work. When one of
  them is right at the delivery point, it stops in front of it; where nobody can come within 4 m
  of the point, it waits or comes round again until the road is free.
- Fallen: sends empty controls and goes on in the same state when M1 lifts it.
- Stuck (standing still before the goal for 2.5 s): asks for a new route; the second time it
  turns round and leaves the road at the other end by another road.
- New obstacle list: every bot gets a new route when the planner says routes changed.
- Skill 0–1 (`skillFromLevel`): top speed 7–16 m/s, reaction 0.6–0.05 s, steer noise 0.25–0.01.
  A bot that reacts late steers more softly and looks further ahead, else it would weave.
- Metric: `bot.routeChanges`, `fleet.routeChanges()`.

`test/traffic/bots/m1Rules.ts` exercises M1's pickup and delivery rules with the module-local
city plan in `test/fakes/city_plan.json`. Its tests use a small kinematic motorcycle
(`test/traffic/bots/helpers.ts`) and cover all teams and all 60 delivery points.
