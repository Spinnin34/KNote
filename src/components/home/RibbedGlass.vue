<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { wantsLessMotion } from '@/lib/accessibility';

/** A band of light seen through ribbed glass, in the colours of the pencil: white, ink and red. */
const props = defineProps<{ /** Another colour for the red of the ribbon, as #rrggbb. */ tone?: string }>();
const canvas = ref<HTMLCanvasElement | null>(null);
const RIB = 74;

const VERTEX = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
const FRAGMENT = `precision highp float;
uniform vec2 size;uniform float ribs;uniform float time;uniform vec3 red;uniform vec3 deep;uniform vec3 blush;
vec3 mixAt(vec3 a,vec3 b,float from,float to,float v){return mix(a,b,smoothstep(from,to,v));}
void main(){
  vec2 uv=gl_FragCoord.xy/size;
  float place=uv.x*ribs,rib=floor(place),u=place-rib;
  // Every rib bends what is behind it: the same slope, repeated and steeper towards its right edge.
  float bend=pow(u,1.7)*.22+u*.04;
  float across=(rib+.5)/ribs;
  float crest=.47+across*.22+.035*sin(across*5.2+time*.32)+.02*sin(across*11.-time*.21);
  float v=(crest-bend-uv.y)/.56;
  vec3 ink=vec3(.039,.039,.043),paper=vec3(.98,.95,.95);
  vec3 c=ink;
  c=mixAt(c,paper,.0,.15,v);
  c=mixAt(c,ink,.17,.30,v);
  c=mixAt(c,red,.33,.47,v);
  c=mixAt(c,blush,.56,.80,v);
  c=mixAt(c,deep,.84,1.12,v);
  // The glass itself: a lit edge on the left of each rib and a shade before the next one.
  float edge=size.x/ribs;
  float px=u*edge;
  c*=1.-.30*smoothstep(.72,1.,u);
  c+=vec3(.10)*(1.-smoothstep(0.,2.2,px))+vec3(.022)*(1.-smoothstep(0.,.35,u));
  float grain=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
  gl_FragColor=vec4(c+(grain-.5)*.022,1.);
}`;

/** The ribbon, its shade and its light. */
function ribbon(tone = ''): [number[], number[], number[]] {
  if (!/^#[\da-f]{6}$/i.test(tone)) return [[.93, .11, .18], [.42, 0, .09], [1, .53, .56]];
  const color = [1, 3, 5].map((at) => Number.parseInt(tone.slice(at, at + 2), 16) / 255);
  return [color, color.map((part) => part * .38), color.map((part) => part + (1 - part) * .48)];
}

let repaint = () => {};
watch(() => props.tone, () => repaint());
let stop = () => {};
onMounted(() => {
  const element = canvas.value;
  const gl = element?.getContext?.('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' }) as WebGLRenderingContext | null | undefined;
  if (!element || !gl) return;
  const program = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.bindAttribLocation(program, 0, 'p');
  gl.vertexAttribPointer(gl.getAttribLocation(program, 'p'), 2, gl.FLOAT, false, 0, 0);
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const [size, ribs, time] = [uniform('size'), uniform('ribs'), uniform('time')];
  const inks = ['red', 'deep', 'blush'].map(uniform);

  let frame = 0;
  let last = 0;
  let visible = true;
  const draw = (now: number) => {
    gl.viewport(0, 0, element.width, element.height);
    gl.uniform2f(size, element.width, element.height);
    gl.uniform1f(ribs, Math.max(5, Math.round(element.clientWidth / RIB)));
    gl.uniform1f(time, now / 1000);
    ribbon(props.tone).forEach((color, index) => gl.uniform3fv(inks[index], color));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    element.dataset.ready = 'true';
  };
  const tick = (now: number) => {
    frame = 0;
    if (!visible || document.hidden || wantsLessMotion()) return;
    // It drifts slowly: thirty frames a second are plenty and cost half the battery.
    if (now - last > 30) { last = now; draw(now); }
    frame = requestAnimationFrame(tick);
  };
  repaint = () => draw(last);
  const wake = () => { if (!frame) frame = requestAnimationFrame(tick); };
  const resize = new ResizeObserver(() => {
    const scale = Math.min(window.devicePixelRatio || 1, 1.5);
    element.width = Math.max(1, Math.round(element.clientWidth * scale));
    element.height = Math.max(1, Math.round(element.clientHeight * scale));
    draw(last);
    wake();
  });
  const seen = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; if (visible) wake(); });
  const lost = (event: Event) => { event.preventDefault(); delete element.dataset.ready; stop(); };
  resize.observe(element);
  seen.observe(element);
  document.addEventListener('visibilitychange', wake);
  element.addEventListener('webglcontextlost', lost);
  stop = () => {
    cancelAnimationFrame(frame);
    resize.disconnect();
    seen.disconnect();
    document.removeEventListener('visibilitychange', wake);
    element.removeEventListener('webglcontextlost', lost);
    stop = () => {};
  };
});
onBeforeUnmount(() => {
  const gl = canvas.value?.getContext?.('webgl') as WebGLRenderingContext | null | undefined;
  stop();
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
});
</script>

<template>
  <div class="ribbed-glass" aria-hidden="true" :style="tone ? { '--ribbon': tone } : undefined"><canvas ref="canvas" /></div>
</template>

<style scoped>
.ribbed-glass {
  position: absolute; z-index: -1; inset: 0; overflow: hidden;
  background:
    repeating-linear-gradient(90deg, rgb(255 255 255 / .1) 0 1px, transparent 1px 3.4rem, rgb(0 0 0 / .3) 4.6rem),
    linear-gradient(176deg, #0a0a0b 56%, #f7f1f1 65%, #0a0a0b 72%, var(--ribbon, #e81c2d) 81%, color-mix(in oklab, var(--ribbon, #e81c2d) 55%, white) 95%, color-mix(in oklab, var(--ribbon, #e81c2d) 40%, black));
}
canvas { display: block; width: 100%; height: 100%; opacity: 0; }
canvas[data-ready] { opacity: 1; }
:global(html[data-contrast="more"] .ribbed-glass) { opacity: .45; }
@media (forced-colors: active) { .ribbed-glass { display: none; } }
</style>
