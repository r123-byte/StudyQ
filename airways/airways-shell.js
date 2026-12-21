// Shared shell behavior for the Airways pages.
(() => {
  const root = new URL('../', document.currentScript ? document.currentScript.src : location.href).href;

  const place = event => {
    if (event.pointerType && event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
    const link = event.target.closest && event.target.closest('.site-sidebar-link, .sidebar-link');
    if (!link) return;
    const rect = link.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    link.style.setProperty('--glow-x', `${(event.clientX - rect.left) / rect.width * 100}%`);
    link.style.setProperty('--glow-y', `${(event.clientY - rect.top) / rect.height * 100}%`);
  };
  document.addEventListener('pointerover', place, { passive: true });
  document.addEventListener('pointermove', place, { passive: true });

  const t = (key, fallback) => { const text = window.StudyQAirwaysI18n ? window.StudyQAirwaysI18n.t(key) : key; return text === key ? fallback : text; };
  const icon = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const groups = [
    ['nav.start', 'START HERE', [['', 'footer.home', 'Home', '', '<path d="m3 10 9-7 9 7"></path><path d="M5 9v11h14V9M9 20v-6h6v6"></path>']]],
    ['nav.study', 'STUDY', [
      ['calculator/', 'footer.calculator', 'Grade calculator', 'tone-blue', '<rect x="5" y="2.5" width="14" height="19" rx="2"></rect><path d="M8 6h8M8 10h.01M12 10h.01M16 10h.01M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01M16 18h.01"></path>'],
      ['vocab/', 'footer.vocab', 'Word trainer', 'tone-peach', '<path d="m5 8 6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6"></path>'],
      ['flashcards/', 'footer.flashcards', 'Flashcards', 'tone-lilac', '<rect x="3" y="6" width="14" height="15" rx="2"></rect><path d="M7 6V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-2"></path>'],
      ['practice-test/', 'nav.practiceTest', 'Practice Test', 'tone-blue', '<path d="M8 4H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-3"></path><rect x="8" y="2" width="8" height="4" rx="1"></rect><path d="m8 13 2 2 5-5"></path>']
    ]],
    ['nav.focus', 'FOCUS & PLAN', [
      ['pomodoro/', 'footer.pomodoro', 'Pomodoro timer', 'tone-mint', '<circle cx="12" cy="13" r="8"></circle><path d="M12 9v4l2 2M9 2h6M12 2v3M19 5l-1.5 1.5M5 5l1.5 1.5"></path>'],
      ['planner/', 'footer.planner', 'Test week planner', 'tone-sand', '<rect x="3" y="4" width="18" height="18" rx="2"></rect><path d="M16 2v4M8 2v4M3 10h18M9 15l2 2 4-4"></path>'],
      ['airways/', 'nav.airways', 'Airways', 'tone-blue', '<path d="M2 16.5l8.5-2.5 6 6 2-.5-3-7 5.5-1.5a2 2 0 0 0-1-3.8L14 8l-4-6-2 .5 1.5 7L2 12z"></path>']
    ]]
  ];

  function addSidebar() {
    if (document.querySelector('.site-sidebar, .app-sidebar') || !document.body) return;
    const html = document.documentElement;
    const nav = groups.map(([labelKey, label, links]) => `
      <div class="site-sidebar-group">
        <p class="site-sidebar-label" data-nav-i18n="${labelKey}" data-nav-default="${label.replace('&', '&amp;')}">${t(labelKey, label).replace('&', '&amp;')}</p>
        ${links.map(([href, key, text, tone, path]) => {
          const active = href === 'airways/';
          return `<a class="site-sidebar-link${active ? ' is-active' : ''}" href="${root}${href}"${active ? ' aria-current="page"' : ''}><span class="site-sidebar-icon ${tone}" aria-hidden="true">${icon(path)}</span><span data-nav-i18n="${key}" data-nav-default="${text}">${t(key, text)}</span></a>`;
        }).join('')}
      </div>`).join('');
    const aside = document.createElement('aside');
    aside.className = 'site-sidebar is-ready';
    aside.setAttribute('aria-label', t('nav.aria', 'StudyQ navigation'));
    aside.innerHTML = `
      <div class="site-sidebar-header">
        <a class="site-sidebar-brand" href="${root}"><img src="${root}logo/logo.png" alt=""><span class="brand-wordmark"><img src="${root}logo/studyq-wordmark.svg" alt="StudyQ"></span></a>
        <button class="site-sidebar-toggle" type="button" aria-label="${t('nav.collapse', 'Collapse navigation')}" aria-expanded="${!html.classList.contains('site-nav-collapsed')}">${icon('<path d="m11 17-5-5 5-5"></path><path d="m18 17-5-5 5-5"></path>')}</button>
      </div>
      <nav class="site-sidebar-nav" aria-label="${t('nav.tools', 'Study tools')}" data-nav-aria="nav.tools">${nav}</nav>
      <div class="site-sidebar-note"><span class="site-sidebar-note-icon" aria-hidden="true">✦</span><p data-nav-i18n="nav.note" data-nav-default="Free tools, made for students.">${t('nav.note', 'Free tools, made for students.')}</p></div>`;
    document.body.prepend(aside);
    html.classList.add('has-site-sidebar');
    const relabel = () => {
      aside.setAttribute('aria-label', t('nav.aria', 'StudyQ navigation'));
      aside.querySelectorAll('[data-nav-i18n]').forEach(el => { el.textContent = t(el.dataset.navI18n, el.dataset.navDefault).replace('&amp;', '&'); });
      const navEl = aside.querySelector('[data-nav-aria]');
      if (navEl) navEl.setAttribute('aria-label', t('nav.tools', 'Study tools'));
      const collapsed = html.classList.contains('site-nav-collapsed');
      aside.querySelector('.site-sidebar-toggle').setAttribute('aria-label', collapsed ? t('nav.expand', 'Expand navigation') : t('nav.collapse', 'Collapse navigation'));
    };
    window.addEventListener('studyq-language', relabel);
    const toggle = aside.querySelector('.site-sidebar-toggle');
    toggle.addEventListener('click', () => {
      const collapsed = html.classList.toggle('site-nav-collapsed');
      toggle.setAttribute('aria-expanded', String(!collapsed));
      toggle.setAttribute('aria-label', collapsed ? t('nav.expand', 'Expand navigation') : t('nav.collapse', 'Collapse navigation'));
    });
  }

  const check = () => window.setTimeout(addSidebar, 700);
  if (document.readyState === 'complete') check();
  else window.addEventListener('load', check, { once: true });
})();
