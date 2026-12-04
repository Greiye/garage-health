// Known weak spots per platform, with the checks that rule each one in or out.
// A vehicle's own status per issue lives in db.issues ({ vehicleId, key, status,
// notes, checks: { checkId: { result: 'pass'|'fail'|'', date, miles, note } } }).
//
// parts: part keys lit/linked in the app. tests: inspection test ids. dtcs: codes
// that point at the issue.

const ESSEX_38 = [
  {
    key: 'lower_intake_gasket',
    title: 'Lower intake gasket coolant leak',
    why: 'The 3.8 Essex lower intake gaskets pass coolant at the front and rear corners and into the intake ports. Revised (metal-core) gaskets fix it.',
    symptoms: ['Slow coolant loss with no visible leak', 'Coolant smell or crust at the front of the intake', 'Milky oil on the dipstick or oil cap', 'White exhaust smoke on cold start', 'Lean codes or high fuel trims if the gasket also leaks vacuum'],
    dtcs: ['P0171', 'P0174'],
    parts: ['intake_gasket', 'coolant'],
    tests: ['t_cool_pressure', 't_evap_smoke', 't_vacuum', 't_fuel_trims'],
    checks: [
      { id: 'level', label: 'Coolant level holds over 2 weeks (mark the overflow tank)' },
      { id: 'oil', label: 'Oil not milky (dipstick and under the cap)' },
      { id: 'pressure', label: 'Cooling system holds 16 psi for 15 min (cold)' },
      { id: 'external', label: 'No coolant at the intake corners or thermostat housing' },
      { id: 'smoke', label: 'Smoke test: no vacuum leak at the intake gasket' },
      { id: 'oil_analysis', label: 'Oil analysis: no glycol (optional)' },
    ],
  },
  {
    key: 'head_gasket',
    title: 'Head gasket failure',
    why: 'The 3.8 is known for head gaskets, mostly after an overheat. Aluminum heads on an iron block; torque-to-yield head bolts must be replaced.',
    symptoms: ['Overheating, often after highway driving', 'Bubbles in the coolant tank with the engine running', 'Coolant loss with white, sweet-smelling exhaust', 'Upper hose hard right after a cold start', 'Misfire on one cylinder after sitting'],
    dtcs: ['P0300', 'P0301', 'P0302', 'P0303', 'P0304', 'P0305', 'P0306', 'P0217'],
    parts: ['head_gaskets', 'coolant', 'engine'],
    tests: ['t_combustion_gas', 't_compression', 't_leakdown', 't_cool_pressure'],
    checks: [
      { id: 'block', label: 'Combustion leak (block) test: no color change' },
      { id: 'compression', label: 'Compression: lowest cylinder ≥ 75% of highest' },
      { id: 'leakdown', label: 'Leak-down: no bubbles in the coolant, all under 20%' },
      { id: 'pressure', label: 'Cooling system pressure test holds' },
      { id: 'temp', label: 'No overheating in logged OBD sessions' },
    ],
  },
  {
    key: 'imrc',
    title: 'IMRC (intake manifold runner control)',
    why: 'The 1999-2004 3.8 has a runner control actuator on the intake that opens the secondary runners above about 3,000 rpm. Linkage or actuator failures set P1516 to P1520 and cost top-end power.',
    symptoms: ['Flat above 3,000 rpm', 'P1516, P1517, P1518, P1519 or P1520 stored', 'Rattle from the intake at idle (loose linkage)'],
    dtcs: ['P1516', 'P1517', 'P1518', 'P1519', 'P1520'],
    parts: ['throttle_body', 'engine'],
    tests: ['t_obd_scan'],
    checks: [
      { id: 'linkage', label: 'Linkage moves freely, not bound or disconnected' },
      { id: 'actuator', label: 'Actuator opens the plates at about 3,000 rpm (watch with a helper)' },
      { id: 'connector', label: 'Connector clean, wires intact' },
      { id: 'codes', label: 'No P151x / P1520 after a drive above 3,000 rpm' },
    ],
  },
  {
    key: 'clutch',
    title: 'Clutch, cable and self-adjusting quadrant',
    why: '1999-2004 Mustangs use a cable clutch with a plastic self-adjusting quadrant. The quadrant teeth strip and the firewall flexes, giving a high or inconsistent engagement. If the car has a swapped transmission (for example a TR-3650), note it here.',
    symptoms: ['Engagement point high or changing', 'Grinding into gears (not fully releasing)', 'Clicking from the pedal box', 'Slipping under load in 3rd/4th', 'Chatter on take-off'],
    dtcs: [],
    parts: ['clutch', 'clutch_cable', 'transmission'],
    tests: [],
    checks: [
      { id: 'quadrant', label: 'Quadrant teeth and pawl not worn (look under the dash)' },
      { id: 'cable', label: 'Cable not frayed, firewall adjuster seated' },
      { id: 'slip', label: 'No slip: 3rd gear, 2,000 rpm, full throttle, rpm tracks speed' },
      { id: 'release', label: 'Shifts into reverse without grinding at idle' },
      { id: 'fluid', label: 'Transmission fluid level at the fill hole, correct type' },
    ],
  },
  {
    key: 'dpfe_egr',
    title: 'DPFE sensor and EGR hoses',
    why: 'Ford DPFE sensors and their two rubber hoses fail often. P0401 or P1401 usually means the sensor or hoses, not the EGR valve.',
    symptoms: ['P0401, P0402, P1400, P1401, P1405 or P1406', 'Ping under load', 'Rough idle (EGR stuck open)'],
    dtcs: ['P0400', 'P0401', 'P0402', 'P1400', 'P1401', 'P1405', 'P1406'],
    parts: ['egr'],
    tests: ['t_obd_scan'],
    checks: [
      { id: 'hoses', label: 'Both DPFE hoses intact, not cracked or swapped' },
      { id: 'kokoeo', label: 'DPFE signal about 0.45 V KOEO' },
      { id: 'vacuum', label: 'EGR valve holds vacuum and changes idle when lifted' },
    ],
  },
  {
    key: 'ignition',
    title: 'Plug wires and EDIS coil pack',
    why: 'Old plug wires and the coil pack cause misfires under load. The 3.8 also has plug threads in aluminum heads, so torque plugs to spec with the engine cold.',
    symptoms: ['Misfire under load or in rain', 'P0300 to P0306', 'Ticking spark at a wire in the dark'],
    dtcs: ['P0300', 'P0301', 'P0302', 'P0303', 'P0304', 'P0305', 'P0306', 'P0350', 'P0351', 'P0352', 'P0353'],
    parts: ['plugs', 'plug_wires', 'coils'],
    tests: ['t_ign_resistance', 't_misfire'],
    checks: [
      { id: 'wires', label: 'Plug wire resistance within spec, no arcing' },
      { id: 'coil', label: 'Coil primary/secondary resistance in spec' },
      { id: 'plugs', label: 'Plugs read normal, gap 0.052-0.056 in' },
    ],
  },
  {
    key: 'oil_pressure',
    title: 'Low oil pressure at hot idle (front cover oil pump)',
    why: 'The 3.8 oil pump gears run in the aluminum front cover. Wear there drops hot-idle pressure and can let the oil light flicker.',
    symptoms: ['Oil light flickers at hot idle', 'Lifter tick when hot', 'Low reading on a mechanical gauge'],
    dtcs: [],
    parts: ['front_cover', 'oil', 'engine'],
    tests: ['t_oil_pressure'],
    checks: [
      { id: 'gauge', label: 'Mechanical gauge: pressure OK at hot idle and 2,500 rpm' },
      { id: 'light', label: 'Oil light never flickers hot' },
    ],
  },
  {
    key: 'rear_main',
    title: 'Rear main seal and oil pan gasket leaks',
    why: 'Common on high-mileage 3.8s. Separate the rear main from the oil pan gasket and the transmission before quoting a clutch job.',
    symptoms: ['Oil drip at the bellhousing', 'Oil on the clutch (chatter, slip)'],
    dtcs: [],
    parts: ['rear_main_seal', 'oil_pan_gasket'],
    tests: [],
    checks: [
      { id: 'dye', label: 'UV dye traced the leak source' },
      { id: 'bell', label: 'Bellhousing inspection hole dry' },
    ],
  },
];

