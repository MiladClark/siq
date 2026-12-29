// Orthographic renderer for two small, rounded resin dice. Only the toss
// needs live frames. Keep the twelve possible resting poses across redraws.
window.siqDice = (() => {
  const resting = new Map();
  const poses = [[.39, .41, .17], [.43, -.36, -.19]];
  // +X and +Y for each possible front (+Z). Opposite faces sum to seven.
  const right = [0, 3, 3, 6, 1, 3, 4];
  const top = [0, 2, 6, 2, 2, 1, 2];

  function pipDistance(face, u, v) {
    const x = Math.round(u * 2), y = Math.round(v * 2);
    if (Math.abs(x) > 1 || Math.abs(y) > 1) return 2;
    const ink = (face % 2 && !x && !y) || (face === 6 && x) ||
      (face >= 4 && x && y) || (face >= 2 && x * y === 1);
    if (!ink) return 2;
    return Math.sqrt((u - x * .5)**2 + (v - y * .5)**2) / (face === 1 ? .216 : .162);
  }

  function draw(image, value, pitch, yaw, tilt) {
    const { width, data } = image;
    const sx = Math.sin(pitch), cx = Math.cos(pitch);
    const sy = Math.sin(yaw), cy = Math.cos(yaw);
    const sz = Math.sin(tilt), cz = Math.cos(tilt);
    // Rows of Rz * Rx * Ry, also the screen axes in object space.
    const ax = cz*cy - sz*sx*sy, ay = -sz*cx, az = cz*sy + sz*sx*cy;
    const bx = sz*cy + cz*sx*sy, by = cz*cx, bz = sz*sy - cz*sx*cy;
    const dx = -cx*sy || 1e-8, dy = sx || 1e-8, dz = cx*cy || 1e-8;
    const ix = 1/dx, iy = 1/dy, iz = 1/dz;
    const ex = Math.abs(ix), ey = Math.abs(iy), ez = Math.abs(iz);
    const scale = 3.6 / width;
    const radius = .295, core = 1 - radius;
    data.fill(0);
    for (let j = 0; j < width; j++) {
      const v = (width/2 - j - .5) * scale;
      for (let i = 0; i < width; i++) {
        const u = (i + .5 - width/2) * scale;
        const ox = ax*u + bx*v, oy = ay*u + by*v, oz = az*u + bz*v;
        // Clip each viewing ray against the cube, then refine the hit
        // along the fillets using the distance to the inner box.
        let t = Math.min(ex - ox*ix, ey - oy*iy, ez - oz*iz);
        const far = Math.max(-ex - ox*ix, -ey - oy*iy, -ez - oz*iz);
        if (t <= far) continue;
        let x, y, z, nx, ny, nz, length;
        for (let step = 0; step < 12; step++) {
          x = ox + dx*t; y = oy + dy*t; z = oz + dz*t;
          nx = x - Math.max(-core, Math.min(x, core));
          ny = y - Math.max(-core, Math.min(y, core));
          nz = z - Math.max(-core, Math.min(z, core));
          length = Math.sqrt(nx*nx + ny*ny + nz*nz);
          if (length < radius + .0005) break;
          t -= length - radius;
          if (t < far) break;
        }
        if (t < far || length > radius + .003) continue;
        // Surface normal in view space. The lower rim picks up the felt.
        const X = (ax*nx + ay*ny + az*nz)/length;
        const Y = (bx*nx + by*ny + bz*nz)/length;
        const Z = (dx*nx + dy*ny + dz*nz)/length;
        const key = Math.max(0, -.37*X + .72*Y + .585*Z);
        const edge = (1-Z)*(1-Z);
        const spec = Math.max(0, -.28*X + .51*Y + .813*Z);
        const gloss = spec > .88 ? spec**55 : 0;
        const bounce = Math.max(0, -Y);
        const fill = Z*Z*Z;
        const strip = Math.max(0, 1 - 12*Math.abs(Y - .12 - .16*X));
        const light = 140 + 66*key + 101*fill + 13*v - 4*u + 60*gloss + 57*edge + 38*strip*strip;
        let r = light + 27 - 53*bounce;
        let g = light + 4 + 7*key + 9*edge - 11*bounce;
        let b = light - 38 + 35*key + 34*edge + 21*bounce + 23*gloss + 23*fill;

        let face, dist = 2;
        if (Math.abs(nz) > radius - .001) {
          face = z > 0 ? value : 7-value;
          dist = pipDistance(face, x, y);
        } else if (Math.abs(nx) > radius - .001) {
          face = x > 0 ? right[value] : 7-right[value];
          dist = pipDistance(face, z, y);
        } else if (Math.abs(ny) > radius - .001) {
          face = y > 0 ? top[value] : 7-top[value];
          dist = pipDistance(face, x, z);
        }
        if (dist < 1.13) {
          // Recessed enamel with a bevel. Sample height relative to the
          // nearest pip centre in screen space to light the inner wall.
          const px = x - Math.round(2*x)*.5;
          const py = y - Math.round(2*y)*.5;
          const pz = z - Math.round(2*z)*.5;
          const h = ((bx-.5*ax)*px + (by-.5*ay)*py + (bz-.5*az)*pz) * 5;
          if (dist > .9) {
            const rim = light - 55 - 117*h;
            r = rim + 21; g = rim - 6; b = rim - 49;
          } else {
            const shine = 20 - 30*h - 30*dist + 70*Math.max(0, -h)*dist;
            const ruby = face === 1;
            r = (ruby ? 190 - 68*h - 50*dist : 6) + shine;
            g = (ruby ? 19 : 38) + shine;
            b = (ruby ? 26 : 45) + shine;
          }
        }
        const k = 4 * (j*width + i);
        data[k] = r; data[k+1] = g; data[k+2] = b; data[k+3] = 255;
      }
    }
    return image;
  }

  function paint(root) {
    root.querySelectorAll(".die canvas").forEach((canvas, i) => {
      const ctx = canvas.getContext("2d");
      const value = Number(canvas.dataset.value);
      if (!ctx) { canvas.replaceWith(String(value)); return; }
      const key = i*6 + value;
      canvas.width = canvas.height = 324;
      if (!resting.has(key)) resting.set(key, draw(ctx.createImageData(324, 324), value, ...poses[i]));
      ctx.putImageData(resting.get(key), 0, 0);
    });
  }

  // Begin tumbling immediately. The preview never settles on an unconfirmed
  // value. A server result takes over the throw, including for slow requests.
  const throwMs = 330;
  function roll(root, { intro = false, preview = false, elapsed = 0 } = {}) {
    const dice = [...root.querySelectorAll(intro ? ".city canvas" : ".dice canvas")];
    if (!dice.length) return Promise.resolve();
    if (dice.some(canvas => !canvas.getContext("2d"))) {
      paint(root);
      return Promise.resolve();
    }
    const duration = intro ? 900 : throwMs;
    const frames = dice.map(canvas => {
      canvas.width = canvas.height = 128;
      const ctx = canvas.getContext("2d");
      return { ctx, image: ctx.createImageData(128, 128), value: Number(canvas.dataset.value) };
    });
    return new Promise(resolve => {
      const start = performance.now() - Math.min(elapsed, duration * .48);
      let request;
      function finish() {
        clearTimeout(timeout);
        cancelAnimationFrame(request);
        for (const canvas of dice) canvas.parentElement.style.removeProperty("--lift");
        if (dice[0].isConnected) paint(root);
        resolve();
      }
      // A hidden WebView can suspend animation frames mid-roll.
      const timeout = setTimeout(finish, preview ? 12000 : duration + 80);
      function tick(now) {
        if (document.hidden || !dice[0].isConnected ||
            (preview ? !root.classList.contains("rolling") : now-start >= duration)) return finish();
        dice.forEach((canvas, i) => {
          const progress = Math.max(0, (now - start) / (i ? duration : duration - 30));
          const time = Math.min(preview ? .48 : 1, progress);
          const [a,b,c] = poses[i], sign = i ? -1 : 1;
          const spin = (1-time)**2 * (intro ? .065 : 1) - (preview ? progress-time : 0);
          const phase = time < .56 ? time/.56 : time < .85 ? (time-.56)/.29 : (time-.85)/.15;
          const lift = intro ? .35*(1-time)**2 : 4*phase*(1-phase) * (time < .56 ? .32 : time < .85 ? .115 : .035);
          canvas.parentElement.style.setProperty("--lift", lift);
          const { ctx, image, value } = frames[i];
          draw(image, value,
            a - spin*2*Math.PI, b + sign*spin*2*Math.PI, c + sign*(lift + spin*1.7));
          ctx.putImageData(image, 0, 0);
        });
        request = requestAnimationFrame(tick);
      }
      tick(performance.now());
    });
  }

  return { paint, roll, throwMs };
})();
