(() => {
  function material(THREE, color, roughness = 0.42, metalness = 0.18) {
    return new THREE.MeshStandardMaterial({ color, roughness, metalness });
  }

  function createFallback(THREE) {
    const root = new THREE.Group();
    const airframe = material(THREE, 0xe9f2fb, 0.34, 0.24);
    const dark = material(THREE, 0x263b50, 0.52, 0.15);
    const engine = material(THREE, 0x7f96a9, 0.48, 0.26);
    const addMesh = (geometry, finish, x, y, z) => {
      const mesh = new THREE.Mesh(geometry, finish);
      mesh.position.set(x, y, z);
      mesh.frustumCulled = false;
      root.add(mesh);
      return mesh;
    };

    addMesh(new THREE.CylinderGeometry(0.08, 0.18, 2.25, 12), airframe, 0, 0, 0.12);
    addMesh(new THREE.BoxGeometry(3.3, 0.58, 0.1), airframe, 0, -0.02, 0.08);
    addMesh(new THREE.BoxGeometry(1.05, 0.28, 0.07), airframe, 0, -0.82, 0.1);
    addMesh(new THREE.BoxGeometry(0.07, 0.48, 0.38), airframe, 0, -0.82, 0.27);

    for (const x of [-0.62, 0.62]) {
      addMesh(new THREE.CylinderGeometry(0.13, 0.13, 0.62, 12), engine, x, 0.05, -0.12);
    }

    const gear = new THREE.Group();
    gear.name = 'gear';
    const wheel = new THREE.CylinderGeometry(0.1, 0.1, 0.06, 10);
    for (const x of [-0.32, 0.32]) {
      const mesh = new THREE.Mesh(wheel, dark);
      mesh.rotation.z = Math.PI / 2;
      mesh.position.set(x, -0.25, -0.17);
      gear.add(mesh);
    }
    const noseWheel = new THREE.Mesh(wheel, dark);
    noseWheel.rotation.z = Math.PI / 2;
    noseWheel.position.set(0, 0.74, -0.17);
    gear.add(noseWheel);
    root.add(gear);

    return { root, fans: [], gear, engineLateral: { right: 0.62, left: -0.62 } };
  }

  function enhanceGLB(THREE, modelRoot) {
    const fans = [];
    let gear = modelRoot.getObjectByName('gear');
    if (!gear) {
      gear = new THREE.Group();
      gear.name = 'gear';
      modelRoot.add(gear);
    }
    return { fans, gear };
  }

  window.StudyQPlane = {
    createFallback,
    enhanceGLB,
    createEnvironment: () => null
  };
})();
