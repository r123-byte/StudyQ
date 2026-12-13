import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.180.0/build/three.module.js';
import { GLTFLoader } from 'https://cdn.jsdelivr.net/npm/three@0.180.0/examples/jsm/loaders/GLTFLoader.js?module';

const MAPLIBRE_VERSION = '5.6.0';
const MAPLIBRE_BASE = `https://cdn.jsdelivr.net/npm/maplibre-gl@${MAPLIBRE_VERSION}/dist`;

window.THREE = THREE;
window.StudyQMapReady = new Promise((resolve, reject) => {
  const style = document.createElement('link');
  style.rel = 'stylesheet';
  style.href = `${MAPLIBRE_BASE}/maplibre-gl.css`;
  document.head.append(style);

  const script = document.createElement('script');
  script.src = `${MAPLIBRE_BASE}/maplibre-gl.js`;
  script.onload = () => resolve({ maplibregl: window.maplibregl, THREE, GLTFLoader });
  script.onerror = () => reject(new Error('MapLibre GL JS failed to load'));
  document.head.append(script);
});

window.StudyQMapReady.then(
  () => window.dispatchEvent(new Event('studyq-map-ready')),
  error => {
    console.error('[StudyQ Airways] Map library failed to load:', error);
    window.dispatchEvent(new Event('studyq-map-error'));
  }
);
