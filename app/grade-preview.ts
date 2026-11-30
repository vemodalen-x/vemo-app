import type {Adjust, Recipe} from './film';
import {grade, lookTexture, preparePhotoGrade, previewGridSize} from './pixels';

const vertexSource = `#version 300 es
out vec2 uv;
void main() {
  vec2 point = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  uv = vec2(point.x, 1.0 - point.y);
  gl_Position = vec4(point * 2.0 - 1.0, 0.0, 1.0);
}`;
const fragmentSource = `#version 300 es
precision highp float;
precision highp sampler3D;
uniform sampler2D photo;
uniform sampler3D lut;
uniform float strength;
uniform float exposure;
uniform float warmth;
in vec2 uv;
out vec4 outputColor;
void main() {
  vec3 original = texture(photo, uv).rgb;
  vec3 mapped = texture(lut, (original * ${previewGridSize - 1}.0 + .5) / ${previewGridSize}.0).rgb;
  vec3 adjusted = mix(original, mapped, strength) + vec3(warmth, 0.0, -warmth);
  outputColor = vec4(clamp(adjusted * exposure, 0.0, 1.0), 1.0);
}`;

type PreviewSource = HTMLCanvasElement | HTMLVideoElement;
type PreviewOptions = {edge: number; cpuEdge: number; video?: boolean; bankReady?: boolean | null};

function sizeCanvas(canvas: HTMLCanvasElement, width: number, height: number, edge: number) {
  const scale = Math.min(1, edge / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const changed = canvas.width !== w || canvas.height !== h;
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  return changed;
}

function createGpuPreview(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2', {alpha:false, antialias:false, depth:false, stencil:false, failIfMajorPerformanceCaveat:true});
  if (!gl) return null;
  const program = gl.createProgram();
  const photo = gl.createTexture();
  const lut = gl.createTexture();
  const vertex = gl.createShader(gl.VERTEX_SHADER);
  const fragment = gl.createShader(gl.FRAGMENT_SHADER);
  const dispose = () => {
    gl.deleteTexture(photo);
    gl.deleteTexture(lut);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    gl.deleteProgram(program);
  };
  try {
    if (!program || !photo || !lut || !vertex || !fragment) throw new Error('无法初始化预览。');
    gl.shaderSource(vertex, vertexSource);
    gl.shaderSource(fragment, fragmentSource);
    gl.compileShader(vertex);
    gl.compileShader(fragment);
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('无法初始化预览着色器。');
    gl.useProgram(program);
    gl.uniform1i(gl.getUniformLocation(program, 'photo'), 0);
    gl.uniform1i(gl.getUniformLocation(program, 'lut'), 1);
    const strength = gl.getUniformLocation(program, 'strength');
    const exposure = gl.getUniformLocation(program, 'exposure');
    const warmth = gl.getUniformLocation(program, 'warmth');
    const bind = (unit: number, target: number, texture: WebGLTexture) => {
      gl.activeTexture(unit);
      gl.bindTexture(target, texture);
      gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    };
    bind(gl.TEXTURE0, gl.TEXTURE_2D, photo);
    bind(gl.TEXTURE1, gl.TEXTURE_3D, lut);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
    let lastPhoto: PreviewSource | undefined;
    let lastRecipe: Recipe | undefined;
    let lastBank: PreviewOptions['bankReady'];
    let textureWidth = 0;
    let textureHeight = 0;
    return {
      dispose,
      lost: () => gl.isContextLost(),
      draw(image: PreviewSource, width: number, height: number, recipe: Recipe, adjustment: Adjust, options: PreviewOptions) {
        sizeCanvas(canvas, width, height, options.edge);
        gl.viewport(0, 0, canvas.width, canvas.height);
        if (image !== lastPhoto || options.video) {
          gl.activeTexture(gl.TEXTURE0);
          if (options.video && textureWidth === width && textureHeight === height) {
            gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, image);
          } else {
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
            textureWidth = width;
            textureHeight = height;
          }
          lastPhoto = image;
        }
        if (lastRecipe !== recipe || lastBank !== options.bankReady) {
          gl.activeTexture(gl.TEXTURE1);
          gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB16F, previewGridSize, previewGridSize, previewGridSize, 0,
            gl.RGB, gl.FLOAT, lookTexture(recipe));
          if (gl.getError() !== gl.NO_ERROR) throw new Error('当前设备无法加载预览纹理。');
          lastRecipe = recipe;
          lastBank = options.bankReady;
        }
        gl.uniform1f(strength, adjustment.strength / 100);
        gl.uniform1f(exposure, 2 ** adjustment.exposure);
        gl.uniform1f(warmth, adjustment.temp * .18 / 255);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      },
    };
  } catch {
    dispose();
    return null;
  }
}

export function createGradePreview(canvas: HTMLCanvasElement, fallback: HTMLCanvasElement, onContextLost?: () => void) {
  let gpu: ReturnType<typeof createGpuPreview> | undefined;
  let cached: {image: PreviewSource; recipe: Recipe; bankReady: PreviewOptions['bankReady']; adjust: ReturnType<typeof preparePhotoGrade>} | undefined;
  const lose = () => {gpu?.dispose(); gpu = null; canvas.hidden = true; onContextLost?.();};
  canvas.addEventListener('webglcontextlost', lose);
  return {
    draw(image: PreviewSource, width: number, height: number, recipe: Recipe, adjustment: Adjust, options: PreviewOptions) {
      if (gpu === undefined) gpu = createGpuPreview(canvas);
      if (gpu && !gpu.lost()) {
        try {
          gpu.draw(image, width, height, recipe, adjustment, options);
          canvas.hidden = false;
          fallback.hidden = true;
          return 'gpu' as const;
        } catch {
          gpu.dispose();
          gpu = null;
        }
      }
      const dimensionsChanged = sizeCanvas(fallback, width, height, options.cpuEdge);
      const ctx = fallback.getContext('2d', {willReadFrequently:true});
      if (!ctx) return 'unavailable' as const;
      const w=fallback.width, h=fallback.height;
      if (options.video) {
        ctx.drawImage(image, 0, 0, w, h);
        grade(fallback, fallback, recipe, adjustment);
      } else {
        if (dimensionsChanged || cached?.image !== image || cached.recipe !== recipe || cached.bankReady !== options.bankReady) {
          ctx.drawImage(image, 0, 0, w, h);
          cached = {image, recipe, bankReady: options.bankReady,
            adjust: preparePhotoGrade(ctx.getImageData(0, 0, w, h), ctx.createImageData(w, h), recipe)};
        }
        ctx.putImageData(cached.adjust(adjustment), 0, 0);
      }
      canvas.hidden = true;
      fallback.hidden = false;
      return 'cpu' as const;
    },
    dispose() {
      canvas.removeEventListener('webglcontextlost', lose);
      gpu?.dispose();
    },
  };
}
