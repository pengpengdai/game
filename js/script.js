"use strict";

(function () {
  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function vibrate(pattern) {
    try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (e) {}
  }

  /* =========================================================
     WebAudio 轻量音效
     ========================================================= */
  class Sfx {
    constructor() {
      this.ctx = null;
      this.enabled = true;
    }
    unlock() {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        if (!this.ctx) this.ctx = new AC();
        if (this.ctx.state === "suspended") this.ctx.resume();
      } catch (e) {}
    }
    tone(freq, dur, type, vol, slideTo) {
      if (!this.enabled || !this.ctx) return;
      try {
        const t0 = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = type || "triangle";
        osc.frequency.setValueAtTime(freq, t0);
        if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.linearRampToValueAtTime(vol || 0.06, t0 + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(t0);
        osc.stop(t0 + dur + 0.04);
      } catch (e) {}
    }
    place() {
      this.tone(520, 0.085, "square", 0.045, 340);
    }
    perfect(combo) {
      const base = 620 + Math.min(combo || 1, 6) * 40;
      this.tone(base, 0.14, "triangle", 0.07);
      setTimeout(() => this.tone(base * 1.5, 0.16, "triangle", 0.055), 70);
    }
    fail() {
      this.tone(300, 0.45, "sawtooth", 0.06, 60);
    }
  }

  /* =========================================================
     粒子贴图（径向渐变白点）
     ========================================================= */
  let SPARK_TEXTURE = null;
  function sparkTexture() {
    if (SPARK_TEXTURE) return SPARK_TEXTURE;
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d");
    const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, "rgba(255,255,255,1)");
    grd.addColorStop(0.3, "rgba(255,255,255,0.9)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    SPARK_TEXTURE = new THREE.CanvasTexture(c);
    return SPARK_TEXTURE;
  }

  let SHADOW_TEXTURE = null;
  function makeShadowTexture() {
    if (SHADOW_TEXTURE) return SHADOW_TEXTURE;
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d");
    const grd = g.createRadialGradient(32, 32, 4, 32, 32, 32);
    grd.addColorStop(0, "rgba(0,0,0,0.5)");
    grd.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
    SHADOW_TEXTURE = new THREE.CanvasTexture(c);
    return SHADOW_TEXTURE;
  }

  /* =========================================================
     火花粒子系统
     ========================================================= */
  class Sparks {
    constructor(stage, max) {
      this.max = max || 180;
      this.pos = new Float32Array(this.max * 3);
      this.col = new Float32Array(this.max * 3);
      for (let i = 0; i < this.max; i++) this.pos[i * 3 + 1] = -9999;

      const geo = new THREE.BufferGeometry();
      geo.addAttribute("position", new THREE.BufferAttribute(this.pos, 3));
      geo.addAttribute("color", new THREE.BufferAttribute(this.col, 3));

      const mat = new THREE.PointsMaterial({
        size: 10,
        map: sparkTexture(),
        vertexColors: THREE.VertexColors,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        sizeAttenuation: false
      });

      this.points = new THREE.Points(geo, mat);
      this.points.frustumCulled = false;
      stage.scene.add(this.points);

      this.parts = [];
      for (let i = 0; i < this.max; i++) {
        this.parts.push({ i: i, vx: 0, vy: 0, vz: 0, life: 0, ttl: 0 });
      }
      this.next = 0;
      this.geo = geo;
      this.dirtyPos = false;
      this.dirtyCol = false;
    }

    emit(x, y, z, color, count, power) {
      const c = new THREE.Color(color);
      const n = count || 12;
      const p = power || 1.6;
      for (let k = 0; k < n; k++) {
        const part = this.parts[this.next];
        this.next = (this.next + 1) % this.max;
        const i = part.i * 3;
        this.pos[i] = x + (Math.random() - 0.5) * 2.4;
        this.pos[i + 1] = y + (Math.random() - 0.5) * 1.6;
        this.pos[i + 2] = z + (Math.random() - 0.5) * 2.4;
        const ang = Math.random() * Math.PI * 2;
        const sp = (0.4 + Math.random() * 1.1) * p;
        part.vx = Math.cos(ang) * sp;
        part.vz = Math.sin(ang) * sp;
        part.vy = (0.7 + Math.random() * 1.5) * p;
        part.ttl = part.life = 0.55 + Math.random() * 0.7;
        this.col[i] = c.r;
        this.col[i + 1] = c.g;
        this.col[i + 2] = c.b;
      }
      this.geo.attributes.position.needsUpdate = true;
      this.geo.attributes.color.needsUpdate = true;
    }

    update(dt) {
      let moved = false;
      for (let k = 0; k < this.max; k++) {
        const part = this.parts[k];
        if (part.life <= 0) continue;
        const i = part.i * 3;
        part.life -= dt;
        if (part.life <= 0) {
          this.pos[i + 1] = -9999;
          moved = true;
          continue;
        }
        part.vy -= 13 * dt;
        this.pos[i] += part.vx * dt;
        this.pos[i + 1] += part.vy * dt;
        this.pos[i + 2] += part.vz * dt;
        moved = true;
      }
      if (moved) this.geo.attributes.position.needsUpdate = true;
    }
  }

  /* =========================================================
     3D 舞台
     ========================================================= */
  class Stage {
    constructor() {
      this.container = $("game");
      this.renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance"
      });
      this.renderer.setClearColor(0x000000, 0);
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.container.appendChild(this.renderer.domElement);

      this.scene = new THREE.Scene();
      this.scene.fog = new THREE.Fog(0x081026, 110, 230);

      this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -200, 800);
      this.camera.position.set(9, 9, 9);
      this.look = { y: 0 };
      this._lookVec = new THREE.Vector3(0, 0, 0);
      this.camera.lookAt(this._lookVec);

      // 灯光：环境光 + 主光 + 两侧霓虹补光
      this.scene.add(new THREE.AmbientLight(0xc3d6ff, 0.62));

      const key = new THREE.DirectionalLight(0xffffff, 0.5);
      key.position.set(-6, 26, 14);
      this.scene.add(key);

      const rimA = new THREE.PointLight(0x4ff0ff, 1.15, 260);
      rimA.position.set(26, 20, 24);
      this.scene.add(rimA);

      const rimB = new THREE.PointLight(0xff3fb0, 0.9, 260);
      rimB.position.set(-24, 6, -18);
      this.scene.add(rimB);

      // 星空
      const N = 280;
      const sp = new Float32Array(N * 3);
      const sc = new Float32Array(N * 3);
      for (let i = 0; i < N; i++) {
        sp[i * 3] = (Math.random() - 0.5) * 130;
        sp[i * 3 + 1] = Math.random() * 320 - 24;
        sp[i * 3 + 2] = (Math.random() - 0.5) * 130;
        const b = 0.22 + Math.random() * 0.78;
        sc[i * 3] = 0.55 * b + 0.18;
        sc[i * 3 + 1] = 0.7 * b + 0.2;
        sc[i * 3 + 2] = 1.0 * b;
      }
      const starGeo = new THREE.BufferGeometry();
      starGeo.addAttribute("position", new THREE.BufferAttribute(sp, 3));
      starGeo.addAttribute("color", new THREE.BufferAttribute(sc, 3));
      const starMat = new THREE.PointsMaterial({
        size: 6,
        map: sparkTexture(),
        vertexColors: THREE.VertexColors,
        transparent: true,
        opacity: 0.55,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        sizeAttenuation: false
      });
      this.stars = new THREE.Points(starGeo, starMat);
      this.stars.frustumCulled = false;
      this.scene.add(this.stars);

      this.resize();
      window.addEventListener("resize", () => this.resize());
      window.addEventListener("orientationchange", () => setTimeout(() => this.resize(), 180));
    }

    add(obj) { this.scene.add(obj); }
    remove(obj) { this.scene.remove(obj); }
    render() { this.renderer.render(this.scene, this.camera); }

    updateCamera() {
      this._lookVec.set(0, this.look.y, 0);
      this.camera.lookAt(this._lookVec);
    }

    setCamera(y, speed) {
      const sp = speed === undefined ? 0.34 : speed;
      TweenLite.to(this.camera.position, sp, { y: y + 7.2, ease: Power2.easeInOut });
      TweenLite.to(this.look, sp, { y: y, ease: Power2.easeInOut });
    }

    resize() {
      const w = window.innerWidth;
      const h = window.innerHeight;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(w, h);
      const pxPerUnit = clamp(Math.min(w / 36, h / 52), 8, 22);
      const view = pxPerUnit * 2;
      this.camera.left = w / -view;
      this.camera.right = w / view;
      this.camera.top = h / view;
      this.camera.bottom = h / -view;
      this.camera.updateProjectionMatrix();
      this.pxPerUnit = pxPerUnit;
    }
  }

  /* =========================================================
     积木块
     ========================================================= */
  // 卡通三档明暗渐变（cel-shading），让积木呈现实心玩具质感
  let TOON_GRADIENT = null;
  function toonGradient() {
    if (TOON_GRADIENT) return TOON_GRADIENT;
    const data = new Uint8Array([
      110, 110, 110, 255,
      180, 180, 180, 255,
      255, 255, 255, 255
    ]);
    const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    TOON_GRADIENT = tex;
    return TOON_GRADIENT;
  }

  function toonMat(hex) {
    return new THREE.MeshToonMaterial({
      color: hex,
      gradientMap: toonGradient()
    });
  }

  function buildBlockMesh(w, h, d, material, edgeColor) {
    const geo = new THREE.BoxGeometry(w, h, d);
    geo.translate(w / 2, h / 2, d / 2);
    const group = new THREE.Group();
    group.add(new THREE.Mesh(geo, material));
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(geo),
      new THREE.LineBasicMaterial({
        color: edgeColor || 0x3b4a72,
        transparent: true,
        opacity: 0.8
      })
    );
    group.add(edges);
    return group;
  }

  class Block {
    constructor(target, moveAmount, special) {
      this.STATES = { ACTIVE: "active", STOPPED: "stopped", MISSED: "missed" };
      this.MOVE_AMOUNT = moveAmount || 12;
      this.dimension = { width: 0, height: 0, depth: 0 };
      this.position = { x: 0, y: 0, z: 0 };
      this.targetBlock = target || null;
      this.special = special || null;
      this.index = (this.targetBlock ? this.targetBlock.index : 0) + 1;
      this.workingPlane = this.index % 2 ? "x" : "z";
      this.workingDimension = this.workingPlane === "x" ? "width" : "depth";

      this.dimension.height = 2;
      if (!this.targetBlock) {
        this.dimension.width = 10;
        this.dimension.depth = 10;
      } else if (this.special === "grow") {
        // 生长砖：比目标大 25%，切完正好还原目标尺寸（免费保险）
        this.dimension.width = this.targetBlock.dimension.width * 1.25;
        this.dimension.depth = this.targetBlock.dimension.depth * 1.25;
      } else {
        this.dimension.width = this.targetBlock.dimension.width;
        this.dimension.depth = this.targetBlock.dimension.depth;
      }

      this.position.y = this.dimension.height * this.index;
      if (this.targetBlock && this.special === "grow") {
        // 与目标中心对齐，保证切完不缩小
        this.position.x =
          this.targetBlock.position.x +
          (this.targetBlock.dimension.width - this.dimension.width) / 2;
        this.position.z =
          this.targetBlock.position.z +
          (this.targetBlock.dimension.depth - this.dimension.depth) / 2;
      } else {
        this.position.x = this.targetBlock ? this.targetBlock.position.x : 0;
        this.position.z = this.targetBlock ? this.targetBlock.position.z : 0;
      }

      this.colorOffset = this.targetBlock ? this.targetBlock.colorOffset : Math.round(Math.random() * 100);

      if (!this.targetBlock) {
        this.color = new THREE.Color(0x28335f);
      } else if (this.special === "gold") {
        this.color = new THREE.Color(0xffcf5c);
      } else if (this.special === "magnet") {
        this.color = new THREE.Color(0xb28dff);
      } else if (this.special === "grow") {
        this.color = new THREE.Color(0x4ade80);
      } else if (this.special === "haste") {
        this.color = new THREE.Color(0xff6b5c);
      } else {
        // 每 10 层整体换一次色相主题，塔越叠越高越绚烂
        const themeShift = Math.floor(this.index / 10) * 0.16;
        const hue = (0.52 + themeShift + this.index * 0.042 + this.colorOffset * 0.008) % 1;
        this.color = new THREE.Color().setHSL(hue, 0.62, 0.6);
      }

      this.state = this.index > 1 ? this.STATES.ACTIVE : this.STATES.STOPPED;

      this.speed = -0.1 - this.index * 0.005;
      if (this.speed < -4) this.speed = -4;
      if (this.special === "haste") this.speed *= 1.9;
      this.direction = this.speed;

      this.material = this.blockMaterials(this.color);

      const edgeColor = this.special ? 0xffffff : 0x141b2e;
      this.mesh = buildBlockMesh(
        this.dimension.width,
        this.dimension.height,
        this.dimension.depth,
        this.material,
        edgeColor
      );

      if (this.state === this.STATES.ACTIVE) {
        this.position[this.workingPlane] = Math.random() > 0.5 ? -this.MOVE_AMOUNT : this.MOVE_AMOUNT;
      }
      this.mesh.position.set(this.position.x, this.position.y, this.position.z);
    }

    // 六面分材质：顶面亮、侧面原色、底面压暗——不透明实心积木质感
    blockMaterials(color) {
      const side = toonMat(color.getHex());
      const top = toonMat(color.clone().lerp(new THREE.Color(0xffffff), 0.18).getHex());
      const bottom = toonMat(color.clone().multiplyScalar(0.72).getHex());
      // BoxGeometry 材质顺序：+x, -x, +y, -y, +z, -z
      return [side, side, top, bottom, side, side];
    }

    reverseDirection() {
      this.direction = this.direction > 0 ? this.speed : Math.abs(this.speed);
    }

    tick(dt) {
      if (this.state !== this.STATES.ACTIVE) return;
      const plane = this.workingPlane;
      const value = this.position[plane];
      if (value > this.MOVE_AMOUNT || value < -this.MOVE_AMOUNT) this.reverseDirection();
      this.position[plane] += this.direction * 60 * dt;
      // 防低帧率/掉帧导致瞬移出界：将位置钳制在边界附近
      const lim = this.MOVE_AMOUNT + 0.5;
      if (this.position[plane] > lim) this.position[plane] = lim;
      else if (this.position[plane] < -lim) this.position[plane] = -lim;
      this.mesh.position[plane] = this.position[plane];
    }

    place() {
      this.state = this.STATES.STOPPED;
      const wd = this.workingDimension;
      // 磁力砖：自动吸附到与目标完全对齐（必得 PERFECT）
      if (this.special === "magnet") {
        this.position[this.workingPlane] = this.targetBlock.position[this.workingPlane];
      }
      let overlap =
        this.targetBlock.dimension[wd] -
        Math.abs(
          (this.position[this.workingPlane] + this.dimension[wd] / 2) -
            (this.targetBlock.position[this.workingPlane] +
              this.targetBlock.dimension[wd] / 2)
        );

      const out = { plane: this.workingPlane, direction: this.direction };

      if (this.dimension[wd] - overlap < 0.3) {
        // 完美对齐：整块吸附
        overlap = this.dimension[wd];
        out.bonus = true;
        this.position.x = this.targetBlock.position.x;
        this.position.z = this.targetBlock.position.z;
        this.dimension.width = this.targetBlock.dimension.width;
        this.dimension.depth = this.targetBlock.dimension.depth;
      }

      // 生长砖：小偏移容错——overlap 补偿 25% 目标尺寸（封顶），歪一点也不缩
      if (this.special === "grow" && overlap > 0) {
        const cap = this.targetBlock.dimension[wd];
        overlap = Math.min(cap, overlap + cap * 0.25);
      }

      if (overlap > 0) {
        const choppedDimensions = {
          width: this.dimension.width,
          height: this.dimension.height,
          depth: this.dimension.depth
        };
        choppedDimensions[wd] -= overlap;
        this.dimension[wd] = overlap;

        const placed = buildBlockMesh(
          this.dimension.width,
          this.dimension.height,
          this.dimension.depth,
          this.material,
          this.special ? 0xffffff : 0x141b2e
        );

        let choppedPosition = {
          x: this.position.x,
          y: this.position.y,
          z: this.position.z
        };

        if (!out.bonus) {
          const chopped = buildBlockMesh(
            choppedDimensions.width,
            choppedDimensions.height,
            choppedDimensions.depth,
            this.material,
            this.special ? 0xffffff : 0x141b2e
          );
          if (this.position[this.workingPlane] < this.targetBlock.position[this.workingPlane]) {
            this.position[this.workingPlane] = this.targetBlock.position[this.workingPlane];
          } else {
            choppedPosition[this.workingPlane] += overlap;
          }
          chopped.position.set(choppedPosition.x, choppedPosition.y, choppedPosition.z);
          out.chopped = chopped;
        }

        placed.position.set(this.position.x, this.position.y, this.position.z);
        out.placed = placed;
      } else {
        this.state = this.STATES.MISSED;
      }

      this.dimension[wd] = overlap;
      return out;
    }
  }

  /* =========================================================
     游戏主体
     ========================================================= */
  class Game {
    constructor() {
      this.STATES = {
        LOADING: "loading",
        PLAYING: "playing",
        READY: "ready",
        PAUSED: "paused",
        RESETTING: "resetting",
        ENDED: "ended"
      };

      this.moveAmount = 12;
      this.blocks = [];
      this.state = this.STATES.LOADING;
      this.score = 0;
      this.combo = 0;

      this.stage = new Stage();
      this.sparks = new Sparks(this.stage);
      this.sfx = new Sfx();

      this.container = $("container");
      this.scoreEl = $("score");
      this.bestEl = $("best");
      this.instructions = $("instructions");
      this.comboEl = $("combo");
      this.flashEl = $("flash");
      this.gameEl = $("game");
      this.toastEl = $("toast");
      this.meterFill = $("meter-fill");
      this.meterBest = $("meter-best");
      this.rings = [];
      this.lastSpecialAt = 0;
      this.badgeEl = $("block-badge");

      // 落点辅助：目标顶面白色线框 + 跟随活动块的黑影
      this.aimFrame = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.PlaneGeometry(10, 10)),
        new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 })
      );
      this.aimFrame.rotation.x = -Math.PI / 2;
      this.aimFrame.visible = false;
      this.stage.scene.add(this.aimFrame);

      this.aimShadow = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({
          map: makeShadowTexture(),
          transparent: true,
          depthWrite: false
        })
      );
      this.aimShadow.rotation.x = -Math.PI / 2;
      this.aimShadow.visible = false;
      this.stage.scene.add(this.aimShadow);

      this.best = Math.max(0, parseInt(localStorage.getItem("stack.best") || "0", 10) || 0);
      this.bestEl.textContent = String(this.best);
      $("start-best").textContent = String(this.best);
      $("best-rank").textContent = this.rankName(this.best);
      $("start-rank").textContent = this.rankName(this.best);
      this.updateMeter();

      this.newBlocks = new THREE.Group();
      this.placedBlocks = new THREE.Group();
      this.choppedBlocks = new THREE.Group();
      this.stage.add(this.newBlocks);
      this.stage.add(this.placedBlocks);
      this.stage.add(this.choppedBlocks);

      this.addBlock();
      this.updateState(this.STATES.READY);

      this.bindInput();

      this.lastTime = 0;
      this._tick = this.tick.bind(this);
      requestAnimationFrame(this._tick);
    }

    /* ---------- 状态 ---------- */
    updateState(newState) {
      for (const key in this.STATES) {
        this.container.classList.remove("is-" + this.STATES[key]);
      }
      this.container.classList.add("is-" + newState);
      this.state = newState;
    }

    /* ---------- 输入 ---------- */
    bindInput() {
      this.container.addEventListener(
        "pointerdown",
        (e) => {
          this.sfx.unlock();
          if (e.isPrimary === false) return;
          if (e.target.closest("button")) return;
          if (e.target.closest(".overlay")) return;
          if (this.state === this.STATES.PLAYING || this.state === this.STATES.READY) {
            e.preventDefault();
          }
          this.onAction();
        },
        { passive: false }
      );

      // 长按弹出系统菜单会干扰触屏操作，禁用
      this.container.addEventListener("contextmenu", (e) => e.preventDefault());

      this.container.addEventListener("click", (e) => {
        const el = e.target.closest("[data-action]");
        if (!el) return;
        e.preventDefault();
        this.sfx.unlock();
        const action = el.getAttribute("data-action");
        if (action === "start") this.startGame();
        else if (action === "resume") this.resumeGame();
        else if (action === "restart") this.restart();
      });

      document.addEventListener("keydown", (e) => {
        if (e.repeat) return;
        const code = e.code;
        if (code === "Space" || code === "Enter" || code === "NumpadEnter" || code === "ArrowUp") {
          e.preventDefault();
          this.sfx.unlock();
          this.onAction();
        } else if (code === "Escape" || code === "KeyP") {
          e.preventDefault();
          this.togglePause();
        }
      });

      const soundBtn = $("btn-sound");
      soundBtn.addEventListener("click", (e) => {
        e.preventDefault();
        this.sfx.unlock();
        this.sfx.enabled = !this.sfx.enabled;
        soundBtn.classList.toggle("off", !this.sfx.enabled);
      });

      $("btn-pause").addEventListener("click", (e) => {
        e.preventDefault();
        this.togglePause();
      });

      document.addEventListener("visibilitychange", () => {
        if (document.hidden && this.state === this.STATES.PLAYING) this.togglePause();
      });
    }

    onAction() {
      switch (this.state) {
        case this.STATES.READY:
          this.startGame();
          break;
        case this.STATES.PLAYING:
          this.placeBlock();
          break;
        case this.STATES.ENDED:
          this.restart();
          break;
      }
    }

    /* ---------- 流程 ---------- */
    startGame() {
      if (this.state === this.STATES.PLAYING) return;
      this.score = 0;
      this.scoreEl.textContent = "0";
      this.combo = 0;
      this.updateState(this.STATES.PLAYING);
      this.instructions.classList.remove("hidden");
      this.addBlock();
      this.swoopIn();
      clearTimeout(this._hideTipTimer);
      this._hideTipTimer = setTimeout(() => this.instructions.classList.add("hidden"), 4600);
    }

    togglePause() {
      if (this.state === this.STATES.PLAYING) {
        this.updateState(this.STATES.PAUSED);
        this.instructions.classList.add("hidden");
      } else if (this.state === this.STATES.PAUSED) {
        this.resumeGame();
      }
    }

    resumeGame() {
      if (this.state !== this.STATES.PAUSED) return;
      this.updateState(this.STATES.PLAYING);
      this.lastTime = 0;
    }

    restart() {
      if (this.state === this.STATES.RESETTING) return;
      this.updateState(this.STATES.RESETTING);
      this.combo = 0;
      this.instructions.classList.add("hidden");
      $("new-badge").classList.remove("show");
      this.updateMeter();
      this.hideAim();
      this.lastSpecialAt = 0;
      clearTimeout(this._badgeTimer);
      this.badgeEl.classList.remove("show");

      const olds = [].slice.call(this.placedBlocks.children);
      const spd = 0.32;
      olds.forEach((b, i) => {
        TweenLite.to(b.position, spd, { y: "-=26", delay: i * 0.012, ease: Power1.easeIn });
        TweenLite.to(b.rotation, spd, { x: 0.35, z: 0.4, delay: i * 0.012, ease: Power1.easeIn });
      });
      [].slice.call(this.choppedBlocks.children).forEach((c) => {
        TweenLite.to(c.scale, 0.24, { x: 0, y: 0, z: 0, onComplete: () => this.choppedBlocks.remove(c) });
      });

      this.stage.setCamera(1.6, 0.6);

      const counter = { v: this.score };
      TweenLite.to(counter, 0.55, {
        v: 0,
        onUpdate: () => {
          this.scoreEl.textContent = String(Math.round(counter.v));
        }
      });

      this.score = 0;
      this.blocks = this.blocks.slice(0, 1);
      const base = this.blocks[0];

      setTimeout(() => {
        if (!base) return;
        [].slice.call(this.newBlocks.children).forEach((c) => {
          if (c !== base.mesh) this.newBlocks.remove(c);
        });
        [].slice.call(this.placedBlocks.children).forEach((b) => this.placedBlocks.remove(b));
        [].slice.call(this.choppedBlocks.children).forEach((c) => this.choppedBlocks.remove(c));
        this.newBlocks.add(base.mesh);
        base.mesh.position.set(base.position.x, base.position.y, base.position.z);
        base.mesh.scale.set(1, 1, 1);
        base.mesh.rotation.set(0, 0, 0);
        this.scoreEl.textContent = "0";
        this.startGame();
      }, 640);
    }

    /* ---------- 摆块 ---------- */
    placeBlock() {
      const cur = this.blocks[this.blocks.length - 1];
      if (!cur || cur.state !== cur.STATES.ACTIVE) return;

      const res = cur.place();
      this.newBlocks.remove(cur.mesh);

      if (res.placed) {
        // 挤压回弹：落位瞬间压扁再弹起，强化“砸上去”的手感
        res.placed.scale.set(1, 0.55, 1);
        TweenLite.to(res.placed.scale, 0.34, { x: 1, y: 1, z: 1, ease: Back.easeOut });
        this.placedBlocks.add(res.placed);
      }

      if (res.chopped) {
        this.choppedBlocks.add(res.chopped);
        this.dropChopped(res);
      }

      if (res.bonus) {
        this.combo += 1;
        this.addScore(1);
        this.onPerfect(cur, res);
      } else {
        this.combo = 0;
        if (res.placed) {
          this.addScore(1);
          this.sfx.place();
          vibrate(8);
          this.sparks.emit(
            res.placed.position.x + cur.dimension.width / 2,
            res.placed.position.y + cur.dimension.height + 0.2,
            res.placed.position.z + cur.dimension.depth / 2,
            cur.color,
            6,
            0.9
          );
        }
      }

      // 特殊砖结算
      if (cur.special && res.placed) {
        if (cur.special === "gold") {
          this.addScore(2);
          this.sparks.emit(
            res.placed.position.x + cur.dimension.width / 2,
            res.placed.position.y + cur.dimension.height + 0.4,
            res.placed.position.z + cur.dimension.depth / 2,
            0xffe27a,
            24,
            2.2
          );
          this.showFloating("金砖 +3");
        } else if (cur.special === "haste") {
          this.addScore(1);
          this.showFloating("极速 +2");
        } else if (cur.special === "grow") {
          this.showFloating("尺寸保住了");
        } else if (cur.special === "magnet") {
          this.showFloating("磁力吸附");
        }
      }

      // 每 10 层里程碑
      if (this.score > 0 && this.score % 10 === 0) {
        this.toast(this.score + " 层 · 解锁称号「" + this.rankName(this.score) + "」");
      }

      this.addBlock();
    }

    dropChopped(res) {
      const mesh = res.chopped;
      let posParams = { y: "-=34", ease: Power1.easeIn, onComplete: () => this.choppedBlocks.remove(mesh) };
      const randomness = 10;
      const rotParams = {
        delay: 0.04,
        x: res.plane === "z" ? Math.random() * randomness - randomness / 2 : 0.1,
        z: res.plane === "x" ? Math.random() * randomness - randomness / 2 : 0.1,
        y: Math.random() * 0.1
      };
      if (mesh.position[res.plane] > res.placed.position[res.plane]) {
        posParams[res.plane] = "+=" + 42 * Math.abs(res.direction);
      } else {
        posParams[res.plane] = "-=" + 42 * Math.abs(res.direction);
      }
      TweenLite.to(mesh.position, 1, posParams);
      TweenLite.to(mesh.rotation, 1, rotParams);

      this.sparks.emit(
        mesh.position.x + 1.5,
        mesh.position.y + 1,
        mesh.position.z + 1.5,
        0xaad4ff,
        5,
        0.8
      );
    }

    onPerfect(cur, res) {
      const mesh = res.placed;
      const cx = mesh.position.x + cur.dimension.width / 2;
      const cy = mesh.position.y + cur.dimension.height + 0.3;
      const cz = mesh.position.z + cur.dimension.depth / 2;

      this.sparks.emit(cx, cy, cz, 0xffe08a, 30, 2.2);
      this.sparks.emit(cx, cy, cz, cur.color, 16, 1.6);
      this.spawnRing(cx, cz, cy + 0.2, 0xffcf5c, 1);
      this.spawnRing(cx, cz, cy + 0.2, 0xff8a5c, 0.7);

      this.showCombo(this.combo);
      this.sfx.perfect(this.combo);
      vibrate([14, 34, 14]);

      this.flashEl.classList.remove("on");
      void this.flashEl.offsetWidth;
      this.flashEl.classList.add("on");

      this.shake();
    }

    showFloating(text) {
      this.comboEl.textContent = text;
      this.comboEl.classList.remove("show");
      void this.comboEl.offsetWidth;
      this.comboEl.classList.add("show");
    }

    showCombo(n) {
      this.showFloating(n >= 2 ? "PERFECT ×" + n : "PERFECT");
    }

    shake() {
      this.gameEl.classList.remove("shake");
      void this.gameEl.offsetWidth;
      this.gameEl.classList.add("shake");
      setTimeout(() => this.gameEl.classList.remove("shake"), 460);
    }

    /* ---------- 分数 ---------- */
    setScore(n) {
      this.score = n;
      this.scoreEl.textContent = String(n);
    }

    addScore(n) {
      this.setScore(this.score + n);
      this.scoreEl.classList.remove("pop");
      void this.scoreEl.offsetWidth;
      this.scoreEl.classList.add("pop");
      this.updateMeter();
    }

    /* ---------- 段位称号 ---------- */
    rankName(n) {
      const RANKS = [
        { min: 1, name: "叠塔新芽" },
        { min: 10, name: "砖家" },
        { min: 20, name: "高楼匠人" },
        { min: 35, name: "云端建筑师" },
        { min: 50, name: "摩天巨匠" },
        { min: 75, name: "苍穹造物主" },
        { min: 100, name: "通天塔主" }
      ];
      let rank = RANKS[0];
      for (const r of RANKS) if (n >= r.min) rank = r;
      return rank.name;
    }

    /* ---------- 塔高计 / 里程碑 ---------- */
    updateMeter() {
      const cap = 60;
      this.meterFill.style.height = Math.min(1, this.score / cap) * 100 + "%";
      this.meterBest.style.top = Math.min(1, this.best / cap) * 100 + "%";
    }

    toast(text) {
      this.toastEl.textContent = text;
      this.toastEl.classList.remove("show");
      void this.toastEl.offsetWidth;
      this.toastEl.classList.add("show");
    }

    /* ---------- 特殊砖系统 ---------- */
    pickSpecial() {
      // 即将生成的块 index（当前 blocks.length + 1）
      const idx = this.blocks.length + 1;
      if (idx < 5) return null;
      // 保底：距上次特殊砖 ≥12 层必出
      if (idx - this.lastSpecialAt >= 12) {
        this.lastSpecialAt = idx;
        return this.randomSpecial();
      }
      // 常规概率：12%，且距上次至少 3 层
      if (idx - this.lastSpecialAt >= 3 && Math.random() < 0.12) {
        this.lastSpecialAt = idx;
        return this.randomSpecial();
      }
      return null;
    }

    randomSpecial() {
      const pool = ["gold", "gold", "magnet", "grow", "haste"];
      return pool[Math.floor(Math.random() * pool.length)];
    }

    showSpecialBadge(special) {
      const meta = {
        gold: { icon: "🪙", name: "金砖", desc: "落上额外 <b>+2</b> 分" },
        magnet: { icon: "🧲", name: "磁力砖", desc: "自动<b>完美对齐</b>" },
        grow: { icon: "🌱", name: "生长砖", desc: "本层<b>不缩小</b>" },
        haste: { icon: "⚡", name: "极速砖", desc: "更快！额外 <b>+1</b> 分" }
      };
      const m = meta[special];
      if (!m) return;
      this.badgeEl.innerHTML =
        '<span class="b-ico">' + m.icon + "</span>" + m.name + " · " + m.desc;
      this.badgeEl.classList.add("show");
      clearTimeout(this._badgeTimer);
      this._badgeTimer = setTimeout(
        () => this.badgeEl.classList.remove("show"),
        2600
      );
    }

    /* ---------- 落点辅助 ---------- */
    updateAim(nb) {
      const t = nb && nb.targetBlock;
      if (!t) {
        this.hideAim();
        return;
      }
      const y = t.position.y + t.dimension.height + 0.06;
      this.aimFrame.geometry.dispose();
      this.aimFrame.geometry = new THREE.EdgesGeometry(
        new THREE.PlaneGeometry(t.dimension.width, t.dimension.depth)
      );
      this.aimFrame.position.set(
        t.position.x + t.dimension.width / 2,
        y,
        t.position.z + t.dimension.depth / 2
      );
      this.aimFrame.visible = true;

      this.aimShadow.geometry.dispose();
      this.aimShadow.geometry = new THREE.PlaneGeometry(
        t.dimension.width * 0.94,
        t.dimension.depth * 0.94
      );
      this.aimShadow.position.set(
        t.position.x + t.dimension.width / 2,
        y - 0.02,
        t.position.z + t.dimension.depth / 2
      );
      this.aimShadow.visible = true;
    }

    trackAimShadow(cur) {
      if (!this.aimShadow.visible || !cur || cur.state !== cur.STATES.ACTIVE || !cur.targetBlock) return;
      const t = cur.targetBlock;
      const plane = cur.workingPlane;
      const dim = plane === "x" ? "width" : "depth";
      let c = cur.position[plane] + cur.dimension[dim] / 2;
      const tMin = t.position[plane];
      const tMax = t.position[plane] + t.dimension[dim];
      c = Math.max(tMin, Math.min(tMax, c));
      this.aimShadow.position[plane] = c;
    }

    hideAim() {
      this.aimFrame.visible = false;
      this.aimShadow.visible = false;
    }

    /* ---------- 完美冲击波光环 ---------- */
    spawnRing(x, z, y, color, speed) {
      const geo = new THREE.RingGeometry(0.8, 1, 48);
      const mat = new THREE.MeshBasicMaterial({
        color: color,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(x, y, z);
      this.stage.scene.add(mesh);
      this.rings.push({ mesh: mesh, t: 0, speed: speed || 1 });
    }

    updateRings(dt) {
      for (let i = this.rings.length - 1; i >= 0; i--) {
        const r = this.rings[i];
        r.t += dt * r.speed;
        const k = r.t / 0.5;
        if (k >= 1) {
          this.stage.scene.remove(r.mesh);
          this.rings.splice(i, 1);
          continue;
        }
        const s = 0.4 + k * 8;
        r.mesh.scale.set(s, s, 1);
        r.mesh.material.opacity = 0.85 * (1 - k);
      }
    }

    /* ---------- 开局相机俯冲 ---------- */
    swoopIn() {
      const y = this.blocks.length * 2;
      TweenLite.killTweensOf(this.stage.camera.position);
      TweenLite.killTweensOf(this.stage.look);
      this.stage.camera.position.y = y + 34;
      this.stage.look.y = -14;
      this.stage.setCamera(y, 1.0);
    }

    /* ---------- 新纪录礼花 ---------- */
    spawnConfetti() {
      const colors = ["#ffcf5c", "#38e1ff", "#ff5ea8", "#8be9fd", "#ff9d5c", "#b28dff"];
      for (let i = 0; i < 34; i++) {
        const s = document.createElement("span");
        s.className = "confetti";
        s.style.left = Math.random() * 100 + "%";
        s.style.background = colors[i % colors.length];
        s.style.animationDelay = (Math.random() * 0.35).toFixed(2) + "s";
        s.style.animationDuration = (0.7 + Math.random() * 0.8).toFixed(2) + "s";
        this.container.appendChild(s);
        setTimeout(() => s.remove(), 2400);
      }
    }

    /* ---------- 加块 / 结束 ---------- */
    addBlock() {
      const last = this.blocks[this.blocks.length - 1];
      if (last && last.state === last.STATES.MISSED) {
        this.endGame();
        return;
      }
      const nb = new Block(last, this.moveAmount, this.pickSpecial());
      this.newBlocks.add(nb.mesh);
      this.blocks.push(nb);
      if (nb.special) this.showSpecialBadge(nb.special);
      this.updateAim(nb);
      this.stage.setCamera(this.blocks.length * 2);
      if (this.blocks.length >= 5) this.instructions.classList.add("hidden");
    }

    endGame() {
      this.updateState(this.STATES.ENDED);
      this.sfx.fail();
      vibrate([28, 40, 28]);
      this.shake();
      this.hideAim();

      const isNew = this.score > this.best;
      if (isNew) {
        this.best = this.score;
        try {
          localStorage.setItem("stack.best", String(this.best));
        } catch (e) {}
      }
      this.bestEl.textContent = String(this.best);
      $("best-rank").textContent = this.rankName(this.best);
      $("start-best").textContent = String(this.best);
      $("start-rank").textContent = this.rankName(this.best);
      $("final-score").textContent = String(this.score);
      $("final-best").textContent = String(this.best);
      $("final-rank").textContent = this.rankName(Math.max(1, this.score));
      const badge = $("new-badge");
      if (isNew) {
        badge.classList.add("show");
        this.spawnConfetti();
        $("over-msg").textContent = "新纪录！这座塔属于你 🏆";
      } else {
        badge.classList.remove("show");
        $("over-msg").textContent =
          this.score >= 10 ? "离新纪录就差一点了" : "再来一次，稳住手速";
      }
      this.instructions.classList.add("hidden");
      this.updateMeter();
    }

    /* ---------- 主循环 ---------- */
    tick(now) {
      requestAnimationFrame(this._tick);

      const dt = this.lastTime ? clamp((now - this.lastTime) / 1000, 0.001, 0.05) : 0.016;
      this.lastTime = now;

      if (this.state === this.STATES.PLAYING) {
        const cur = this.blocks[this.blocks.length - 1];
        if (cur) cur.tick(dt);
        this.trackAimShadow(cur);
        // 看门狗：活动块异常停滞（事件被打断/极端环境）超过 1.5s 时强制补块，防止游戏卡死
        if (cur && cur.state === cur.STATES.STOPPED) {
          this._stuck = (this._stuck || 0) + dt;
          if (this._stuck > 1.5) {
            this._stuck = 0;
            this.addBlock();
          }
        } else {
          this._stuck = 0;
        }
      }
      if (this.state !== this.STATES.PAUSED) this.sparks.update(dt);
      if (this.state !== this.STATES.PAUSED) this.updateRings(dt);

      this.stage.updateCamera();
      this.stage.render();
    }
  }

  const game = new Game();
  window.__stack = game;
})();
