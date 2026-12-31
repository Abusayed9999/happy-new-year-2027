import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { Reflector } from "three/addons/objects/Reflector.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import glb from "../assets/balloons.glb";
import { Fireworks, PALETTE, textPoints } from "./fireworks.js";
import * as sound from "./sound.js";

const lerp = THREE.MathUtils.lerp;
const FOIL = ["#ff2f6d", "#ff9d14", "#12c9bd", "#9d7bff"];

const SKY = /* glsl */ `
  uniform float uDawn, uTime; uniform vec3 uFlash; uniform vec3 uFlashDir; uniform vec3 uSun;
  float h1(float n) { return fract(sin(n * 127.1) * 43758.5453); }
  float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n1(float x) { float i = floor(x), f = fract(x); return mix(h1(i), h1(i + 1.), f * f * (3. - 2. * f)); }
  vec3 key(vec3 a, vec3 b, vec3 c, float t) { return t < .5 ? mix(a, b, t * 2.) : mix(b, c, t * 2. - 1.); }
  vec3 air(float y) {
    vec3 hor = key(vec3(.085, .045, .21), vec3(.62, .16, .24), vec3(1., .67, .36), uDawn);
    vec3 mid = key(vec3(.028, .022, .125), vec3(.17, .07, .3), vec3(.86, .42, .42), uDawn);
    vec3 top = key(vec3(.010, .011, .06), vec3(.03, .035, .19), vec3(.17, .33, .62), uDawn);
    vec3 c = mix(hor, mid, smoothstep(0., .22, y));
    return mix(c, top, smoothstep(.12, .75, y));
  }
  vec3 sky(vec3 d) {
    float y = abs(d.y), az = atan(d.x, -d.z);
    vec3 c = air(y);
    vec3 u = vec3(d.x, y, d.z);
    float s = max(0., dot(u, uSun));
    c += uDawn * uDawn * (vec3(1., .5, .22) * pow(s, 14.) * .32 + vec3(1., .8, .5) * pow(s, 220.) * 1.2);
    c += vec3(9., 6.2, 3.2) * smoothstep(.99935, .9996, s) * smoothstep(.5, .8, uDawn);
    c += uFlash * (.02 + .2 * pow(max(0., dot(u, uFlashDir)), 6.));
    vec2 g = vec2(az * 70., d.y * 90.), id = floor(g);
    float r = h2(id);
    vec2 o = fract(g) - .5 - (vec2(h2(id + 3.), h2(id + 7.)) - .5) * .7;
    c += step(.93, r) * smoothstep(.09, .0, length(o)) * (.5 + .5 * sin(uTime * 1.5 + r * 900.)) * smoothstep(.08, .4, y) * (1. - smoothstep(.1, .55, uDawn)) * 1.1;
    // far shore and its windows
    float ridge = .012 + .03 * n1(az * 5. + 3.) + .012 * n1(az * 21.);
    float near = .006 + .016 * n1(az * 11. + 40.) + .005 * n1(az * 60.);
    vec3 hill = air(.03) * mix(vec3(.34), vec3(.62, .46, .66), uDawn);
    c = mix(c, hill, smoothstep(ridge, ridge - .0015, y));
    c = mix(c, hill * .5, smoothstep(near, near - .001, y));
    vec2 w = vec2(az * 260., y * 420.), wi = floor(w);
    float lit = step(.78, h2(wi)) * step(y, near * .85);
    vec2 wf = fract(w) - .5;
    c += lit * smoothstep(.4, .1, length(wf)) * mix(vec3(1.5, .8, .3), vec3(.7, .9, 1.4), step(.8, h2(wi + 9.))) * (1. - smoothstep(.3, .8, uDawn));
    return c * mix(1., .55, smoothstep(-.01, -.12, d.y));
  }`;

