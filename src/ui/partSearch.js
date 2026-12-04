// Search box on the 3D model: type part of a name ("pcm", "o2 b2", "front pads")
// and pick a result to fly the model to it and open its page.
import { esc } from './util.js';

// Extra words people use for parts (matched against the part key and name).
const ALIASES = {
  pcm: 'ecu ecm computer', ect_sensor: 'ect temp sender', iat_sensor: 'iat', tps: 'tps', maf: 'mass air flow',
  o2_up_1: 'b1s1 oxygen', o2_up_2: 'b2s1 oxygen', o2_down_1: 'b1s2 oxygen', o2_down_2: 'b2s2 oxygen',
  harmonic_balancer: 'damper crank pulley', fan: 'radiator fan', evap: 'gas cap canister purge', egr: 'dpfe',
  battery_cables: 'ground strap terminals', fuse_box: 'relay fuses', inertia_switch: 'fuel cutoff reset',
  brake_master: 'booster', pads_F: 'front pads', pads_R: 'rear pads', clutch_cable: 'quadrant', shifter: 'shift',
  steering_shaft: 'column u-joint', ps_hoses: 'power steering lines', window_reg_L: 'window motor', window_reg_R: 'window motor',
};

export function searchParts(parts, q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const scored = [];
  for (const p of parts) {
    const hay = `${p.name} ${p.key.replace(/_/g, ' ')} ${p.system} ${ALIASES[p.key] || ''}`.toLowerCase();
    if (!words.every((w) => hay.includes(w))) continue;
    const name = p.name.toLowerCase();
    const score = (name.startsWith(words[0]) ? 0 : name.includes(words[0]) ? 1 : 2) + name.length / 200;
    scored.push([score, p]);
  }
  return scored.sort((a, b) => a[0] - b[0]).slice(0, 12).map((x) => x[1]);
}

export function initPartSearch(app, input, list) {
  let hits = [], sel = 0;
  const draw = () => {
    if (!hits.length) { list.hidden = !input.value.trim(); list.innerHTML = input.value.trim() ? '<li class="muted small">No match</li>' : ''; return; }
    list.hidden = false;
    list.innerHTML = hits.map((p, i) => {
      const h = app.st.health.get(p.id);
      return `<li data-pid="${p.id}" class="${i === sel ? 'on' : ''}"><span class="dot lv-${h.level}"></span><span class="grow">${esc(p.name)}</span><span class="muted small">${esc(p.system)}</span></li>`;
    }).join('');
  };
  const pick = (p) => {
    if (!p) return;
    input.value = '';
    hits = [];
    list.hidden = true;
    input.blur();
    if (document.body.classList.contains('stage-hidden')) document.querySelector('[data-stage=full]')?.click();
    app.openPart(p.id);
  };
  input.addEventListener('input', () => { hits = app.st ? searchParts(app.st.parts, input.value) : []; sel = 0; draw(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { sel = Math.min(hits.length - 1, sel + 1); draw(); e.preventDefault(); }
    if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); }
    if (e.key === 'Enter') pick(hits[sel]);
    if (e.key === 'Escape') { input.value = ''; hits = []; draw(); input.blur(); }
  });
  list.addEventListener('pointerdown', (e) => { const li = e.target.closest('[data-pid]'); if (li) { e.preventDefault(); pick(hits.find((p) => p.id === +li.dataset.pid)); } });
  input.addEventListener('blur', () => setTimeout(() => { list.hidden = true; }, 150));
  input.addEventListener('focus', () => { if (hits.length) list.hidden = false; });
  // Keep the stage's own pointer handling (orbit, hold) away from the box.
  for (const ev of ['pointerdown', 'touchstart', 'wheel']) input.parentElement.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
}
