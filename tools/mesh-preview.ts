// @ts-nocheck — Existing browser contracts need explicit types.
(async () => {
  const $ = (id) => document.getElementById(id),
    R = window.DesketMeshRig;
  const source = document.createElement('canvas');
  source.width = 502;
  source.height = 760;
  const sc = source.getContext('2d'),
    ref = $('reference').getContext('2d'),
    draft = $('draft').getContext('2d');
  const store = new window.DesketComposition.ImageStore(
    (file) =>
      new Promise((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = () => reject(new Error('无法加载 ' + file));
        im.src = '../assets/' + file;
      }),
  );
  let config,
    mesh,
    player,
    clipPlayer,
    images,
    last = 0,
    lastDraw = 0,
    paused = false,
    scrub = false,
    offset = 0,
    direction = 1,
    velocity = 0,
    hold = 0,
    frame,
    pose = {},
    renderMs = 0,
    warning = '',
    selectedBone = 'root',
    manual = {},
    drag = null;
  const clipNames = { 'tail-gentle': '轻摇尾巴', 'tail-happy': '开心摇尾巴', nod: '轻点头' };
  function compose() {
    sc.clearRect(0, 0, 502, 760);
    sc.drawImage(images.body, 0, 0);
    const blinking = $('blink').checked && player.time % 4.2 > 4.04;
    sc.drawImage(blinking ? images.blink : images.eyes, 0, 0);
    sc.drawImage($('talk').checked ? images['mouth' + (Math.floor(player.time * 8) % 3)] : images.mouth0, 0, 0);
    if ($('helmet').checked) sc.drawImage(images.helmet, 0, 0);
  }
  function guides(ctx) {
    const segmentColors = {
      leftLeg: '#69bda929',
      rightLeg: '#69bda929',
      leftShin: '#65bde840',
      rightShin: '#65bde840',
      leftFoot: '#82ce724d',
      rightFoot: '#82ce724d',
    };
    for (const tri of mesh.triangles) {
      const ws = tri.map((i) => mesh.vertices[i].weights),
        id = ws[0][0]?.bone;
      if (!segmentColors[id] || !ws.every((w) => w.length === 1 && w[0].bone === id && w[0].weight === 1)) continue;
      const ps = tri.map((i) => frame.vertices[i]);
      ctx.beginPath();
      ctx.moveTo(...ps[0]);
      ctx.lineTo(...ps[1]);
      ctx.lineTo(...ps[2]);
      ctx.closePath();
      ctx.fillStyle = segmentColors[id];
      ctx.fill();
    }
    ctx.strokeStyle = '#d9682780';
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    for (const tri of mesh.triangles) {
      const ps = tri.map((i) => frame.vertices[i]);
      ctx.moveTo(...ps[0]);
      ctx.lineTo(...ps[1]);
      ctx.lineTo(...ps[2]);
      ctx.closePath();
    }
    ctx.stroke();
    ctx.lineWidth = 2.2;
    for (const b of config.bones) {
      const p = R.point(frame.transforms[b.id], b.pivot);
      if (b.parent) {
        const parent = config.bones.find((a) => a.id === b.parent),
          q = R.point(frame.transforms[parent.id], parent.pivot);
        ctx.beginPath();
        ctx.moveTo(...p);
        ctx.lineTo(...q);
        ctx.strokeStyle = '#cf5720';
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(...p, 4, 0, Math.PI * 2);
      ctx.fillStyle = '#f9c962';
      ctx.fill();
    }
  }
  function contacts(ctx) {
    const ids = ['leftFoot', 'rightFoot'];
    ctx.save();
    ctx.lineWidth = 1.4;
    ctx.font = '11px Bahnschrift, sans-serif';
    ids.forEach((id, index) => {
      const bone = config.bones.find((b) => b.id === id),
        p = R.point(frame.transforms[id], bone.contact),
        support = (player.phase + (index ? 0.5 : 0)) % 1 < 0.5;
      ctx.beginPath();
      ctx.arc(p[0], p[1], support ? 7 : 5, 0, Math.PI * 2);
      ctx.fillStyle = support ? '#f3b450' : '#a74b19';
      ctx.fill();
      ctx.strokeStyle = '#fff4d5';
      ctx.stroke();
      ctx.fillStyle = support ? '#f3b450' : '#d8cdbb';
      ctx.fillText(`${id === 'leftFoot' ? '左' : '右'}${support ? ' 支撑' : ' 摆动'}`, p[0] + 9, p[1] - 7);
    });
    ctx.strokeStyle = '#f3b45099';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, 748);
    ctx.lineTo(502, 748);
    ctx.stroke();
    ctx.restore();
  }
  function stage(ctx) {
    ctx.clearRect(0, 0, 640, 824);
    ctx.save();
    ctx.strokeStyle = $('background').value === 'dark' ? '#b7b4a6' : '#8d8779';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(12, 783);
    ctx.lineTo(628, 783);
    ctx.stroke();
    ctx.restore();
  }
  function overrideFor(id) {
    return manual[id] || { x: 0, y: 0, angle: 0 };
  }
  function applyManual(base) {
    const result = { ...base };
    for (const [id, value] of Object.entries(manual)) {
      if (!value.x && !value.y && !value.angle) continue;
      result[id] = {
        ...result[id],
        x: (result[id]?.x || 0) + value.x,
        y: (result[id]?.y || 0) + value.y,
        angle: (result[id]?.angle || 0) + value.angle,
      };
    }
    return result;
  }
  function syncBoneEditor() {
    const value = overrideFor(selectedBone);
    $('bone').value = selectedBone;
    $('boneX').value = value.x;
    $('boneY').value = value.y;
    $('boneAngle').value = ((value.angle * 180) / Math.PI).toFixed(2);
  }
  function setBoneValue(key, value) {
    const next = { ...overrideFor(selectedBone), [key]: Number(value) || 0 };
    if (!next.x && !next.y && !next.angle) delete manual[selectedBone];
    else manual[selectedBone] = next;
    render();
  }
  function setSelectedBone(id) {
    selectedBone = id;
    syncBoneEditor();
    render();
  }
  function sourcePointFromEvent(event) {
    const canvas = $('draft'),
      rect = canvas.getBoundingClientRect(),
      scale = Math.min(rect.width / canvas.width, rect.height / canvas.height);
    const left = rect.left + (rect.width - canvas.width * scale) / 2,
      top = rect.top + (rect.height - canvas.height * scale) / 2;
    const x = (event.clientX - left) / scale - 69 - ($('travel').checked ? offset : 0),
      y = (event.clientY - top) / scale - 24;
    return [x, y];
  }
  function beginBoneDrag(event) {
    if (!$('guides').checked || !frame || event.button !== 0) return;
    const p = sourcePointFromEvent(event),
      candidates = config.bones
        .map((b) => ({ bone: b, point: R.point(frame.transforms[b.id], b.pivot) }))
        .map((item) => ({ ...item, distance: Math.hypot(item.point[0] - p[0], item.point[1] - p[1]) }))
        .sort((a, b) => a.distance - b.distance);
    const hit = candidates.find((item) => item.distance < 22);
    if (!hit) return;
    selectedBone = hit.bone.id;
    syncBoneEditor();
    drag = {
      id: selectedBone,
      start: p,
      base: overrideFor(selectedBone),
      parent: hit.bone.parent ? frame.transforms[hit.bone.parent] : R.identity(),
    };
    $('draft').setPointerCapture(event.pointerId);
    event.preventDefault();
  }
  function moveBoneDrag(event) {
    if (!drag) return;
    const p = sourcePointFromEvent(event),
      base = drag.base,
      m = drag.parent,
      dx = p[0] - drag.start[0],
      dy = p[1] - drag.start[1];
    // Offsets live in the parent's rotated frame, not in screen coordinates.
    manual[drag.id] = { ...base, x: base.x + m[0] * dx + m[1] * dy, y: base.y + m[2] * dx + m[3] * dy };
    syncBoneEditor();
    render();
    event.preventDefault();
  }
  function endBoneDrag(event) {
    if (!drag) return;
    drag = null;
    if (event && $('draft').hasPointerCapture(event.pointerId)) $('draft').releasePointerCapture(event.pointerId);
  }
  function render(dt = 0, ignoreVisibility = false) {
    if (!mesh) return;
    const neutral = $('mode').value === 'neutral',
      stopped = paused || (document.hidden && !ignoreVisibility);
    dt = stopped ? 0 : Math.min(0.1, Math.max(0, dt)) * Number($('rate').value);
    const amplitude = Number($('amount').value),
      walk = $('mode').value === 'walk' && !neutral;
    let distance = 0;
    if (dt && !neutral && !scrub) {
      const speed = player.speed() * amplitude,
        accel = player.speed() / config.motion.blendSeconds;
      hold = Math.max(0, hold - dt);
      const remaining = 36 - direction * offset;
      const target = walk && !hold ? direction * Math.min(speed, Math.sqrt(Math.max(0, remaining) * 2 * accel)) : 0;
      velocity += Math.max(-accel * dt, Math.min(accel * dt, target - velocity));
      distance = velocity * dt;
      offset += distance;
      if (walk && !hold && remaining < 0.12 && Math.abs(velocity) < 1) {
        offset = direction * 36;
        velocity = 0;
        hold = 0.4;
        direction *= -1;
      }
    }
    if (scrub) {
      player.phase = Number($('phase').value);
      velocity = 0;
      distance = 0;
    }
    pose = player.step({
      dt: scrub ? 0 : dt,
      distance,
      gaitScale: amplitude,
      walking: !scrub && walk && Math.abs(velocity) > 0.02,
      paused: stopped || scrub,
      neutral,
    });
    if (scrub) player.phase = Number($('phase').value);
    // Fade the gait independently of breathing; all debug controls share one clock.
    if (!neutral && amplitude !== 1)
      pose = R.sample(config, { time: player.time, phase: player.phase, amount: player.amount * amplitude });
    const extra = clipPlayer.step({ dt, paused: stopped || scrub || neutral });
    if (!neutral) pose = R.overlay(pose, extra, Number($('clipStrength').value));
    if (!neutral) pose = applyManual(pose);
    compose();
    frame = R.deform(mesh, pose);
    stage(ref);
    ref.save();
    ref.translate(69, 24);
    ref.drawImage(source, 0, 0);
    ref.restore();
    stage(draft);
    draft.save();
    draft.translate(69 + ($('travel').checked && !neutral ? offset : 0), 24);
    const started = performance.now();
    if (warning) draft.drawImage(source, 0, 0);
    else
      try {
        R.draw(draft, source, mesh, frame);
      } catch (error) {
        draft.drawImage(source, 0, 0);
        warning = '网格绘制失败，已回退原图：' + error.message;
      }
    renderMs = performance.now() - started;
    if (!warning) {
      if ($('guides').checked) guides(draft);
      if ($('contacts').checked) contacts(draft);
    }
    draft.restore();
    $('phase').value = player.phase.toFixed(3);
    $('clipPhase').value = clipPlayer.progress().toFixed(3);
    const clipLabel =
      (clipNames[clipPlayer.id] || '') +
      (config.clips?.[clipPlayer.id]?.loop === false && clipPlayer.progress() >= 1 ? '（完成）' : '');
    $('status').textContent =
      warning ||
      (neutral
        ? '中立对照'
        : scrub
          ? '相位检查 · 已暂停'
          : paused
            ? '已暂停'
            : (walk ? '小幅挪步' : '呼吸／头肩') + (clipLabel ? ' · ' + clipLabel : ''));
    const footY = frame
      ? Math.max(
          ...['leftFoot', 'rightFoot'].map((id) => {
            const b = config.bones.find((b) => b.id === id);
            return R.point(frame.transforms[id], b.contact)[1];
          }),
        ).toFixed(1)
      : '—';
    $('metrics').textContent =
      `${mesh.vertices.length} 顶点 / ${mesh.triangles.length} 三角形 · 提交 ${renderMs.toFixed(1)} ms · 相位 ${player.phase.toFixed(3)} · 位移 ${offset.toFixed(1)} 逻辑 px · 脚点 y ${footY} · 不镜像`;
  }
  function loop(now) {
    if (now - lastDraw > 32) {
      render(last ? Math.min(0.1, (now - last) / 1000) : 0);
      last = now;
      lastDraw = now;
    }
    requestAnimationFrame(loop);
  }
  $('pause').onclick = () => {
    paused = !paused;
    scrub = false;
    $('pause').textContent = paused ? '继续' : '暂停';
    $('pause').setAttribute('aria-pressed', String(paused));
    last = 0;
    render();
  };
  $('phase').addEventListener('input', () => {
    scrub = true;
    paused = true;
    $('pause').textContent = '继续';
    $('pause').setAttribute('aria-pressed', 'true');
    last = 0;
    render();
  });
  $('clip').onchange = () => {
    clipPlayer.select($('clip').value);
    $('clipPhase').disabled = $('replayClip').disabled = clipPlayer.id === 'none';
    render();
  };
  $('clipStrength').oninput = () => render();
  $('clipPhase').oninput = () => {
    paused = true;
    scrub = false;
    $('pause').textContent = '继续';
    $('pause').setAttribute('aria-pressed', 'true');
    clipPlayer.seek(Number($('clipPhase').value));
    last = 0;
    render();
  };
  $('replayClip').onclick = () => {
    clipPlayer.select($('clip').value, true);
    paused = false;
    scrub = false;
    $('pause').textContent = '暂停';
    $('pause').setAttribute('aria-pressed', 'false');
    last = 0;
    render();
  };
  for (const id of ['mode', 'rate', 'amount', 'travel', 'guides', 'contacts', 'helmet', 'blink', 'talk'])
    $(id).addEventListener('input', () => {
      if (id === 'mode') scrub = false;
      render();
    });
  $('bone').onchange = () => setSelectedBone($('bone').value);
  $('boneX').oninput = (event) => setBoneValue('x', event.target.value);
  $('boneY').oninput = (event) => setBoneValue('y', event.target.value);
  $('boneAngle').oninput = (event) => setBoneValue('angle', (Number(event.target.value) * Math.PI) / 180);
  $('resetBone').onclick = () => {
    delete manual[selectedBone];
    syncBoneEditor();
    render();
  };
  $('exportRig').onclick = () => {
    const payload = { ...config, status: 'debug-overlay-not-production', debugOverrides: manual };
    const blob = new Blob([JSON.stringify(payload, null, 2) + '\n'], { type: 'application/json' }),
      url = URL.createObjectURL(blob),
      link = document.createElement('a');
    link.href = url;
    link.download = 'work-front-v1-debug.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  $('draft').addEventListener('pointerdown', beginBoneDrag);
  $('draft').addEventListener('pointermove', moveBoneDrag);
  $('draft').addEventListener('pointerup', endBoneDrag);
  $('draft').addEventListener('pointercancel', endBoneDrag);
  $('background').onchange = () => {
    document.body.classList.toggle('dark', $('background').value === 'dark');
    render();
  };
  document.addEventListener('visibilitychange', () => {
    last = 0;
  });
  window.__meshPreview = {
    render,
    advance: (dt) => render(dt, true),
    benchmark() {
      const start = performance.now();
      render();
      draft.getImageData(0, 0, 640, 824);
      return performance.now() - start;
    },
    snapshot: () => ({
      phase: player.phase,
      amount: player.amount,
      time: player.time,
      clip: { id: clipPlayer.id, time: clipPlayer.time, progress: clipPlayer.progress() },
      offset,
      direction,
      velocity,
      renderMs,
      warning,
      scrub,
      selectedBone,
      manual: structuredClone(manual),
      bounds: R.bounds(frame),
    }),
    setPaused(value) {
      if (paused !== value) $('pause').click();
    },
    setPhase(value) {
      $('phase').value = String(value);
      scrub = true;
      paused = true;
      render();
    },
    setClip(id, progress = 0) {
      $('clip').value = id;
      $('clip').dispatchEvent(new Event('change'));
      $('clipPhase').value = String(progress);
      $('clipPhase').dispatchEvent(new Event('input'));
    },
    setBoneOverride(id, value) {
      selectedBone = id;
      manual[id] = { x: Number(value.x) || 0, y: Number(value.y) || 0, angle: Number(value.angle) || 0 };
      syncBoneEditor();
      render();
    },
    clearBoneOverride(id) {
      delete manual[id];
      if (selectedBone === id) syncBoneEditor();
      render();
    },
    neutralDifference() {
      const a = document.createElement('canvas'),
        b = document.createElement('canvas');
      a.width = b.width = 502;
      a.height = b.height = 760;
      const ac = a.getContext('2d'),
        bc = b.getContext('2d');
      ac.drawImage(source, 0, 0);
      R.draw(bc, source, mesh, R.deform(mesh, {}));
      const x = ac.getImageData(0, 0, 502, 760).data,
        y = bc.getImageData(0, 0, 502, 760).data;
      let different = 0;
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) different++;
      return different;
    },
    coverageRange(translucent = false, clip = 'none', time = 0) {
      const a = document.createElement('canvas'),
        b = document.createElement('canvas');
      a.width = b.width = 502;
      a.height = b.height = 760;
      const ac = a.getContext('2d'),
        bc = b.getContext('2d');
      ac.fillStyle = translucent ? 'rgba(37,37,37,.5)' : '#252525';
      ac.fillRect(0, 0, 502, 760);
      R.draw(
        bc,
        a,
        mesh,
        R.deform(
          mesh,
          R.overlay(R.sample(config, { phase: 0.31, time: 1, amount: 1 }), R.sampleClip(config, clip, time)),
        ),
      );
      const pixels = bc.getImageData(10, 10, 482, 740).data;
      let min = 255,
        max = 0;
      for (let i = 3; i < pixels.length; i += 4) {
        min = Math.min(min, pixels[i]);
        max = Math.max(max, pixels[i]);
      }
      return { min, max };
    },
    faceError() {
      const p = [250, 125],
        reference = R.point(frame.transforms.head, p);
      const w = R.weights(config, ...p);
      return Math.hypot(
        ...w.reduce(
          (out, a) => {
            const q = R.point(frame.transforms[a.bone], p);
            return [out[0] + q[0] * a.weight, out[1] + q[1] * a.weight];
          },
          [-reference[0], -reference[1]],
        ),
      );
    },
    rigidSegmentError() {
      const ids = new Set(config.legChains.flatMap((l) => [l.thigh, l.shin, l.foot]));
      let max = 0,
        triangles = 0;
      for (const tri of mesh.triangles) {
        const ws = tri.map((i) => mesh.vertices[i].weights),
          id = ws[0][0]?.bone;
        if (!ids.has(id) || !ws.every((w) => w.length === 1 && w[0].bone === id && w[0].weight === 1)) continue;
        triangles++;
        for (let j = 0; j < 3; j++) {
          const i = tri[j],
            k = tri[(j + 1) % 3],
            a = mesh.vertices[i].source,
            b = mesh.vertices[k].source,
            p = frame.vertices[i],
            q = frame.vertices[k];
          max = Math.max(max, Math.abs(Math.hypot(p[0] - q[0], p[1] - q[1]) - Math.hypot(a[0] - b[0], a[1] - b[1])));
        }
      }
      return { maxEdgeLengthError: max, triangles };
    },
  };
  try {
    const response = await fetch('../assets/rigs/work-front-v1.json');
    if (!response.ok) throw new Error('骨架配置加载失败');
    config = R.validate(await response.json());
    mesh = R.build(config);
    player = new R.Player(config);
    clipPlayer = new R.ClipPlayer(config);
    $('clip').replaceChildren(
      new Option('无叠加动作', 'none'),
      ...Object.keys(config.clips || {}).map((id) => new Option(clipNames[id] || id, id)),
    );
    $('clip').disabled = false;
    const names = {
      leftLeg: '画面左髋／大腿',
      rightLeg: '画面右髋／大腿',
      leftShin: '画面左膝／小腿',
      rightShin: '画面右膝／小腿',
      leftFoot: '画面左踝／脚板',
      rightFoot: '画面右踝／脚板',
    };
    $('bone').replaceChildren(...config.bones.map((b) => new Option(names[b.id] || b.id, b.id)));
    for (const id of ['bone', 'boneX', 'boneY', 'boneAngle', 'resetBone', 'exportRig']) $(id).disabled = false;
    syncBoneEditor();
    const manifest = await (await fetch('../assets/manifest.json')).json(),
      layers = manifest.poses.standing.layers;
    const files = {
      body: config.source,
      eyes: layers['eyes-neutral'],
      blink: layers['eyes-blink'],
      mouth0: layers['mouth-neutral'],
      mouth1: layers['mouth-neutral-1'],
      mouth2: layers['mouth-neutral-2'],
      helmet: layers.helmet,
    };
    images = Object.fromEntries(
      await Promise.all(Object.entries(files).map(async ([key, file]) => [key, await store.get(file)])),
    );
    if (Object.values(images).some((im) => im.naturalWidth !== 502 || im.naturalHeight !== 760))
      throw new Error('素材尺寸与骨架不一致');
    render();
    document.documentElement.dataset.ready = 'true';
    requestAnimationFrame(loop);
  } catch (error) {
    $('error').hidden = false;
    $('error').textContent = String(error);
    document.documentElement.dataset.ready = 'error';
  }
})();
