(() => {
  const mapLibreVersion = '5.6.2';
  const threeVersion = '0.180.0';

  function loadMapLibre() {
    const stylesheet = document.createElement('link');
    stylesheet.rel = 'stylesheet';
    stylesheet.href = `https://cdn.jsdelivr.net/npm/maplibre-gl@${mapLibreVersion}/dist/maplibre-gl.css`;
    document.head.append(stylesheet);

    return new Promise((resolve, reject) => {
      if (window.maplibregl) {
        resolve(window.maplibregl);
        return;
      }
      const script = document.createElement('script');
      script.src = `https://cdn.jsdelivr.net/npm/maplibre-gl@${mapLibreVersion}/dist/maplibre-gl.js`;
      script.onload = () => {
        if (window.maplibregl) resolve(window.maplibregl);
        else reject(new Error('MapLibre loaded without exposing its browser API.'));
      };
      script.onerror = () => reject(new Error('MapLibre could not be downloaded.'));
      document.head.append(script);
    });
  }

  const ready = Promise.all([
    loadMapLibre(),
    import('three'),
    import(`https://cdn.jsdelivr.net/npm/three@${threeVersion}/examples/jsm/loaders/GLTFLoader.js`)
  ]).then(([maplibregl, THREE, loaderModule]) => {
    if (!loaderModule.GLTFLoader) {
      throw new Error('Three.js GLTFLoader could not be loaded.');
    }
    return { maplibregl, THREE, GLTFLoader: loaderModule.GLTFLoader };
  });

  window.StudyQMapReady = ready;
  ready.then(libraries => {
    window.maplibregl = libraries.maplibregl;
    window.THREE = libraries.THREE;
    window.dispatchEvent(new Event('studyq-map-ready'));
  }, error => {
    console.error('[StudyQ Airways] Map dependencies could not be loaded:', error);
    window.dispatchEvent(new Event('studyq-map-error'));
  });
})();
