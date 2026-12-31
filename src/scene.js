import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { Reflector } from "three/addons/objects/Reflector.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import glb from "../assets/balloons.glb";
import night from "../assets/sky/night.webp";
import blue from "../assets/sky/blue.webp";
import sunrise from "../assets/sky/sunrise.webp";
import day from "../assets/sky/day.webp";
import smokePng from "../assets/sky/smoke.webp";
import wavesPng from "../assets/sky/water.png";
import { Fireworks, SALTS, textPoints } from "./fireworks.js";
import * as sound from "./sound.js";

const lerp = THREE.MathUtils.lerp;
const FOIL = ["#ff2f6d", "#ff9d14", "#12c9bd", "#9d7bff"];

const SKY = /* glsl */ `
  uniform sampler2D uNight, uBlue, uSunrise, uDay; uniform float uKey; uniform vec3 uFlash, uFlashDir;
  // Four Blender renders of the same clouds, 120 degrees wide and -2..58 degrees tall, mirrored round behind the viewer.
  vec3 sky(vec3 d) {
    float az = degrees(atan(d.x, -d.z)), el = degrees(asin(clamp(abs(d.y), 0., 1.)));
    float u = abs(mod(az + 60. + 120., 240.) - 120.) / 120.;
    vec2 uv = vec2(u, clamp((el + 2.) / 60., .037, .995));
    float k = clamp(uKey, 0., 3.);
    vec3 c = vec3(0.);
    if (k < 1.) c = mix(texture2D(uNight, uv).rgb, texture2D(uBlue, uv).rgb, k);
    else if (k < 2.) c = mix(texture2D(uBlue, uv).rgb, texture2D(uSunrise, uv).rgb * .74, k - 1.);
    else c = mix(texture2D(uSunrise, uv).rgb * .74, texture2D(uDay, uv).rgb, k - 2.);
    float l = dot(c, vec3(.3, .6, .1));
    c += c * smoothstep(.62, .74, l) * 1.3 * smoothstep(1.2, 2., k) * (1. - smoothstep(2.2, 2.9, k)); // let the sun itself glare
    // shells light the clouds from below
    float near = pow(max(0., dot(vec3(d.x, abs(d.y), d.z), uFlashDir)), 10.);
    c += uFlash * (.006 + near * .035 + (.012 + near * .17) * smoothstep(.004, .06, l)) * (1. - smoothstep(.2, 1.4, k));
    return c;
  }`;

export async function createScene(canvas, { reduced }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  renderer.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 900);

  const small = Math.min(innerWidth, innerHeight) < 600;
  const picture = async (src, { color = true, repeat = false, w } = {}) => {
    const im = new Image();
    im.src = src;
    await im.decode();
    const bmp = await createImageBitmap(im, { imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none", ...(w ? { resizeWidth: w, resizeHeight: w / 2, resizeQuality: "high" } : {}) });
    const t = new THREE.Texture(bmp);
    t.flipY = false;
    t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    else t.generateMipmaps = false, t.minFilter = THREE.LinearFilter;
    if (repeat) t.anisotropy = 8;
    t.needsUpdate = true;
    return t;
  };
  const W = small ? 2048 : undefined;
  const [tNight, tBlue, tSunrise, tDay, tSmoke, tWaves] = await Promise.all([
    picture(night, { w: W }), picture(blue, { w: W }), picture(sunrise, { w: W }), picture(day, { w: W }), picture(smokePng), picture(wavesPng, { color: false, repeat: true })]);
  const env = {
    uNight: { value: tNight }, uBlue: { value: tBlue }, uSunrise: { value: tSunrise }, uDay: { value: tDay }, uKey: { value: 0 },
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
    flash.r = Math.min(1, flash.r + c.r * .55); flash.g = Math.min(1, flash.g + c.g * .55); flash.b = Math.min(1, flash.b + c.b * .55);
    env.uFlashDir.value.copy(to).normalize();
    sound.boom(THREE.MathUtils.clamp(to.x / 14, -.8, .8), kind === "willow" || kind === "text" || kind === "palm");
  }, tSmoke);
  scene.add(fw.group);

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
      uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, uTime: { value: 0 }, uKey: { value: 0 }, uFlash: { value: new THREE.Color() }, uWaves: { value: tWaves } },
      vertexShader: "uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vW; void main(){ vUv = textureMatrix * vec4(position,1.); vW = (modelMatrix * vec4(position,1.)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse, uWaves; uniform float uTime, uKey; uniform vec3 uFlash; varying vec4 vUv; varying vec3 vW;
        void main() {
          vec3 eye = cameraPosition - vW; float dist = length(eye); eye /= dist;
          vec2 p = vW.xz;
          // slopes from a Blender ocean, layered at three sizes and moving on the wind
          vec2 s = (texture2D(uWaves, p / 9. + uTime * vec2(.012, .02)).xy - .5)
                 + (texture2D(uWaves, p.yx / 4.1 - uTime * vec2(.022, .017)).xy - .5) * .8
                 + (texture2D(uWaves, p / 27. + uTime * vec2(-.006, .009)).xy - .5) * 1.1;
          vec3 n = normalize(vec3(s.x * .16, 1., s.y * .16));
          float f = .02 + .98 * pow(1. - max(0., dot(n, eye)), 5.);
          vec2 uv = vUv.xy / vUv.w, off = vec2(s.x * .045, s.y * .11) / (1. + dist * .035);
          vec3 r = vec3(0.);
          for (int i = 0; i < 5; i++) r += texture2D(tDiffuse, uv + off * (.55 + float(i) * .25)).rgb; // smear along the ripples
          r /= 5.;
          vec3 deep = uKey < 2. ? mix(vec3(.001, .004, .012), vec3(.012, .035, .06), uKey * .5) : mix(vec3(.012, .035, .06), vec3(.014, .085, .13), uKey - 2.);
          gl_FragColor = vec4(mix(deep, r, clamp(f * 1.15 + .16, 0., 1.)) + uFlash * .004, 1.);
        }`,
    },
  });
  water.rotation.x = -Math.PI / 2;
  scene.add(water);

  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), .4, .5, 1);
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
    key: [0, .7, 1.75, 3], look: [1.75, 3.1, 3.3, 1.75], back: [0, 3, 3.5, .6],
    shift: [0, -.21, -.21, 0], drop: [.05, .0, .0, .06],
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
    const s = view.s, key = at(track.key, s), dawn = THREE.MathUtils.smoothstep(key, .6, 2.6);
    fw.update(dt);
    const t = fw.time;
    env.uDawn.value = dawn;
    env.uKey.value = key;
    fw.air.value.setRGB(...[[.012, .016, .03], [.09, .12, .22], [.5, .4, .34], [.75, .78, .82]].reduce((a, c, i) => a.map((v, j) => v + c[j] * Math.max(0, 1 - Math.abs(key - i))), [0, 0, 0]));
    env.uTime.value = t;
    env.uSun.value.set(view.wide ? .13 : .035, lerp(-.06, .135, THREE.MathUtils.smoothstep(dawn, .4, 1)), -1).normalize();
    flash.multiplyScalar(Math.exp(-dt * 2.6));
    env.uFlash.value.copy(flash).multiplyScalar(1 - dawn * .7);
    water.material.uniforms.uTime.value = t;
    water.material.uniforms.uKey.value = key;
    water.material.uniforms.uFlash.value.copy(env.uFlash.value);
    bloom.strength = lerp(.42, .06, dawn);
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
      const c = [SALTS.gold, SALTS.white, SALTS.red, SALTS.green][(Math.random() * 4) | 0];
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