export const ISSUE_STATUS = [
  ['', 'Not checked'],
  ['suspect', 'Suspect'],
  ['watch', 'Watching'],
  ['ruled_out', 'Ruled out'],
  ['fixed', 'Fixed'],
];
export const statusLabel = (s) => ISSUE_STATUS.find(([k]) => k === (s || ''))?.[1] || 'Not checked';

// Known issues for a vehicle, matched by engine. Other vehicles start empty
// (custom issues can still be added).
export function knownIssuesFor(vehicle) {
  const e = `${vehicle?.engine || ''} ${vehicle?.model || ''}`;
  if (/3\.8/.test(e) && /mustang/i.test(e)) return ESSEX_38;
  if (/3\.8/.test(e)) return ESSEX_38.filter((i) => i.key !== 'imrc' && i.key !== 'clutch');
  return [];
}

// Merge catalog issues with the vehicle's saved rows (and custom ones).
export function mergeIssues(vehicle, rows) {
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const list = knownIssuesFor(vehicle).map((def) => ({ ...def, row: byKey.get(def.key) || null }));
  for (const r of rows) if (r.custom) list.push({ key: r.key, title: r.title, why: r.why || '', symptoms: [], dtcs: [], parts: r.parts || [], tests: [], checks: r.checksDef || [], custom: true, row: r });
  return list;
}

// "What's been ruled out" lines for the shop sheet.
export function issueSummary(issue) {
  const r = issue.row || {};
  const res = r.checks || {};
  const done = issue.checks.filter((c) => res[c.id]?.result);
  return {
    status: r.status || '',
    passed: done.filter((c) => res[c.id].result === 'pass').map((c) => ({ ...c, ...res[c.id] })),
    failed: done.filter((c) => res[c.id].result === 'fail').map((c) => ({ ...c, ...res[c.id] })),
    open: issue.checks.filter((c) => !res[c.id]?.result),
    notes: r.notes || '',
  };
}
