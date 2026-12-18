// Spec card for the shop: fluids, capacities, ignition, torque, belt.
// Built from the vehicle's own Specs (which the user can edit) plus a
// platform table for things the owner guide doesn't list.

// Ford shop manual, "Engine, 3.8L" section for the 1994 Mustang (fordservicecontent.dealerconnection.com).
// The 1999-2004 split-port 3.8 shares the block, heads and most fasteners, but
// intake and some brackets changed, so every row is marked verify.
const SRC_94 = '1994 Mustang 3.8 Ford shop manual';
const ESSEX_TORQUE = [
  ['Spark plugs', '7-15 lb-ft (9-20 N·m), engine cold, aluminum heads'],
  ['Oil drain plug', '15-25 lb-ft (20-34 N·m)'],
  ['Oil pan bolts', '80-106 lb-in (9-12 N·m)'],
  ['Valve cover bolts', '71-102 lb-in (8-11.5 N·m)'],
  ['Lower intake bolts', '8 lb-ft, then 15 lb-ft (11, then 20 N·m), in sequence'],
  ['Upper intake bolts', '7, 15, then 24 lb-ft (10, 20, 32 N·m), in sequence'],
  ['Cylinder head bolts (TTY, replace)', '15, 29, 37 lb-ft in sequence; back off 2-3 turns one at a time; long 11-18 lb-ft / short 7-15 lb-ft, then +85-95°'],
  ['Rocker arm fulcrum bolts', '4 lb-ft max to seat, then 18-26 lb-ft (25-35 N·m)'],
  ['Thermostat housing', '15-22 lb-ft'],
  ['Water pump to front cover', '15-22 lb-ft (bolts), 53-71 lb-in (nuts)'],
  ['Front cover to block', '15-22 lb-ft'],
  ['Throttle body', '15-22 lb-ft'],
  ['Upstream / downstream O2 sensors', '28-33 lb-ft'],
  ['Exhaust pipe to manifold nuts', '16-23 lb-ft'],
  ['Crankshaft damper bolt', '103-132 lb-ft'],
  ['Flywheel to crank (manual)', '54-64 lb-ft'],
  ['Pressure plate to flywheel', '20-29 lb-ft'],
  ['Manual transmission to engine', '28-38 lb-ft'],
  ['Connecting rod nuts', '30-36 lb-ft, loosen 2-3 turns, retighten 30-36 lb-ft'],
  ['Main bearing caps', '81-89 lb-ft'],
  ['ECT sensor', '6-9 lb-ft'],
  ['Oil pressure sender', '12-18 lb-ft'],
].map(([label, value]) => ({ label, value, verify: true, src: SRC_94 }));

const SN95_CHASSIS = [
  { label: 'Lug nuts', value: '85-105 lb-ft, star pattern', verify: true, src: 'SN95 Mustang commonly published value' },
];

const ESSEX_IGNITION = [
  { label: 'Firing order', value: '1-4-2-5-3-6' },
  { label: 'Cylinder numbers', value: 'Passenger bank 1-2-3 front to rear, driver bank 4-5-6 front to rear' },
  { label: 'Ignition system', value: 'EDIS coil pack, 6 plug wires, no distributor' },
];

const ESSEX_BELT = {
  pulleys: 'Crankshaft, water pump, A/C compressor, alternator, power steering pump, idler, automatic tensioner (single serpentine belt)',
  tensioner: '15 mm on the tensioner pulley bolt, rotate counterclockwise to slacken. Do not let it snap back.',
  routing: 'Follow the routing decal under the hood (radiator support / fan shroud). Add a photo of yours below so the shop has it.',
};

function isEssex(v) { return /3\.8/.test(v?.engine || ''); }
function isSn95(v) { return /mustang/i.test(v?.model || '') && v?.year >= 1994 && v?.year <= 2004; }

// Returns [{ title, rows: [{ label, value, verify, src }] }, ...] plus belt info.
export function specCardFor(vehicle) {
  const specs = vehicle.specs || [];
  const from = (group) => specs.filter((s) => s.group === group && s.value).map((s) => ({ label: s.label, value: s.value, verify: s.verify }));
  const userTorque = from('Torque');
  const have = new Set(userTorque.map((r) => r.label.toLowerCase()));
  const platformTorque = [...(isSn95(vehicle) ? SN95_CHASSIS : []), ...(isEssex(vehicle) ? ESSEX_TORQUE : [])].filter((r) => !have.has(r.label.toLowerCase()));
  const ign = from('Ignition');
  const ignHave = new Set(ign.map((r) => r.label.toLowerCase()));
  const sections = [
    { title: 'Vehicle', rows: [['Engine', vehicle.engine], ['Transmission', vehicle.transmission], ['VIN', vehicle.vin], ['Compression ratio', specs.find((s) => /compression ratio/i.test(s.label))?.value]].filter(([, x]) => x).map(([label, value]) => ({ label, value })) },
    { title: 'Fluids and capacities', rows: from('Fluids') },
    { title: 'Ignition', rows: [...ign, ...(isEssex(vehicle) ? ESSEX_IGNITION.filter((r) => !ignHave.has(r.label.toLowerCase())) : [])] },
    { title: 'Torque', rows: [...userTorque, ...platformTorque] },
    { title: 'Part numbers', rows: from('Part numbers') },
    { title: 'Tires', rows: from('Tires') },
    { title: 'OBD', rows: from('OBD') },
  ].filter((s) => s.rows.length);
  return { sections, belt: isEssex(vehicle) ? ESSEX_BELT : null, sources: isEssex(vehicle) ? [SRC_94] : [] };
}
