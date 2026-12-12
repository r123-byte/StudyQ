import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js';

window.THREE = THREE;
window.StudyQGlobeReady = new Promise((resolve, reject) => {
  const script = document.createElement('script');
  script.src = 'https://cdn.jsdelivr.net/npm/globe.gl@2.46.2';
  script.onload = () => resolve(window.Globe);
  script.onerror = () => reject(new Error('globe.gl failed to load'));
  document.head.append(script);
});

window.StudyQGlobeReady.then(
  () => window.dispatchEvent(new Event('studyq-globe-ready')),
  error => {
    console.error('[StudyQ Airways] Globe library failed to load:', error);
    window.dispatchEvent(new Event('studyq-globe-error'));
  }
);
