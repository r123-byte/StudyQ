/* StudyQ Airways EN / NL translations. Works with the existing language picker UI. */
(() => {
  const STORAGE_KEY = 'StudyQ-language';
  const dict = {
    en: {
      'nav.aria': 'StudyQ navigation',
      'nav.start': 'START HERE',
      'nav.study': 'STUDY',
      'nav.focus': 'FOCUS & PLAN',
      'nav.practiceTest': 'Practice Test',
      'nav.airways': 'Airways',
      'nav.note': 'Free tools, made for students.',
      'nav.collapse': 'Collapse navigation',
      'nav.expand': 'Expand navigation',
      'nav.tools': 'Study tools',
      'footer.credit': 'StudyQ Airways model and imagery (modified by StudyQ) ·',
      // Airport cities
      'city.AMS': 'Amsterdam',
      'city.LHR': 'London',
      'city.CDG': 'Paris',
      'city.FRA': 'Frankfurt',
      'city.JFK': 'New York',
      'city.SIN': 'Singapore',
      'city.HND': 'Tokyo',
      'city.YYZ': 'Toronto',
      // Shared chrome
      'back.home': 'Back to home',
      'back.changeSession': 'Change session',
      'back.changeFlight': 'Change flight',
      'lang.label': 'Language: English',
      'lang.en': 'English',
      'lang.nl': 'Dutch',
      // Footer
      'footer.description': 'Made by students, for students. Free tools to study smarter, stay focused and ace your tests.',
      'footer.tools': 'Tools',
      'footer.calculator': 'Grade calculator',
      'footer.pomodoro': 'Pomodoro timer',
      'footer.planner': 'Test week planner',
      'footer.vocab': 'Word trainer',
      'footer.flashcards': 'Flashcards',
      'footer.support': 'Support',
      'footer.home': 'Home',
      'footer.contact': 'Contact',
      'footer.privacy': 'Privacy policy',
      'footer.copyright': '© 2026 StudyQ. All rights reserved.',
      // Booking
      'book.title': 'StudyQ Airways | Book a study flight',
      'book.h1': 'StudyQ Airways',
      'book.tagline': 'Choose your route. Plan a study session. Enjoy the journey.',
      'book.sim': 'Choose a route for the scene and set how long you want to focus. Airways does not use real flight schedules.',
      'book.tab.new': 'Start a new flight',
      'book.tab.history': 'My previous flights',
      'book.from': 'From',
      'book.to': 'To',
      'book.chooseAirport': 'Choose airport',
      'book.duration': 'Study duration',
      'book.breaks': 'Breaks',
      'book.breaks.off': 'No breaks',
      'book.breaks.5': '5 min breaks',
      'book.breaks.10': '10 min breaks',
      'book.breaks.15': '15 min breaks',
      'book.breaks.custom': 'Custom time',
      'book.customFocus': 'Your own focus time',
      'book.customFocusHint': 'Pick anything between 5 minutes and 24 hours.',
      'book.customBreak': 'Your own break time',
      'book.customBreakHint': 'On flights longer than 20 minutes, this break starts after every 20 minutes of focus.',
      'book.tip.title': 'That is a long flight',
      'book.tip.action': 'Turn on 5 min breaks',
      'book.tip.landing': 'Landing',
      'book.reset': 'Reset',
      'book.find': 'Find a flight',
      'book.history.h2': 'Your previous flights',
      'book.history.p': 'Flights you left halfway show as ongoing, so you can pick up where you stopped.',
      'book.history.clear': 'Clear history',
      'book.history.empty': 'No flights yet. Start a new flight and it will show up here.',
      'book.history.start': 'Start a new flight',
      'book.status.reset': 'Preferences reset.',
      'book.status.needAirports': 'Choose an origin and destination to continue.',
      'book.status.sameAirport': 'Choose two different airports for your journey.',
      'book.status.customFocus': 'Pick a custom focus time between 5 minutes and 24 hours.',
      'book.status.customBreak': 'Pick a custom break between 1 and 90 minutes.',
      'book.searchAirport': 'Search city or airport',
      'book.noAirports': 'No matching airports',
      'book.ongoing': 'Ongoing',
      'book.completed': 'Completed',
      'book.resume': 'Resume',
      'book.flyAgain': 'Fly again',
      'book.remove': 'Remove flight',
      // Boarding
      'board.title': 'Boarding Pass | StudyQ Airways',
      'board.h1': 'Your boarding pass',
      'board.sub': 'Check your flight details, then head to the gate.',
      'board.tag': 'Focus class',
      'board.tag.real': 'Real flight time',
      'board.tag.custom': 'Custom focus',
      'board.flight': 'Flight',
      'board.date': 'Date',
      'board.departs': 'Departs',
      'board.arrives': 'Arrives',
      'board.gate': 'Gate',
      'board.seat': 'Seat',
      'board.distance': 'Distance',
      'board.boarding': 'Boarding',
      'board.now': 'Now',
      'board.go': 'Go',
      'board.error': 'Choose a route first. Go back and pick two different airports.',
      'board.change': 'Change flight',
      // Session
      'session.title': 'Study Session | StudyQ Airways',
      'session.ready': 'Ready for take-off?',
      'session.takingOff': 'Taking off',
      'session.climbing': 'Climbing',
      'session.cruising': 'Cruising',
      'session.descent': 'Get ready for landing',
      'session.landing': 'Landing',
      'session.arrived': 'Welcome to {city}',
      'session.shortBreak': 'Short break',
      'session.longBreak': 'Long break',
      'session.focus': 'Focus',
      'session.following': 'Following plane',
      'session.follow': 'Follow plane',
      'session.resetView': 'Reset view',
      'session.start': 'Start',
      'session.pause': 'Pause',
      'session.resume': 'Resume',
      'session.currentTime': 'Current time:',
      'session.fullscreen': 'Fullscreen flight',
      'session.fullscreenMap': 'Fullscreen map',
      'session.exitFullscreen': 'Exit fullscreen',
      'session.soundOn': 'Sound on',
      'session.soundOff': 'Sound off',
      'session.progress': '{pct}% along route',
      'session.status.running': 'Focus session in progress. Simulated route position follows the timer.',
      'session.status.break': 'Break timer in progress.',
      'session.status.paused': 'Session paused. The simulated route has paused too.',
      'session.status.welcome': 'Welcome back. Your flight is paused where you left it.',
      'session.status.choose': 'Return to Airways and choose two different airports and a study duration.',
      'session.chooseTitle': 'Choose a route first',
      // Duration presets
      'dur.real': 'Real flight time',
      'dur.30': '30 minutes',
      'dur.60': '1 hour',
      'dur.90': '1.5 hours',
      'dur.120': '2 hours',
      'dur.180': '3 hours',
      'dur.240': '4 hours',
      'dur.flexible': 'Flexible / Any duration',
      'lang.choose': 'Choose language',
      'lang.field': 'Language',
      'unit.h': 'h',
      'unit.min': 'min',
      // Booking: tip, labels, history
      'book.tip.titleTime': '{time} is a long flight',
      'book.tip.textOff': 'Breaks are switched off. For a session this long, a short break in between keeps you sharp all the way to landing.',
      'book.tip.textOn': 'Take a short break in between. A few minutes away from the screen helps you stay focused until landing.',
      'book.aria.ongoing': 'Ongoing flights',
      'book.aria.tabs': 'Airways',
      'book.aria.origin': 'Choose origin airport',
      'book.aria.destination': 'Choose destination airport',
      'book.aria.searchOrigin': 'Search origin airport',
      'book.aria.searchDestination': 'Search destination airport',
      'book.aria.duration': 'Preferred study duration',
      'book.aria.breaks': 'Preferred break length',
      'book.aria.customHours': 'Custom hours',
      'book.aria.customMinutes': 'Custom minutes',
      'book.aria.customBreak': 'Custom break minutes',
      'book.swap': 'Swap airports',
      'book.swapAria': 'Swap origin and destination',
      'book.history.cities': '{from} to {to}',
      'book.history.progressAria': '{pct}% of the flight completed',
      'book.history.removeAria': 'Remove {from} to {to} flight',
      'dur.customValue': 'Custom · {time}',
      'dur.realValue': 'Real flight time · {time}',
      'board.seatLabel': 'Seat {seat}',
      // Session extras
      'session.heading': 'StudyQ Airways study session',
      'session.regionAria': 'Study session',
      'session.mapAria': 'Interactive satellite map showing your simulated route',
      'session.mapLoading': 'Loading the satellite map…',
      'session.mapUnavailable': 'The interactive map is unavailable in this browser. Your study timer is still ready.',
      'session.mapKeyMissing': 'Add your MapTiler API key in results.js to show the satellite map. Your study timer is still ready.',
      'session.mapKeyRejected': 'MapTiler rejected the API key. Check the key and its allowed domains.',
      'session.mapInvalidRoute': 'Choose a valid route to show the map.',
      'session.status.focusDone': 'Focus block complete. Take a break before the next one.',
      'session.status.complete': 'Study session complete. The simulated route has reached its destination.',
      'session.status.breakDone': 'Break complete. Start the next focus block when you are ready.',
      'dur.custom': 'Custom time'
    },
    nl: {
      'nav.aria': 'StudyQ-navigatie',
      'nav.start': 'BEGIN HIER',
      'nav.study': 'STUDEREN',
      'nav.focus': 'FOCUS & PLANNEN',
      'nav.practiceTest': 'Oefentoets',
      'nav.airways': 'Airways',
      'nav.note': 'Gratis tools, gemaakt voor studenten.',
      'nav.collapse': 'Navigatie inklappen',
      'nav.expand': 'Navigatie uitklappen',
      'nav.tools': 'Studietools',
      'footer.credit': 'StudyQ Airways-model en beeldmateriaal (aangepast door StudyQ) ·',
      'city.AMS': 'Amsterdam',
      'city.LHR': 'Londen',
      'city.CDG': 'Parijs',
      'city.FRA': 'Frankfurt',
      'city.JFK': 'New York',
      'city.SIN': 'Singapore',
      'city.HND': 'Tokio',
      'city.YYZ': 'Toronto',
      'back.home': 'Terug naar home',
      'back.changeSession': 'Sessie wijzigen',
      'back.changeFlight': 'Vlucht wijzigen',
      'lang.label': 'Taal: Nederlands',
      'lang.en': 'Engels',
      'lang.nl': 'Nederlands',
      'footer.description': 'Gemaakt door studenten, voor studenten. Gratis tools om slimmer te studeren, gefocust te blijven en je toetsen te halen.',
      'footer.tools': 'Tools',
      'footer.calculator': 'Cijfercalculator',
      'footer.pomodoro': 'Pomodoro-timer',
      'footer.planner': 'Toetsweekplanner',
      'footer.vocab': 'Woordentrainer',
      'footer.flashcards': 'Flashcards',
      'footer.support': 'Support',
      'footer.home': 'Home',
      'footer.contact': 'Contact',
      'footer.privacy': 'Privacybeleid',
      'footer.copyright': '© 2026 StudyQ. Alle rechten voorbehouden.',
      'book.title': 'StudyQ Airways | Boek een studiesessie',
      'book.h1': 'StudyQ Airways',
      'book.tagline': 'Kies je route. Plan een studiesessie. Geniet van de reis.',
      'book.sim': 'Kies een route voor de scène en stel in hoe lang je wilt focussen. Airways gebruikt geen echte vluchtschema’s.',
      'book.tab.new': 'Nieuwe vlucht starten',
      'book.tab.history': 'Mijn eerdere vluchten',
      'book.from': 'Van',
      'book.to': 'Naar',
      'book.chooseAirport': 'Kies luchthaven',
      'book.duration': 'Studieduur',
      'book.breaks': 'Pauzes',
      'book.breaks.off': 'Geen pauzes',
      'book.breaks.5': 'Pauzes van 5 min',
      'book.breaks.10': 'Pauzes van 10 min',
      'book.breaks.15': 'Pauzes van 15 min',
      'book.breaks.custom': 'Aangepaste tijd',
      'book.customFocus': 'Je eigen focustijd',
      'book.customFocusHint': 'Kies iets tussen 5 minuten en 24 uur.',
      'book.customBreak': 'Je eigen pauzetijd',
      'book.customBreakHint': 'Bij vluchten langer dan 20 minuten begint deze pauze na elke 20 minuten focus.',
      'book.tip.title': 'Dat is een lange vlucht',
      'book.tip.action': 'Zet pauzes van 5 min aan',
      'book.tip.landing': 'Landing',
      'book.reset': 'Reset',
      'book.find': 'Zoek een vlucht',
      'book.history.h2': 'Je eerdere vluchten',
      'book.history.p': 'Vluchten die je halverwege stopte staan als lopend, zodat je verder kunt gaan waar je was.',
      'book.history.clear': 'Geschiedenis wissen',
      'book.history.empty': 'Nog geen vluchten. Start een nieuwe vlucht en die verschijnt hier.',
      'book.history.start': 'Nieuwe vlucht starten',
      'book.status.reset': 'Voorkeuren gereset.',
      'book.status.needAirports': 'Kies een vertrek- en aankomstluchthaven om door te gaan.',
      'book.status.sameAirport': 'Kies twee verschillende luchthavens voor je reis.',
      'book.status.customFocus': 'Kies een focustijd tussen 5 minuten en 24 uur.',
      'book.status.customBreak': 'Kies een pauze tussen 1 en 90 minuten.',
      'book.searchAirport': 'Zoek stad of luchthaven',
      'book.noAirports': 'Geen luchthavens gevonden',
      'book.ongoing': 'Lopend',
      'book.completed': 'Voltooid',
      'book.resume': 'Hervatten',
      'book.flyAgain': 'Opnieuw vliegen',
      'book.remove': 'Vlucht verwijderen',
      'board.title': 'Boardingpass | StudyQ Airways',
      'board.h1': 'Je boardingpass',
      'board.sub': 'Controleer je vluchtgegevens en ga naar de gate.',
      'board.tag': 'Focusklasse',
      'board.tag.real': 'Echte vliegtijd',
      'board.tag.custom': 'Aangepaste focus',
      'board.flight': 'Vlucht',
      'board.date': 'Datum',
      'board.departs': 'Vertrek',
      'board.arrives': 'Aankomst',
      'board.gate': 'Gate',
      'board.seat': 'Stoel',
      'board.distance': 'Afstand',
      'board.boarding': 'Instappen',
      'board.now': 'Nu',
      'board.go': 'Naar gate',
      'board.error': 'Kies eerst een route. Ga terug en kies twee verschillende luchthavens.',
      'board.change': 'Vlucht wijzigen',
      'session.title': 'Studiesessie | StudyQ Airways',
      'session.ready': 'Klaar voor vertrek?',
      'session.takingOff': 'Opstijgen',
      'session.climbing': 'Klimmen',
      'session.cruising': 'Kruisvlucht',
      'session.descent': 'Maak je klaar voor de landing',
      'session.landing': 'Landing',
      'session.arrived': 'Welkom in {city}',
      'session.shortBreak': 'Korte pauze',
      'session.longBreak': 'Lange pauze',
      'session.focus': 'Focus',
      'session.following': 'Volgt vliegtuig',
      'session.follow': 'Volg vliegtuig',
      'session.resetView': 'Weergave resetten',
      'session.start': 'Start',
      'session.pause': 'Pauzeren',
      'session.resume': 'Hervatten',
      'session.currentTime': 'Huidige tijd:',
      'session.fullscreen': 'Vlucht volledig scherm',
      'session.fullscreenMap': 'Kaart volledig scherm',
      'session.exitFullscreen': 'Volledig scherm verlaten',
      'session.soundOn': 'Geluid aan',
      'session.soundOff': 'Geluid uit',
      'session.progress': '{pct}% van de route',
      'session.status.running': 'Focussessie bezig. De gesimuleerde route volgt de timer.',
      'session.status.break': 'Pauzetimer loopt.',
      'session.status.paused': 'Sessie gepauzeerd. De gesimuleerde route is ook gepauzeerd.',
      'session.status.welcome': 'Welkom terug. Je vlucht staat stil waar je was gebleven.',
      'session.status.choose': 'Ga terug naar Airways en kies twee verschillende luchthavens en een studieduur.',
      'session.chooseTitle': 'Kies eerst een route',
      'dur.real': 'Echte vliegtijd',
      'dur.30': '30 minuten',
      'dur.60': '1 uur',
      'dur.90': '1,5 uur',
      'dur.120': '2 uur',
      'dur.180': '3 uur',
      'dur.240': '4 uur',
      'dur.flexible': 'Flexibel / Elke duur',
      'lang.choose': 'Kies taal',
      'lang.field': 'Taal',
      'unit.h': 'u',
      'unit.min': 'min',
      'book.tip.titleTime': '{time} is een lange vlucht',
      'book.tip.textOff': 'Pauzes staan uit. Bij een sessie van deze lengte houdt een korte pauze tussendoor je scherp tot aan de landing.',
      'book.tip.textOn': 'Neem tussendoor een korte pauze. Een paar minuten weg van het scherm helpt je gefocust te blijven tot de landing.',
      'book.aria.ongoing': 'Lopende vluchten',
      'book.aria.tabs': 'Airways',
      'book.aria.origin': 'Kies vertrekluchthaven',
      'book.aria.destination': 'Kies aankomstluchthaven',
      'book.aria.searchOrigin': 'Zoek vertrekluchthaven',
      'book.aria.searchDestination': 'Zoek aankomstluchthaven',
      'book.aria.duration': 'Gewenste studieduur',
      'book.aria.breaks': 'Gewenste pauzelengte',
      'book.aria.customHours': 'Aangepaste uren',
      'book.aria.customMinutes': 'Aangepaste minuten',
      'book.aria.customBreak': 'Aangepaste pauzeminuten',
      'book.swap': 'Luchthavens omwisselen',
      'book.swapAria': 'Vertrek en aankomst omwisselen',
      'book.history.cities': '{from} naar {to}',
      'book.history.progressAria': '{pct}% van de vlucht voltooid',
      'book.history.removeAria': 'Vlucht {from} naar {to} verwijderen',
      'dur.customValue': 'Aangepast · {time}',
      'dur.realValue': 'Echte vliegtijd · {time}',
      'board.seatLabel': 'Stoel {seat}',
      'session.heading': 'StudyQ Airways-studiesessie',
      'session.regionAria': 'Studiesessie',
      'session.mapAria': 'Interactieve satellietkaart met je gesimuleerde route',
      'session.mapLoading': 'Satellietkaart laden…',
      'session.mapUnavailable': 'De interactieve kaart is niet beschikbaar in deze browser. Je studietimer werkt nog steeds.',
      'session.mapKeyMissing': 'Voeg je MapTiler-API-sleutel toe in results.js om de satellietkaart te tonen. Je studietimer werkt nog steeds.',
      'session.mapKeyRejected': 'MapTiler heeft de API-sleutel geweigerd. Controleer de sleutel en de toegestane domeinen.',
      'session.mapInvalidRoute': 'Kies een geldige route om de kaart te tonen.',
      'session.status.focusDone': 'Focusblok voltooid. Neem een pauze voor het volgende blok.',
      'session.status.complete': 'Studiesessie voltooid. De gesimuleerde route heeft de bestemming bereikt.',
      'session.status.breakDone': 'Pauze voorbij. Start het volgende focusblok wanneer je klaar bent.',
      'dur.custom': 'Aangepaste tijd'
    }
  };

  function getLang() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'nl' || saved === 'en') return saved;
    } catch {}
    const html = document.documentElement.lang;
    if (html && html.toLowerCase().startsWith('nl')) return 'nl';
    return 'en';
  }

  function t(key, vars) {
    const lang = window.StudyQAirwaysI18n?.lang || getLang();
    let text = (dict[lang] && dict[lang][key]) || (dict.en && dict.en[key]) || key;
    if (vars) {
      Object.keys(vars).forEach(k => {
        text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), vars[k]);
      });
    }
    return text;
  }

  function apply(lang) {
    const pack = dict[lang] || dict.en;
    document.documentElement.lang = lang === 'nl' ? 'nl' : 'en';

    // data-i18n elements
    document.querySelectorAll('[data-i18n]').forEach(el => {
      const key = el.getAttribute('data-i18n');
      if (!key || pack[key] == null) return;
      if (el.tagName === 'TITLE') {
        document.title = pack[key];
      } else if (el.hasAttribute('data-i18n-html')) {
        el.innerHTML = pack[key];
      } else {
        el.textContent = pack[key];
      }
    });

    // data-i18n-placeholder
    document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
      const key = el.getAttribute('data-i18n-placeholder');
      if (key && pack[key] != null) el.setAttribute('placeholder', pack[key]);
    });

    // data-i18n-title (tooltips)
    document.querySelectorAll('[data-i18n-title]').forEach(el => {
      const key = el.getAttribute('data-i18n-title');
      if (key && pack[key] != null) el.setAttribute('title', pack[key]);
    });

    // data-i18n-aria
    document.querySelectorAll('[data-i18n-aria]').forEach(el => {
      const key = el.getAttribute('data-i18n-aria');
      if (key && pack[key] != null) el.setAttribute('aria-label', pack[key]);
    });

    // Footer keys used by site footer-i18n
    document.querySelectorAll('[data-footer-i18n]').forEach(el => {
      const key = 'footer.' + el.getAttribute('data-footer-i18n');
      if (pack[key] != null) el.textContent = pack[key];
    });

    // Language picker chrome
    const current = document.getElementById('language-current');
    if (current) current.textContent = lang === 'nl' ? pack['lang.nl'] : pack['lang.en'];
    const trigger = document.getElementById('language-trigger');
    if (trigger) trigger.setAttribute('aria-label', pack['lang.label']);
    const select = document.getElementById('language-select');
    if (select) { select.value = lang; select.setAttribute('aria-label', pack['lang.field']); }
    document.querySelectorAll('#language-select option').forEach(option => { if (pack['lang.' + option.value]) option.textContent = pack['lang.' + option.value]; });
    const menu = document.getElementById('language-menu');
    if (menu) menu.setAttribute('aria-label', pack['lang.choose']);
    document.querySelectorAll('.language-option').forEach(btn => {
      const code = btn.getAttribute('data-language');
      btn.setAttribute('aria-checked', String(code === lang));
      const span = btn.querySelector('span');
      if (span && pack['lang.' + code]) span.textContent = pack['lang.' + code];
    });
    // Flag on trigger
    const flag = trigger && trigger.querySelector('.language-flag');
    if (flag) {
      const src = lang === 'nl'
        ? (flag.src.includes('assets/') ? flag.src.replace(/flag-[^/]+\.svg.*/, 'flag-netherlands.svg') : '../assets/flag-netherlands.svg')
        : (flag.src.includes('assets/') ? flag.src.replace(/flag-[^/]+\.svg.*/, 'flag-england.svg') : '../assets/flag-england.svg');
      // Prefer existing path depth
      if (flag.getAttribute('src')) {
        flag.setAttribute('src', flag.getAttribute('src').replace(/flag-[a-z-]+\.svg/i, lang === 'nl' ? 'flag-netherlands.svg' : 'flag-england.svg'));
      }
    }

    window.StudyQAirwaysI18n.lang = lang;
    window.dispatchEvent(new CustomEvent('studyq-language', { detail: { language: lang } }));
  }

  function setLang(lang) {
    if (lang !== 'en' && lang !== 'nl') return;
    try { localStorage.setItem(STORAGE_KEY, lang); } catch {}
    apply(lang);
  }

  function wirePicker() {
    const select = document.getElementById('language-select');
    if (select) select.addEventListener('change', () => setLang(select.value));
  }

  window.StudyQAirwaysI18n = {
    t,
    setLang,
    getLang,
    apply,
    dict,
    lang: getLang()
  };

  const boot = () => {
    wirePicker();
    apply(getLang());
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
