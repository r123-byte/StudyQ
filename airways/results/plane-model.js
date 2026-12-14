/* StudyQ Airways: 3D airliner model.
 *
 * Coordinates: nose points to +Y, the right (starboard) wing is +X, +Z is up. One unit is roughly 11 m.
 * Everything is built from code (no model files): lofted airfoil wings, a lathe fuselage and nacelles,
 * and painted canvas textures for the livery and panel lines.
 *
 * window.StudyQPlane.create(THREE)               -> { root, parts }
 * window.StudyQPlane.createEnvironment(THREE, r) -> reflection texture for scene.environment
 */
(() => {
  const SPAN = 3.3;
  const GROUND_OFFSET = 0.62;

  function canvasTexture(THREE, width, height, draw) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    draw(canvas.getContext('2d'), width, height);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 8;
    return texture;
  }

  // Lofts an airfoil-section surface through a list of stations.
  // Station: { x, yLE, chord, tc (thickness/chord), z, twist }. Span runs along +X, chord along -Y.
  // UVs: u = span fraction, v = 0.5..1 for the upper surface (LE..TE), 0.5..0 for the lower surface.
  function loft(THREE, stations, camber = 0.02, N = 20) {
    const cs = [];
    for (let i = 0; i <= N; i += 1) cs.push((1 - Math.cos(Math.PI * i / N)) / 2);
    const thickness = (c, t) => 5 * t * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c ** 3 - 0.1036 * c ** 4);
    const positions = [];
    const uvs = [];
    const indices = [];
    const ring = N + 1;
    stations.forEach((s, j) => {
      const eta = j / (stations.length - 1);
      [1, -1].forEach(side => {
        cs.forEach(c => {
          const t = thickness(c, s.tc) * side;
          const yc = camber * 4 * c * (1 - c);
          positions.push(s.x, s.yLE - c * s.chord, s.z + (yc + t) * s.chord + (c - 0.25) * s.chord * Math.sin(s.twist || 0));
          uvs.push(eta, side > 0 ? 0.5 + 0.5 * c : 0.5 - 0.5 * c);
        });
      });
    });
    const at = (j, side, i) => j * ring * 2 + (side > 0 ? 0 : ring) + i;
    for (let j = 0; j < stations.length - 1; j += 1) {
      for (let i = 0; i < N; i += 1) {
        [1, -1].forEach(side => {
          const a = at(j, side, i);
          const b = at(j, side, i + 1);
          const c = at(j + 1, side, i + 1);
          const d = at(j + 1, side, i);
          if (side > 0) indices.push(a, d, b, b, d, c);
          else indices.push(a, b, d, b, c, d);
        });
      }
    }
    // Flat cap on the tip so the wing is closed.
    const base = positions.length / 3;
    const tipStart = (stations.length - 1) * ring * 2;
    for (let i = 0; i <= N; i += 1) {
      [0, ring].forEach(offset => {
        const k = (tipStart + offset + i) * 3;
        positions.push(positions[k], positions[k + 1], positions[k + 2]);
        uvs.push(1, 0.5);
      });
    }
    for (let i = 0; i < N; i += 1) {
      const a = base + i * 2;
      const b = base + i * 2 + 1;
      const c = base + (i + 1) * 2 + 1;
      const d = base + (i + 1) * 2;
      indices.push(a, b, d, b, c, d);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
  }

  function stationsFrom(count, at) {
    const out = [];
    for (let k = 0; k < count; k += 1) out.push(at(k / (count - 1)));
    return out;
  }
  const mix = (a, b, t) => a + (b - a) * t;

  // ── Textures ─────────────────────────────────────────────────────────
  function fuselageTexture(THREE, profile) {
    const W = 1024;
    const H = 2048;
    // profile is ordered tail to nose with increasing y, and a lathe's v coordinate is the index fraction.
    const vOf = y => {
      let lo = 0;
      let hi = profile.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (profile[mid].y <= y) lo = mid; else hi = mid;
      }
      const t = (y - profile[lo].y) / ((profile[hi].y - profile[lo].y) || 1);
      return (lo + Math.min(1, Math.max(0, t))) / (profile.length - 1);
    };
    const py = y => (1 - vOf(y)) * H;
    return canvasTexture(THREE, W, H, (ctx) => {
      const base = ctx.createLinearGradient(0, 0, W, 0);
      [[0, '#fafbfd'], [0.14, '#f7f9fb'], [0.3, '#eef2f6'], [0.42, '#d8e0e9'], [0.5, '#b3c0cf'], [0.58, '#d8e0e9'], [0.7, '#eef2f6'], [0.86, '#f7f9fb'], [1, '#fafbfd']]
        .forEach(([stop, color]) => base.addColorStop(stop, color));
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, W, H);

      ctx.fillStyle = '#7f8c9b';                       // radome
      ctx.fillRect(0, 0, W, py(1.8));
      ctx.fillStyle = '#9aa7b6';                       // tail cone / APU
      ctx.fillRect(0, py(-1.74), W, H - py(-1.74));

      const sides = [0.25, 0.75];
      sides.forEach(centerU => {
        // Cheatline: a bold blue band with a thin light-blue line below it.
        ctx.fillStyle = '#1e63b0';
        const stripeU = centerU + (centerU < 0.5 ? 0.012 : -0.012);
        ctx.fillRect((stripeU - 0.016) * W, py(1.52), 0.032 * W, py(-1.5) - py(1.52));
        ctx.fillStyle = '#6cc0f2';
        const lineU = stripeU + (centerU < 0.5 ? 0.027 : -0.027);
        ctx.fillRect((lineU - 0.004) * W, py(1.46), 0.008 * W, py(-1.42) - py(1.46));
      });

      // Passenger windows (both sides).
      ctx.fillStyle = '#14273a';
      [0.218, 0.782].forEach(u => {
        for (let y = -1.0; y <= 1.02; y += 0.085) {
          const w = 0.0235 * W;
          const h = Math.abs(py(y - 0.02) - py(y + 0.02));
          const x = u * W - w / 2;
          const top = py(y + 0.02);
          const r = Math.min(w, h) / 2;
          ctx.beginPath();
          ctx.moveTo(x + r, top);
          ctx.arcTo(x + w, top, x + w, top + h, r);
          ctx.arcTo(x + w, top + h, x, top + h, r);
          ctx.arcTo(x, top + h, x, top, r);
          ctx.arcTo(x, top, x + w, top, r);
          ctx.closePath();
          ctx.fill();
        }
      });

      // A350-style black cockpit mask: wraps the crown over the windows, then sweeps up
      // aft into the narrow crown stripe that fades out behind the cockpit.
      const maskGrad = ctx.createLinearGradient(0, py(1.64), 0, py(1.36));
      maskGrad.addColorStop(0, '#181d23');
      maskGrad.addColorStop(1, '#10141a');
      ctx.fillStyle = maskGrad;
      // Starboard half: u = 0 is the crown seam, u = .272 is 98 degrees around.
      ctx.beginPath();
      ctx.moveTo(0, py(1.64));
      ctx.lineTo(0.272 * W, py(1.64));
      ctx.lineTo(0.272 * W, py(1.42));
      ctx.quadraticCurveTo(0.262 * W, py(1.365), 0.084 * W, py(1.36));
      ctx.lineTo(0, py(1.36));
      ctx.closePath();
      ctx.fill();
      // Port half, mirrored around the crown seam.
      ctx.beginPath();
      ctx.moveTo(W, py(1.64));
      ctx.lineTo(0.728 * W, py(1.64));
      ctx.lineTo(0.728 * W, py(1.42));
      ctx.quadraticCurveTo(0.738 * W, py(1.365), 0.916 * W, py(1.36));
      ctx.lineTo(W, py(1.36));
      ctx.closePath();
      ctx.fill();

      // Black crown stripe trailing aft of the cockpit, fading away like the A350's.
      const crownFade = ctx.createLinearGradient(0, py(1.4), 0, py(0.9));
      crownFade.addColorStop(0, 'rgba(17,21,26,.95)');
      crownFade.addColorStop(0.7, 'rgba(17,21,26,.55)');
      crownFade.addColorStop(1, 'rgba(17,21,26,0)');
      ctx.fillStyle = crownFade;
      [0, 0.925].forEach(u0 => ctx.fillRect(u0 * W, py(1.4), 0.075 * W, py(0.9) - py(1.4)));

      // Doors and service panels.
      ctx.strokeStyle = 'rgba(70,90,112,.55)';
      ctx.lineWidth = 2.5;
      [[1.12, 1.26], [-1.16, -1.02], [0.38, 0.5]].forEach(([y0, y1]) => {
        [0.205, 0.795].forEach(u => ctx.strokeRect((u - 0.016) * W, py(y1), 0.032 * W, py(y0) - py(y1)));
      });

      // Airline name above the windows (reads toward the nose on the right side, like real liveries).
      ctx.fillStyle = '#174f87';
      ctx.font = 'italic 800 62px "Trebuchet MS", Arial, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.save();
      ctx.translate(0.178 * W, (py(0.15) + py(0.15)) / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.fillText('StudyQ', 0, 0);
      ctx.restore();
      ctx.save();
      ctx.translate(0.822 * W, py(0.15));
      ctx.rotate(Math.PI / 2);
      ctx.textAlign = 'center';
      ctx.fillText('StudyQ', 0, 0);
      ctx.restore();
    });
  }

  function surfaceTexture(THREE, options) {
    const W = 1024;
    const H = 512;
    return canvasTexture(THREE, W, H, (ctx) => {
      const x = e => e * W;
      const y = c => (0.5 - 0.5 * c) * H;          // chord fraction -> canvas row on the upper surface
      const top = ctx.createLinearGradient(0, 0, 0, H / 2);
      top.addColorStop(0, options.trailing);
      top.addColorStop(1, options.leading);
      ctx.fillStyle = top;
      ctx.fillRect(0, 0, W, H / 2);
      ctx.fillStyle = options.lower;
      ctx.fillRect(0, H / 2, W, H / 2);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = options.line;
      (options.surfaces || []).forEach(s => {
        ctx.fillStyle = s.fill || 'rgba(0,0,0,0.05)';
        const rx = x(s.e0);
        const ry = y(s.c1);
        const rw = x(s.e1) - x(s.e0);
        const rh = y(s.c0) - y(s.c1);
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeRect(rx, ry, rw, rh);
      });
      (options.lines || []).forEach(l => {
        ctx.beginPath();
        ctx.moveTo(x(l.e0), y(l.c0));
        ctx.lineTo(x(l.e1), y(l.c1));
        ctx.stroke();
      });
      if (options.emblem) options.emblem(ctx, W, H);
    });
  }

  function fanTexture(THREE) {
    return canvasTexture(THREE, 256, 256, (ctx, W, H) => {
      ctx.fillStyle = '#10151b';
      ctx.fillRect(0, 0, W, H);
      ctx.translate(W / 2, H / 2);
      for (let i = 0; i < 22; i += 1) {
        ctx.rotate(Math.PI * 2 / 22);
        const g = ctx.createLinearGradient(0, 0, 0, -118);
        g.addColorStop(0, '#2c3540');
        g.addColorStop(1, '#8a97a6');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(-3, -18);
        ctx.quadraticCurveTo(14, -70, 22, -118);
        ctx.lineTo(4, -118);
        ctx.quadraticCurveTo(-1, -70, 3, -18);
        ctx.fill();
      }
      ctx.fillStyle = '#c7d0da';
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // ── The aircraft ─────────────────────────────────────────────────────
  function create(THREE) {
    const root = new THREE.Group();
    const side = THREE.DoubleSide;
    const parts = { strobes: [], beacons: [], landing: [], fans: [], gear: new THREE.Group() };
    const noShadow = object => { object.userData.noShadow = true; return object; };
    const physical = (params) => new THREE.MeshPhysicalMaterial({ side, ...params });
    const standard = (params) => new THREE.MeshStandardMaterial({ side, ...params });

    // Fuselage.
    const profile = new THREE.SplineCurve([
      [0.02, -1.86], [0.06, -1.82], [0.12, -1.66], [0.19, -1.38], [0.25, -1.02], [0.29, -0.62], [0.3, -0.2], [0.3, 0.95],
      [0.293, 1.2], [0.272, 1.42], [0.232, 1.6], [0.17, 1.73], [0.1, 1.81], [0.04, 1.855], [0, 1.865]
    ].map(([r, y]) => new THREE.Vector2(r, y))).getPoints(150);
    const fuselageMaterial = physical({ map: fuselageTexture(THREE, profile), roughness: 0.34, metalness: 0.04, clearcoat: 0.6, clearcoatRoughness: 0.22 });
    root.add(new THREE.Mesh(new THREE.LatheGeometry(profile, 72), fuselageMaterial));

    // Cockpit, A350-style: the black mask is painted onto the nose (see fuselageTexture) and
    // the windows are six separate curved glass panes that follow the fuselage surface, so
    // the cockpit reads as real raked windows instead of a smooth visor wrapped over the nose.
    const deg = value => value * Math.PI / 180;
    {
      const glassMaterial = physical({ color: '#0c1622', roughness: 0.06, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.08 });
      // Fuselage radius at a station, from the lathe profile (ordered tail to nose).
      const radiusAt = y => {
        let lo = 0;
        let hi = profile.length - 1;
        while (hi - lo > 1) {
          const mid = (lo + hi) >> 1;
          if (profile[mid].y <= y) lo = mid; else hi = mid;
        }
        const t = (y - profile[lo].y) / ((profile[hi].y - profile[lo].y) || 1);
        return profile[lo].x + (profile[hi].x - profile[lo].x) * t;
      };
      // [thetaStart, thetaEnd (degrees from the crown), yAft, yForward] per pane; front pair biggest.
      const panes = [
        [6, 40, 1.5, 1.61],
        [45, 70, 1.46, 1.585],
        [75, 94, 1.43, 1.545]
      ];
      const lift = 0.011; // panes float a hair above the skin, like real bonded glass
      panes.forEach(([t0, t1, yAft, yForward]) => {
        [1, -1].forEach(sign => {
          // A tapered shell segment: radius follows the nose taper, so each pane hugs the skin.
          const geometry = new THREE.CylinderGeometry(
            radiusAt(yForward) + lift,
            radiusAt(yAft) + lift,
            yForward - yAft,
            14,
            1,
            true,
            sign > 0 ? deg(t0) : deg(-t1),
            deg(t1 - t0)
          );
          const pane = new THREE.Mesh(geometry, glassMaterial);
          pane.position.y = (yForward + yAft) / 2;
          root.add(pane);
        });
      });
    }

    // Wing-body fairing.
    const fairing = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), physical({ color: '#eef2f6', roughness: 0.4, clearcoat: 0.4 }));
    fairing.scale.set(0.345, 0.82, 0.17);
    fairing.position.set(0, 0.06, -0.2);
    root.add(fairing);

    // Wings: lofted airfoils with sweep, taper, dihedral and washout.
    const wingStations = stationsFrom(14, e => {
      const x = mix(0.2, 1.62, e);
      const breakX = 0.78;
      const yLE = x < breakX ? 0.54 - (x - 0.2) * 0.62 : 0.54 - (breakX - 0.2) * 0.62 - (x - breakX) * 0.8;
      const chord = x < breakX ? mix(1.05, 0.62, (x - 0.2) / (breakX - 0.2)) : mix(0.62, 0.22, (x - breakX) / (1.62 - breakX));
      return { x, yLE, chord, tc: mix(0.15, 0.095, e), z: -0.16 + (x - 0.2) * 0.085, twist: 0.05 * e };
    });
    const wingTexture = surfaceTexture(THREE, {
      leading: '#eef2f6', trailing: '#cdd7e2', lower: '#a9b6c4', line: 'rgba(92,110,130,.85)',
      surfaces: [
        { e0: 0.07, e1: 0.4, c0: 0.74, c1: 1.0, fill: 'rgba(80,100,125,.10)' },      // inboard flap
        { e0: 0.42, e1: 0.74, c0: 0.74, c1: 1.0, fill: 'rgba(80,100,125,.10)' },     // outboard flap
        { e0: 0.78, e1: 0.97, c0: 0.78, c1: 1.0, fill: 'rgba(80,100,125,.12)' },     // aileron
        { e0: 0.12, e1: 0.32, c0: 0.54, c1: 0.66, fill: 'rgba(80,100,125,.08)' },    // spoilers
        { e0: 0.34, e1: 0.54, c0: 0.54, c1: 0.66, fill: 'rgba(80,100,125,.08)' },
        { e0: 0.56, e1: 0.76, c0: 0.54, c1: 0.66, fill: 'rgba(80,100,125,.08)' },
        { e0: 0.1, e1: 0.96, c0: 0.0, c1: 0.075, fill: 'rgba(255,255,255,.25)' }    // leading-edge slats
      ],
      lines: [{ e0: 0.04, c0: 0.2, e1: 0.97, c1: 0.2 }, { e0: 0.04, c0: 0.45, e1: 0.9, c1: 0.45 }],
      emblem: (ctx, W, H) => { ctx.fillStyle = 'rgba(30,99,176,.0)'; ctx.fillRect(0, 0, 1, 1); }
    });
    const wingMaterial = physical({ map: wingTexture, roughness: 0.46, metalness: 0.18, clearcoat: 0.25, clearcoatRoughness: 0.35 });
    const wingGeometry = loft(THREE, wingStations, 0.025);

    // Winglet: a short, swept, slightly outward-canted blade.
    const wingletStations = stationsFrom(6, e => ({ x: e * 0.3, yLE: -0.5 - e * 0.2, chord: mix(0.26, 0.1, e), tc: 0.08, z: 0 }));
    const wingletGeometry = loft(THREE, wingletStations, 0.0, 12);
    wingletGeometry.rotateY(-Math.PI / 2);
    {
      const p = wingletGeometry.attributes.position;
      for (let i = 0; i < p.count; i += 1) p.setX(i, p.getX(i) + p.getZ(i) * 0.22);
      wingletGeometry.translate(1.62, 0, -0.16 + (1.62 - 0.2) * 0.085 - 0.01);
      wingletGeometry.computeVertexNormals();
    }
    const blue = physical({ color: '#1e63b0', roughness: 0.36, metalness: 0.1, clearcoat: 0.6, clearcoatRoughness: 0.2 });
    const metalMaterial = standard({ color: '#d7dee6', roughness: 0.35, metalness: 0.7 });
    const darkMaterial = standard({ color: '#1a232d', roughness: 0.6, metalness: 0.2 });
    const cowlMaterial = physical({ color: '#f4f7fa', roughness: 0.3, metalness: 0.15, clearcoat: 0.6 });

    // Engines: lathe cowl, fan face with blades, spinner, exhaust plug, pylon.
    const cowlProfile = new THREE.SplineCurve([
      [0.088, -0.2], [0.099, -0.12], [0.117, 0.0], [0.126, 0.14], [0.122, 0.25], [0.109, 0.31], [0.097, 0.3], [0.091, 0.24], [0.09, 0.14]
    ].map(([r, y]) => new THREE.Vector2(r, y))).getPoints(40);
    const cowlGeometry = new THREE.LatheGeometry(cowlProfile, 40);
    const fanMaterial = new THREE.MeshStandardMaterial({ map: fanTexture(THREE), roughness: 0.5, metalness: 0.6, side });
    const buildEngine = () => {
      const engine = new THREE.Group();
      engine.add(new THREE.Mesh(cowlGeometry, cowlMaterial));
      const lip = new THREE.Mesh(new THREE.TorusGeometry(0.103, 0.0075, 10, 40), blue);
      lip.rotation.x = Math.PI / 2;
      lip.position.y = 0.305;
      engine.add(noShadow(lip));
      const fan = new THREE.Mesh(new THREE.CircleGeometry(0.092, 40), fanMaterial);
      fan.rotation.x = -Math.PI / 2;
      fan.position.y = 0.19;
      parts.fans.push(fan);
      engine.add(noShadow(fan));
      const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.09, 16), metalMaterial);
      spinner.position.y = 0.235;
      engine.add(noShadow(spinner));
      const plug = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.2, 20), darkMaterial);
      plug.rotation.x = Math.PI;
      plug.position.y = -0.2;
      engine.add(noShadow(plug));
      const nozzle = new THREE.Mesh(new THREE.TorusGeometry(0.078, 0.01, 8, 28), metalMaterial);
      nozzle.rotation.x = Math.PI / 2;
      nozzle.position.y = -0.195;
      engine.add(noShadow(nozzle));
      return engine;
    };

    const addNav = (wing, color, sign) => {
      const bulb = (c, r) => {
        const group = new THREE.Group();
        group.add(new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), new THREE.MeshBasicMaterial({ color: c })));
        group.add(new THREE.Mesh(new THREE.SphereGeometry(r * 2.6, 12, 8), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false })));
        return noShadow(group);
      };
      const nav = bulb(color, 0.05);
      nav.position.set(1.65, -0.5, -0.04);
      wing.add(nav);
      const strobe = bulb('#ffffff', 0.04);
      strobe.position.set(1.64, -0.7, -0.045);
      parts.strobes.push(strobe);
      wing.add(strobe);
      const landing = bulb('#fff6dc', 0.045);
      landing.position.set(0.5, 0.26, -0.2);
      parts.landing.push(landing);
      wing.add(landing);
      return bulb;
    };

    let makeBulb;
    [1, -1].forEach(sign => {
      const wing = new THREE.Group();
      wing.add(new THREE.Mesh(wingGeometry, wingMaterial));
      wing.add(new THREE.Mesh(wingletGeometry, blue));
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.5, 0.14), physical({ color: '#dfe6ee', roughness: 0.4 }));
      pylon.position.set(0.62, 0.02, -0.27);
      wing.add(pylon);
      const engine = buildEngine();
      engine.position.set(0.62, 0.1, -0.36);
      wing.add(engine);
      makeBulb = addNav(wing, sign > 0 ? '#26ff6a' : '#ff2b3d', sign);
      wing.scale.x = sign;
      root.add(wing);
    });

    // Tail: horizontal stabilisers and a fin lofted from airfoil sections.
    const stabStations = stationsFrom(8, e => ({ x: mix(0.06, 0.78, e), yLE: mix(0.26, -0.08, e), chord: mix(0.5, 0.17, e), tc: mix(0.1, 0.08, e), z: e * 0.04, twist: 0 }));
    const stabTexture = surfaceTexture(THREE, {
      leading: '#eef2f6', trailing: '#d3dbe4', lower: '#a9b6c4', line: 'rgba(92,110,130,.85)',
      surfaces: [{ e0: 0.05, e1: 0.97, c0: 0.7, c1: 1.0, fill: 'rgba(80,100,125,.10)' }]
    });
    const stabGeometry = loft(THREE, stabStations, 0.0, 14);
    const stabMaterial = physical({ map: stabTexture, roughness: 0.46, metalness: 0.15, clearcoat: 0.25 });
    [1, -1].forEach(sign => {
      const stab = new THREE.Mesh(stabGeometry, stabMaterial);
      stab.position.set(0, -1.5, 0.05);
      stab.scale.x = sign;
      root.add(stab);
    });
    const finStations = stationsFrom(10, e => ({ x: e * 0.8, yLE: -0.9 - e * 0.74, chord: mix(0.97, 0.25, e), tc: mix(0.11, 0.09, e), z: 0 }));
    const finTexture = surfaceTexture(THREE, {
      leading: '#2a74c4', trailing: '#1b5a9e', lower: '#1b5a9e', line: 'rgba(255,255,255,.6)',
      surfaces: [{ e0: 0.04, e1: 0.98, c0: 0.72, c1: 1.0, fill: 'rgba(255,255,255,.06)' }],
      emblem: (ctx, W, H) => {
        ctx.fillStyle = 'rgba(255,255,255,.9)';
        ctx.beginPath();
        ctx.arc(W * 0.3, H * 0.27, H * 0.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#1e63b0';
        ctx.beginPath();
        ctx.arc(W * 0.3, H * 0.27, H * 0.055, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.9)';
        ctx.fillRect(W * 0.1, H * 0.4, W * 0.7, H * 0.025);
      }
    });
    const finGeometry = loft(THREE, finStations, 0.0, 16);
    finGeometry.rotateY(-Math.PI / 2);
    finGeometry.translate(0, 0, 0.16);
    root.add(new THREE.Mesh(finGeometry, physical({ map: finTexture, roughness: 0.38, metalness: 0.1, clearcoat: 0.6, clearcoatRoughness: 0.2 })));

    // Landing gear (hidden once airborne).
    const tire = standard({ color: '#12181f', roughness: 0.9 });
    const hub = standard({ color: '#aab4bf', roughness: 0.35, metalness: 0.8 });
    const wheel = (x, y, z, radius, width) => {
      const g = new THREE.Group();
      const t = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, width, 20), tire);
      t.rotation.z = Math.PI / 2;
      g.add(t);
      const h = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.55, radius * 0.55, width * 1.04, 14), hub);
      h.rotation.z = Math.PI / 2;
      g.add(h);
      g.position.set(x, y, z);
      return g;
    };
    const strut = (x, y, z0, z1, radius = 0.016) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, z0 - z1, 8), metalMaterial);
      m.rotation.x = Math.PI / 2;
      m.position.set(x, y, (z0 + z1) / 2);
      return m;
    };
    [-1, 1].forEach(sign => {
      parts.gear.add(strut(sign * 0.46, -0.12, -0.2, -0.5, 0.02));
      parts.gear.add(wheel(sign * 0.46 - 0.055, -0.12, -0.52, 0.1, 0.06));
      parts.gear.add(wheel(sign * 0.46 + 0.055, -0.12, -0.52, 0.1, 0.06));
    });
    parts.gear.add(strut(0, 1.12, -0.24, -0.53));
    parts.gear.add(wheel(-0.04, 1.12, -0.53, 0.09, 0.05));
    parts.gear.add(wheel(0.04, 1.12, -0.53, 0.09, 0.05));
    noShadow(parts.gear);
    root.add(parts.gear);

    // Fuselage lights.
    const bulbAt = (color, radius, x, y, z) => {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.SphereGeometry(radius, 12, 8), new THREE.MeshBasicMaterial({ color })));
      g.add(new THREE.Mesh(new THREE.SphereGeometry(radius * 2.6, 12, 8), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false })));
      g.position.set(x, y, z);
      return noShadow(g);
    };
    const topBeacon = bulbAt('#ff2b2b', 0.045, 0, 0.25, 0.31);
    const bellyBeacon = bulbAt('#ff2b2b', 0.045, 0, 0.25, -0.31);
    parts.beacons.push(topBeacon, bellyBeacon);
    root.add(topBeacon, bellyBeacon);
    root.add(bulbAt('#ffffff', 0.04, 0, -1.9, 0.86));   // tail position light

    root.traverse(object => { object.frustumCulled = false; });
    return { root, parts };
  }

  // Soft studio-style sky used for reflections: bright sky above, haze at the horizon, darker ground, two softboxes.
  function createEnvironment(THREE, renderer) {
    const scene = new THREE.Scene();
    const geometry = new THREE.SphereGeometry(40, 48, 24);
    geometry.rotateX(Math.PI / 2); // poles along Z, because the plane's "up" is +Z
    const colors = [];
    const position = geometry.attributes.position;
    const top = new THREE.Color('#5e9be6');
    const horizon = new THREE.Color('#eaf3fb');
    const ground = new THREE.Color('#6d7479');
    const tmp = new THREE.Color();
    for (let i = 0; i < position.count; i += 1) {
      const h = position.getZ(i) / 40;
      if (h >= 0) tmp.copy(horizon).lerp(top, Math.pow(h, 0.55));
      else tmp.copy(horizon).lerp(ground, Math.min(1, -h * 2.2));
      colors.push(tmp.r, tmp.g, tmp.b);
    }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    scene.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
    const box = (w, h, x, y, z, intensity) => {
      const material = new THREE.MeshBasicMaterial({ color: new THREE.Color(intensity, intensity, intensity * 0.96), side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
      mesh.position.set(x, y, z);
      mesh.lookAt(0, 0, 0);
      scene.add(mesh);
    };
    box(26, 14, -14, -10, 26, 5);   // key light, upper left
    box(18, 8, 18, 8, 14, 2.2);     // fill, right
    box(30, 4, 0, 26, 8, 1.6);      // horizon strip behind
    const generator = new THREE.PMREMGenerator(renderer);
    const target = generator.fromScene(scene, 0.03);
    generator.dispose();
    return target.texture;
  }


  // ── Detail pass for the A320.glb ─────────────────────────────────────
  // The GLB is a clean but low-poly shell (about 5k triangles, one 1024px texture) with no landing gear.
  // This adds what is missing, in the GLB's own space (metres: nose +X, up +Y, right wing +Z):
  //   - full landing gear: oleo struts, chrome pistons, twin wheels with tyres, hubs, brake discs, gear doors
  //   - a spinning fan in each engine intake
  //   - landing / taxi lights
  // and upgrades the paint to a glossy clear-coated physical material.
  // Returns { gear, fans, landingLights, groundY }, where groundY is the height of the tyres' lowest point.
  function enhanceGLB(THREE, modelRoot, maxAnisotropy = 8) {
    const GROUND_Y = -3.5;               // tyre contact height in GLB space (engines clear the ground by about 0.7 m)
    const result = { gear: new THREE.Group(), fans: [], landingLights: [], groundY: GROUND_Y };
    result.gear.name = 'gear';

    // Paint: keep the livery texture, add a clear coat and proper texture filtering.
    modelRoot.traverse(object => {
      if (!object.isMesh) return;
      const old = object.material;
      if (old.map) { old.map.anisotropy = maxAnisotropy; old.map.needsUpdate = true; }
      object.material = new THREE.MeshPhysicalMaterial({
        map: old.map || null, color: old.color ? old.color.clone() : 0xffffff,
        roughness: 0.34, metalness: 0.12, clearcoat: 0.75, clearcoatRoughness: 0.16,
        side: THREE.DoubleSide, envMapIntensity: 1.1
      });
    });

    const chrome = new THREE.MeshStandardMaterial({ color: 0xd5dbe3, metalness: 0.95, roughness: 0.22 });
    const oleo = new THREE.MeshStandardMaterial({ color: 0x8a939e, metalness: 0.7, roughness: 0.45 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2a2f36, metalness: 0.4, roughness: 0.55 });
    const tyre = new THREE.MeshStandardMaterial({ color: 0x15171a, metalness: 0, roughness: 0.92 });
    const hub = new THREE.MeshStandardMaterial({ color: 0xc4ccd6, metalness: 0.9, roughness: 0.3 });
    const brake = new THREE.MeshStandardMaterial({ color: 0x6b4a40, metalness: 0.6, roughness: 0.6 });
    const door = new THREE.MeshStandardMaterial({ color: 0xeef3f9, metalness: 0.1, roughness: 0.4, side: THREE.DoubleSide });

    const add = (parent, geometry, material, x, y, z, rx = 0, ry = 0, rz = 0) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, ry, rz);
      parent.add(mesh);
      return mesh;
    };
    const cyl = (r, length, segments = 16) => new THREE.CylinderGeometry(r, r, length, segments);
    // A wheel whose axle runs along Z (the aircraft's span axis).
    const wheel = (parent, x, y, z, radius, width) => {
      add(parent, cyl(radius, width, 28), tyre, x, y, z, Math.PI / 2);
      add(parent, cyl(radius * 0.58, width + 0.04, 20), hub, x, y, z, Math.PI / 2);
      add(parent, cyl(radius * 0.36, width + 0.07, 16), dark, x, y, z, Math.PI / 2);
      add(parent, cyl(radius * 0.47, width * 0.5, 18), brake, x, y, z, Math.PI / 2);
    };

    // Main gear: one leg per side under the wing root, twin wheels side by side.
    const tyreR = 0.585;
    for (const side of [1, -1]) {
      const leg = new THREE.Group();
      const x = -2.2;
      const z = 3.85 * side;
      const axleY = GROUND_Y + tyreR;
      add(leg, cyl(0.15, 1.15, 18), oleo, x, -1.2, z);                   // outer cylinder
      add(leg, cyl(0.095, 1.25, 16), chrome, x, -2.0, z);                // chrome piston
      add(leg, cyl(0.075, 1.5, 14), dark, x, axleY, z, Math.PI / 2);     // axle beam
      add(leg, cyl(0.045, 0.95, 10), oleo, x - 0.2, -1.55, z + 0.12 * side, 0, 0, 0.35); // torque link
      add(leg, cyl(0.04, 0.9, 10), oleo, x + 0.2, -1.5, z - 0.1 * side, 0, 0, -0.3);     // side brace
      wheel(leg, x, axleY, z + 0.5, tyreR, 0.4);
      wheel(leg, x, axleY, z - 0.5, tyreR, 0.4);
      add(leg, new THREE.BoxGeometry(1.0, 1.3, 0.035), door, x, -1.1, z + 0.62 * side); // leg door
      result.gear.add(leg);
    }
    // Nose gear: steering leg, twin wheels, small doors.
    {
      const leg = new THREE.Group();
      const x = 10.7;
      const noseR = 0.38;
      const axleY = GROUND_Y + noseR;
      add(leg, cyl(0.11, 0.95, 16), oleo, x, -1.75, 0);
      add(leg, cyl(0.07, 1.1, 14), chrome, x, -2.45, 0);
      add(leg, cyl(0.17, 0.2, 16), dark, x, -2.0, 0);                    // steering collar
      add(leg, cyl(0.055, 0.85, 12), dark, x, axleY, 0, Math.PI / 2);
      wheel(leg, x, axleY, 0.27, noseR, 0.27);
      wheel(leg, x, axleY, -0.27, noseR, 0.27);
      add(leg, new THREE.BoxGeometry(1.3, 0.9, 0.03), door, x + 0.1, -1.5, 0.5);
      add(leg, new THREE.BoxGeometry(1.3, 0.9, 0.03), door, x + 0.1, -1.5, -0.5);
      result.gear.add(leg);
    }
    modelRoot.add(result.gear);

    // Engine fans: a translucent spinning blade disc just inside each intake lip.
    const fanMap = (() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 256;
      const ctx = canvas.getContext('2d');
      ctx.translate(128, 128);
      for (let i = 0; i < 18; i += 1) {
        ctx.rotate(Math.PI * 2 / 18);
        const g = ctx.createLinearGradient(0, -20, 0, -124);
        g.addColorStop(0, 'rgba(70,80,92,.95)');
        g.addColorStop(1, 'rgba(190,200,212,.9)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(-5, -22);
        ctx.quadraticCurveTo(22, -70, 30, -124);
        ctx.lineTo(6, -124);
        ctx.quadraticCurveTo(-2, -70, 5, -22);
        ctx.fill();
      }
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = maxAnisotropy;
      return texture;
    })();
    for (const [z] of [[4.88], [-5.47]]) {
      const geometry = new THREE.CircleGeometry(1.0, 48);
      geometry.rotateY(Math.PI / 2); // face +X (forward)
      const fan = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: fanMap, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide }));
      fan.position.set(3.9, -1.56, z);
      modelRoot.add(fan);
      result.fans.push(fan);
    }
    return result;
  }

  window.StudyQPlane = { create, createEnvironment, enhanceGLB, SPAN, GROUND_OFFSET };
})();