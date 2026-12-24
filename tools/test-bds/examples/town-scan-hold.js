// Town Projects, a scan that can only wait (ENT-05): the only player stands at the town's edge, 90 blocks from its
// center, so the ground near the center is never loaded, and the loaded ground around her is planks (built up), so
// the well has no spot it could take even after waiting: its scan can only wait. Before, a new scan started
// from nothing at every 5-second check (12 a minute, each reading every loaded column again); now the next one is held
// until a player in the town has moved 32 blocks (or a minute per scan that waited has gone by). A walk of 40 blocks
// along the edge lets it go at once; the well still never ends under "no good spot" in this time.
//   node tools/test-bds/run.mjs --quiet --flat --only town_bp --scenario tools/test-bds/examples/town-scan-hold.js --timeout 3000
export default async function (t) {
  t.server("/gamerule domobspawning false"); // a flat world spawns slimes by day (O80)
  const p = await t.player("Ann", { op: true, x: 0, z: 0 });
  const town = (action, extra = {}) => t.system.sendScriptEvent("realm:town_test", JSON.stringify({ action, player: "Ann", town: "far", ...extra }));
  const dump = async () => {
    await t.wait(1); // a dump just before answered in this tick: never take its message for this one
    const since = t.tick;
    town("dump");
    return JSON.parse((await t.waitMessage(p, (x) => x.startsWith('{"town"'), { since, timeout: 60 })).plain);
  };
  const cfg = (value) => t.system.sendScriptEvent("realm:cfg_set", JSON.stringify({ id: `a${t.tick}`, pack: "town_bp", key: "autoSpots", value }));
  cfg(false);
  await t.wait(3);
  const since = t.tick;
  town("add", { name: "Far" });
  await t.waitMessage(p, /Town Far added/, { since, timeout: 60 });
  p.teleport({ x: 90.5, y: -60, z: 0.5 });
  await t.loadArea(90, 0, { radius: 2 });
  await t.console("tickingarea remove_all");
  await t.loadArea(90, 0, { radius: 2 });
  await t.wait(200);
  // Everything loaded near the edge (the ticking area: chunks 2 around Ann) is built over (the grass at y -61).
  for (const [x1, x2] of [[48, 87], [88, 127]])
    for (const [z1, z2] of [[-32, 7], [8, 47]]) await t.waitUntil(() => t.server(`/fill ${x1} -61 ${z1} ${x2} -61 ${z2} oak_planks`).ok, { timeout: 200, interval: 10, message: `planks ${x1} ${z1}` });
  cfg(true);
  await t.wait(3);
  town("scan");
  await t.wait(100);
  let d = await dump();
  const first = d.scans;
  t.assert(typeof first === "number", `the dump counts scans (${first})`);
  // A minute at the edge: twelve 5-second checks.
  await t.wait(1200);
  d = await dump();
  const during = d.scans - first;
  t.log(`at the edge for 60 s: ${during} more scans, held ${d.held}, waits ${d.waits}, scan list ${JSON.stringify(d.town.scan)}`);
  t.check(during <= 1, `no scan from nothing every 5 s (${during} in a minute; before, about 12)`);
  t.check(d.town.scan?.includes("well") && !d.town.nos?.includes("well"), "the well still waits, never no good spot");
  // The minute's hold ran out just before that dump, so the scan it let go is usually still running (it reads every
  // loaded column a few at a time: 300 to 800 ticks on a CI runner). A new scan can't start until it ends, so the 400
  // ticks below would time its read, not the move. Wait for it to end first (a precondition, not the check below);
  // its end may hold the next scan (then only the move lets it go within 400 ticks) or not (a hopeful spot).
  await t.waitUntil(async () => (d = await dump()).scanning !== "far", { timeout: 2400, interval: 20, message: "the scan the minute let go ended" });
  t.log(`before the move: ${d.scans} scans, held ${d.held}, waits ${d.waits}`);
  // 40 blocks along the edge: new ground may be loaded, so the next check scans again.
  const before = d.scans;
  p.teleport({ x: 80.5, y: -60, z: 40.5 });
  await t.loadArea(80, 40, { radius: 2 });
  await t.waitUntil(async () => (d = await dump()).scans > before, { timeout: 400, interval: 20, message: "a scan once Ann moved 40 blocks" });
  t.log(`moved: scan ${d.scans} after ${before}`);
}
