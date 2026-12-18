// Live flight status: the heading above the timer follows the flight, and in fullscreen
// each new stage gets a cinematic title card.
(() => {
  const layout = document.querySelector('.study-session-layout');
  const title = document.getElementById('session-title');
  if (!layout || !title) return;

  const card = document.createElement('div');
  card.className = 'hud-announce';
  card.setAttribute('aria-live', 'polite');
  card.innerHTML = '<span class="hud-announce-kicker"></span><strong class="hud-announce-title"></strong><i class="hud-announce-line"></i><span class="hud-announce-detail"></span>';
  layout.append(card);
  const [kicker, headline, , detail] = card.children;

  const feet = meters => `${(Math.round(meters * 3.28084 / 100) * 100).toLocaleString('en-US')} ft`;

  function describe(s) {
    const f = s.flight;
    if (s.landed) return { key: 'arrived', title: `Welcome to ${s.to}`, kicker: 'Landed', detail: `${s.from} → ${s.to}`, show: true };
    if (s.mode !== 'focus') {
      const n = s.breakNo || 1;
      const label = s.breaks ? `Break ${n} of ${s.breaks} · ${s.breakMin} min` : `${s.breakMin} minute break`;
      return s.running
        ? { key: 'break', title: 'Break time', kicker: label, detail: 'Stretch, sip some water, rest your eyes', show: true }
        : { key: 'break-ready', title: 'Ready for a break?', kicker: label, detail: 'Press start when you are ready', show: true };
    }
    if (!s.running) {
      if (s.fraction <= 0 && s.remaining === s.total) return { key: 'idle', title: 'Ready for take-off?' };
      if (s.remaining === s.total) return { key: 'next-leg', title: 'Ready for the next leg?', kicker: 'Back to focus', detail: 'The flight continues from where it paused', show: true };
      return { key: 'paused', title: 'Flight paused' };
    }
    if (!f) return { key: 'idle', title: 'Ready for take-off?' };
    const d = s.dist;
    const route = `${s.from} → ${s.to}`;
    if (d < f.dLift) return { key: 'takeoff', title: 'Taking off', kicker: route, detail: `Runway ${f.depRunway}`, show: true };
    if (d < f.dD) return { key: 'climb', title: 'Climbing', kicker: 'Climb out', detail: feet(s.altM), show: true };
    if (d < f.dE) return { key: 'cruise', title: 'Cruising', kicker: 'Cruise altitude', detail: feet(f.cruiseAltM || s.altM), show: true };
    if (d < f.dTouch - (f.dTouch - f.dE) * 0.25) return { key: 'descent', title: 'Descending', kicker: route, detail: `Towards ${s.to}`, show: true };
    if (d < f.dTouch) return { key: 'approach', title: 'On final approach', kicker: s.to, detail: `Runway ${f.arrRunway}`, show: true };
    return { key: 'landing', title: 'Landing', kicker: s.to, detail: `Runway ${f.arrRunway}`, show: true };
  }

  let lastKey = null;
  function update() {
    const s = window.StudyQSession?.();
    if (!s) return;
    const now = describe(s);
    if (now.key === lastKey) return;
    const first = lastKey === null;
    lastKey = now.key;
    if (title.textContent !== now.title) {
      title.classList.remove('title-swap');
      void title.offsetWidth;
      title.textContent = now.title;
      title.classList.add('title-swap');
    }
    if (first || !now.show) return;
    kicker.textContent = now.kicker || '';
    headline.textContent = now.title;
    detail.textContent = now.detail || '';
    card.classList.remove('is-showing');
    void card.offsetWidth; // restart the animation
    card.classList.add('is-showing');
  }
  setInterval(update, 300);
})();