export async function createScene(canvas, { reduced }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 900);

  const env = {
    uDawn: { value: 0 }, uTime: { value: 0 }, uFlash: { value: new THREE.Color(0, 0, 0) },
    uFlashDir: { value: new THREE.Vector3(0, 1, 0) }, uSun: { value: new THREE.Vector3(0, 0, -1) },
  };
  const skyMesh = new THREE.Mesh(
    new THREE.SphereGeometry(600, 48, 32),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: env,
      vertexShader: "varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
      fragmentShader: SKY + "varying vec3 vD; void main(){ gl_FragColor = vec4(sky(normalize(vD)), 1.); }",
    })
  );
  skyMesh.renderOrder = -10;
  scene.add(skyMesh);

  /* Fireworks light everything through one decaying flash colour. */
  const flash = new THREE.Color(0, 0, 0);
  const fw = new Fireworks((to, c, kind) => {
    flash.r = Math.min(1, flash.r + c.r * .5); flash.g = Math.min(1, flash.g + c.g * .5); flash.b = Math.min(1, flash.b + c.b * .5);
    env.uFlashDir.value.copy(to).normalize();
    sound.boom(THREE.MathUtils.clamp(to.x / 14, -.8, .8), kind === "willow" || kind === "text" || kind === "palm");
  });
  scene.add(fw.points);

  /* Foil: a live cube map of the sky and sparks, plus two soft studio lights so it reads at night. */
  const cubeRT = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const cubeCam = new THREE.CubeCamera(0.1, 900, cubeRT);
  cubeCam.position.set(0, 2, 0);
  scene.add(cubeCam);
  const foilMat = (hex) => new THREE.ShaderMaterial({
    uniforms: { ...env, uCube: { value: cubeRT.texture }, uTint: { value: new THREE.Color(hex) } },
    vertexShader: /* glsl */ `
      centroid varying vec3 vN, vW;
      void main() { vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform samplerCube uCube; uniform vec3 uTint, uFlash, uFlashDir, uSun; uniform float uDawn;
      centroid varying vec3 vN, vW;
      float box(vec3 r, vec3 l, float a, float b) { return smoothstep(a, b, dot(r, normalize(l))); }
      void main() {
        vec3 n = normalize(vN), v = normalize(cameraPosition - vW), r;
        n = normalize(n + v * max(0., .16 - dot(n, v))); // keep rim normals facing us, or edges sparkle
        r = reflect(-v, n);
        float f = pow(1. - clamp(dot(n, v), .16, 1.), 4.);
        vec3 e = textureLod(uCube, r, .6).rgb * 2.2 + textureLod(uCube, r, 4.).rgb * .9;
        e *= 1. - uDawn * .52;
        float night = 1. - uDawn * .45;
        e += night * (vec3(1.5, 1.42, 1.6) * box(r, vec3(-.7, .9, .7), .86, .93) + vec3(.85, .6, 1.1) * box(r, vec3(.95, .25, .45), .84, .97) + vec3(.35, .3, .6) * box(r, vec3(0., -.5, 1.), .3, 1.));
        vec3 tint = mix(uTint, vec3(1.), f * .3);
        vec3 c = e * tint + uTint * (.10 + .10 * n.y + .1 * uDawn);
        c += uFlash * tint * (.12 + .5 * pow(max(0., dot(n, normalize(uFlashDir + vec3(0., .2, .9)))), 3.));
        gl_FragColor = vec4(max(c, uTint * .02), 1.);
      }`,
  });

  const gltf = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), "");
  const fleet = new THREE.Group();
  scene.add(fleet);
  const SCALE = 1.45, GAP = 1.36;
  const balloons = [0, 1, 2, 3].map((i) => {
    const m = gltf.scene.getObjectByName("b" + i);
    m.material = foilMat(FOIL[i]);
    m.scale.setScalar(SCALE);
    const home = new THREE.Vector3((i - 1.5) * GAP, 2.15 + [.05, -.06, .08, -.02][i], [0, .18, -.05, .15][i]);
    m.position.copy(home);
    fleet.add(m);
    const N = 26, geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 6), 3).setUsage(THREE.DynamicDrawUsage));
    const idx = [];
    for (let j = 0; j < N - 1; j++) idx.push(j * 2, j * 2 + 1, j * 2 + 2, j * 2 + 1, j * 2 + 3, j * 2 + 2);
    geo.setIndex(idx);
    const ribbon = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(FOIL[i]).lerp(new THREE.Color("#fff"), .35), side: THREE.DoubleSide }));
    ribbon.frustumCulled = false;
    scene.add(ribbon);
    m.geometry.computeBoundingBox();
    return { m, home, ribbon, N, vel: new THREE.Vector3(), rot: new THREE.Vector3(), rv: new THREE.Vector3(), bottom: m.geometry.boundingBox.min.y * SCALE * .92, knot: [-.1, 0, -.1, -.28][i] };
  });

  /* Water: real mirror image, broken up by ripples. */
  const water = new Reflector(new THREE.PlaneGeometry(1400, 1400), {
    textureWidth: 1024, textureHeight: 1024, clipBias: 0.001, multisample: 0,
    shader: {
      name: "Water",
      uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, uTime: { value: 0 }, uDawn: { value: 0 }, uFlash: { value: new THREE.Color() } },
      vertexShader: "uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vW; void main(){ vUv = textureMatrix * vec4(position,1.); vW = (modelMatrix * vec4(position,1.)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse; uniform float uTime, uDawn; uniform vec3 uFlash; varying vec4 vUv; varying vec3 vW;
        float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.), f.x), f.y); }
        void main() {
          float dist = length(vW - cameraPosition);
          vec2 p = vW.xz * vec2(1.1, 2.6);
          float a = n(p + uTime * vec2(.25, .5)) + .5 * n(p * 2.3 - uTime * vec2(.4, .3)) - .75;
          float b = n(p * .9 + 40. - uTime * vec2(.2, .35)) + .5 * n(p * 2.9 + uTime * .5) - .75;
          float amp = .055 / (1. + dist * .05);
          vec2 uv = vUv.xy / vUv.w + vec2(b * .5, a) * amp;
          vec3 c = texture2D(tDiffuse, uv).rgb * .5 + texture2D(tDiffuse, uv + vec2(0., amp * .35)).rgb * .3 + texture2D(tDiffuse, uv - vec2(0., amp * .35)).rgb * .2;
          float fres = mix(.52, .97, smoothstep(4., 70., dist));
          vec3 deep = mix(vec3(.010, .010, .055), vec3(.30, .20, .34), uDawn);
          gl_FragColor = vec4(mix(deep, c, fres) + uFlash * .008, 1.);
        }`,
    },
  });
  water.rotation.x = -Math.PI / 2;
  scene.add(water);

  /* Paper lanterns that lift off while you write a name. */
  const LN = 34;
  const lantern = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(.2, .14, .46, 14, 1, true),
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      vertexShader: "varying float vY; varying float vF; void main(){ vY = position.y / .46 + .5; vF = fract(instanceMatrix[3].x * 7.3); gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position,1.); }",
      fragmentShader: "varying float vY, vF; uniform float uTime; void main(){ float g = 1. - vY; gl_FragColor = vec4(mix(vec3(.75,.16,.05), vec3(2.3,1.15,.36), g*g) , 1.); }",
      uniforms: { uTime: env.uTime },
    }), LN);
  lantern.frustumCulled = false;
  scene.add(lantern);
  const lanterns = Array.from({ length: LN }, (_, i) => ({ x: (Math.random() - .5) * 34, z: -4 - Math.random() * 26, o: i / LN, s: .022 + Math.random() * .016, k: .8 + Math.random() * .7 }));

  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), .5, .6, 1);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const view = { w: 1, h: 1, wide: true, ratio: Math.min(devicePixelRatio, 1.75), s: 0, px: 0, py: 0 };
  function resize() {
    view.w = innerWidth; view.h = innerHeight; view.wide = view.w / view.h > 1;
    renderer.setPixelRatio(view.ratio);
    renderer.setSize(view.w, view.h, false);
    composer.setPixelRatio(view.ratio);
    composer.setSize(view.w, view.h);
    water.getRenderTarget().setSize(Math.round(view.w * view.ratio * .6), Math.round(view.h * view.ratio * .6));
    camera.aspect = view.w / view.h;
  }
  addEventListener("resize", resize);
  resize();

  // One value per page section: midnight, name, world, morning
  const at = (keys, s) => { const i = Math.min(keys.length - 2, Math.floor(s)); const f = s - i; return lerp(keys[i], keys[i + 1], f * f * (3 - 2 * f)); };
  const track = {
    dawn: [0, .08, .25, 1], look: [1.75, 3.1, 3.3, 1.75], back: [0, 3, 3.5, .6],
    shift: [0, -.21, -.21, 0], drop: [.05, .0, .0, .06], lamps: [0, 1, .25, 0],
  };

  function placeCamera(s) {
    const tan = Math.tan(THREE.MathUtils.degToRad(18));
    const dist = Math.max(9.6, 6.1 / (2 * tan * camera.aspect)) + at(track.back, s);
    camera.position.set(view.px * .5, 1.25 + view.py * .15, dist);
    camera.lookAt(0, at(track.look, s) + (view.wide ? 0 : -.5 * (dist - 9.6) * .06), 0);
    const sx = view.wide ? at(track.shift, s) : 0, sy = view.wide ? at(track.drop, s) : [.13, .2, .2, .13].reduce((a, _, i, k) => a || at(k, s), 0);
    camera.setViewOffset(view.w, view.h, sx * view.w, sy * view.h, view.w, view.h);
    camera.updateMatrixWorld();
  }

  const ray = new THREE.Raycaster();
  const hitPlane = (x, y, z) => { // screen point (-1..1) to world at depth z
    ray.setFromCamera(new THREE.Vector2(x, y), camera);
    const d = ray.ray.direction, o = ray.ray.origin;
    return o.clone().addScaledVector(d, (z - o.z) / d.z);
  };
  const sky = (x, y, z = -14) => { const p = hitPlane(x, y, z); p.y = Math.max(2.5, p.y); return p; };

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v3 = new THREE.Vector3(), sc = new THREE.Vector3();
  let frame = 0, slow = 0;

  function update(dt, target) {
    view.s = reduced ? target : lerp(view.s, target, 1 - Math.exp(-dt * 5));
    const s = view.s, dawn = at(track.dawn, s);
    fw.update(dt);
    const t = fw.time;
    env.uDawn.value = dawn;
    env.uTime.value = t;
    env.uSun.value.set(view.wide ? .13 : .035, lerp(-.06, .135, THREE.MathUtils.smoothstep(dawn, .4, 1)), -1).normalize();
    flash.multiplyScalar(Math.exp(-dt * 2.6));
    env.uFlash.value.copy(flash).multiplyScalar(1 - dawn * .7);
    water.material.uniforms.uTime.value = t;
    water.material.uniforms.uDawn.value = dawn;
    water.material.uniforms.uFlash.value.copy(env.uFlash.value);
    bloom.strength = lerp(.5, view.wide ? .14 : .05, dawn);
    placeCamera(s);
    skyMesh.position.copy(camera.position).setY(0);

    const move = reduced ? 0 : 1;
    balloons.forEach((b, i) => {
      const wind = move * Math.sin(t * .5 + i * .4);
      v3.copy(b.home);
      v3.x += wind * .05; v3.y += move * Math.sin(t * .9 + i * 1.7) * .06;
      v3.sub(b.m.position).multiplyScalar(14);
      b.vel.addScaledVector(v3, dt).multiplyScalar(Math.exp(-dt * 1.7));
      b.m.position.addScaledVector(b.vel, dt);
      v3.set(move * Math.sin(t * .7 + i) * .05 - b.vel.z * .1, move * Math.sin(t * .42 + i * 1.3) * .2 + view.px * .25, -wind * .035 - b.vel.x * .15);
      v3.sub(b.rot).multiplyScalar(16);
      b.rv.addScaledVector(v3, dt).multiplyScalar(Math.exp(-dt * 1.8));
      b.rot.addScaledVector(b.rv, dt);
      b.m.rotation.set(b.rot.x, b.rot.y, b.rot.z);
      // ribbon from the balloon down into the water
      const p = b.ribbon.geometry.attributes.position, tx = b.m.position.x + b.knot * SCALE, ty = b.m.position.y + b.bottom, tz = b.m.position.z;
      for (let j = 0; j < b.N; j++) {
        const f = j / (b.N - 1), wv = Math.sin(f * 7 - t * 1.6 * move + i * 2) * .07 * f, w = .016 * Math.cos(f * 13 + t * move + i);
        const x = lerp(tx, b.home.x * .8, f * f) + wv, y = lerp(ty, -.05, f), z = lerp(tz, .1, f);
        p.setXYZ(j * 2, x - w, y, z); p.setXYZ(j * 2 + 1, x + w, y, z + .012);
      }
      p.needsUpdate = true;
    });

    const lamps = at(track.lamps, s);
    lantern.visible = lamps > .01;
    if (lantern.visible) {
      lanterns.forEach((l, i) => {
        const f = (l.o + (reduced ? 0 : t * l.s)) % 1;
        const k = l.k * lamps * Math.min(1, f * 12, (1 - f) * 8);
        v3.set(l.x + Math.sin(t * .3 * move + i) * .5, .3 + f * 13, l.z);
        q.setFromAxisAngle(sc.set(0, 0, 1), Math.sin(t * .6 * move + i) * .08);
        lantern.setMatrixAt(i, m4.compose(v3, q, sc.setScalar(k)));
      });
      lantern.instanceMatrix.needsUpdate = true;
    }

    if (frame++ % 2 === 0) {
      fleet.visible = water.visible = false;
      balloons.forEach((b) => (b.ribbon.visible = false));
      cubeCam.update(renderer, scene);
      fleet.visible = water.visible = true;
      balloons.forEach((b) => (b.ribbon.visible = true));
    }
    composer.render(dt);

    // Drop resolution on machines that can't keep up.
    slow = lerp(slow, dt, .04);
    if (frame > 90 && slow > 1 / 38 && view.ratio > .8) { view.ratio *= .82; frame = 1; slow = 0; resize(); }
  }

  return {
    update, view, fw,
    launchAt: (x, y, opts) => fw.launch(sky(x, y, -10 - Math.random() * 10), opts),
    /** Spell text in the open part of the sky. */
    write(text) {
      // On the title screen the balloons hold the middle, so write above them.
      const hero = view.s < .5, x = view.wide && !hero ? .46 : 0, y = hero ? (view.wide ? .74 : .68) : view.wide ? .5 : .62, z = -8;
      const a = hitPlane(-1, y, z), b = hitPlane(1, y, z), W = b.x - a.x;
      const c = PALETTE[(Math.random() * 5) | 0];
      fw.launch(sky(x, y, z), { kind: "text", color: c, points: textPoints(text, W * (view.wide ? .44 : .84), W * (view.wide && hero ? .06 : .16)) });
    },
    poke(x, y) {
      ray.setFromCamera(new THREE.Vector2(x, y), camera);
      const hit = ray.intersectObjects(balloons.map((b) => b.m), false)[0];
      if (!hit) return false;
      const i = balloons.findIndex((b) => b.m === hit.object), b = balloons[i];
      const off = hit.point.clone().sub(b.m.position);
      b.vel.add(new THREE.Vector3(-off.x * 2.2, -off.y * 1.6 + .5, -2.6));
      b.rv.add(new THREE.Vector3(-off.y * 6, off.x * 9, 0));
      sound.boop(i);
      return true;
    },
  };
}
