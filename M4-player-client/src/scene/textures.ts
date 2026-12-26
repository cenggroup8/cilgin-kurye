import * as THREE from "three";

export type TextureName =
  | "houseWall"
  | "aptWall"
  | "aptShop"
  | "glass"
  | "roofTile"
  | "roofFlat"
  | "grass"
  | "plaza"
  | "sidewalk"
  | "asphalt"
  | "door"
  | "metal"
  | "carton"
  | "crate";

const SIZE = 256;

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

type Paint = (g: CanvasRenderingContext2D, r: () => number) => void;

function rect(g: CanvasRenderingContext2D, color: string, x: number, y: number, w: number, h: number): void {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
}

function speckle(g: CanvasRenderingContext2D, r: () => number, colors: string[], count: number, size: number): void {
  for (let i = 0; i < count; i++) {
    g.fillStyle = colors[Math.floor(r() * colors.length)];
    g.fillRect(r() * SIZE, r() * SIZE, size, size);
  }
}

function pane(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, frame: string): void {
  rect(g, frame, x - 6, y - 6, w + 12, h + 12);
  rect(g, "#3d5d78", x, y, w, h);
  rect(g, "#577c9b", x, y, w, h * 0.45);
  g.fillStyle = "rgba(255,255,255,0.22)";
  g.beginPath();
  g.moveTo(x + w * 0.15, y + h);
  g.lineTo(x + w * 0.55, y);
  g.lineTo(x + w * 0.75, y);
  g.lineTo(x + w * 0.35, y + h);
  g.fill();
  rect(g, frame, x + w / 2 - 3, y, 6, h);
  rect(g, frame, x, y + h * 0.42, w, 5);
}

/** One side of a parcel: dark edges, so the boxes of a heap stand out from each other, the tape and the address label. */
function parcel(g: CanvasRenderingContext2D, edge: string, tape: string, fold: string): void {
  rect(g, edge, 0, 0, SIZE, 7);
  rect(g, edge, 0, SIZE - 7, SIZE, 7);
  rect(g, edge, 0, 0, 7, SIZE);
  rect(g, edge, SIZE - 7, 0, 7, SIZE);
  rect(g, tape, 108, 0, 40, SIZE);
  rect(g, fold, 108, 0, 3, SIZE);
  rect(g, fold, 145, 0, 3, SIZE);
  rect(g, "#fbfaf5", 158, 142, 78, 82);
  rect(g, "#3a3f47", 168, 154, 44, 7);
  rect(g, "#8a8f96", 168, 168, 58, 5);
  rect(g, "#8a8f96", 168, 178, 50, 5);
  for (let x = 168; x < 226; x += 8) rect(g, "#23262b", x, 192, 3 + (x % 3), 22);
}

const PAINTS: Record<TextureName, Paint> = {
  houseWall: (g, r) => {
    rect(g, "#f4f1ea", 0, 0, SIZE, SIZE);
    speckle(g, r, ["#ebe6dc", "#f9f7f2", "#e7e1d6"], 900, 2);
    pane(g, 78, 70, 100, 112, "#ffffff");
    rect(g, "#d9d2c4", 66, 186, 124, 10);
    rect(g, "#e2dccf", 0, 246, SIZE, 10);
  },
  aptWall: (g, r) => {
    rect(g, "#f3efe7", 0, 0, SIZE, SIZE);
    speckle(g, r, ["#ebe5da", "#f8f5ef"], 700, 2);
    pane(g, 40, 54, 176, 128, "#f7f7f5");
    rect(g, "#c9c4ba", 24, 192, 208, 14);
    g.fillStyle = "#8b9098";
    for (let x = 30; x < 230; x += 14) g.fillRect(x, 160, 4, 34);
    rect(g, "#8b9098", 24, 156, 208, 6);
    rect(g, "#ddd7cb", 0, 244, SIZE, 12);
  },
  aptShop: (g, r) => {
    rect(g, "#e9e4da", 0, 0, SIZE, SIZE);
    speckle(g, r, ["#dfd9cd", "#f1ede5"], 500, 2);
    rect(g, "#3c3f46", 12, 40, 232, 200);
    rect(g, "#4f7391", 22, 50, 212, 160);
    rect(g, "#6b8fae", 22, 50, 212, 60);
    g.fillStyle = "rgba(255,255,255,0.18)";
    g.fillRect(40, 50, 26, 160);
    g.fillRect(150, 50, 14, 160);
    rect(g, "#3c3f46", 124, 50, 8, 190);
    rect(g, "#2f3238", 12, 210, 232, 30);
  },
  glass: (g) => {
    rect(g, "#3f6987", 0, 0, SIZE, SIZE);
    rect(g, "#5d88a8", 0, 0, SIZE, 120);
    g.fillStyle = "rgba(255,255,255,0.14)";
    g.beginPath();
    g.moveTo(0, 200);
    g.lineTo(120, 0);
    g.lineTo(170, 0);
    g.lineTo(50, 200);
    g.fill();
    g.fillStyle = "#c9d3dc";
    g.fillRect(0, 0, SIZE, 8);
    g.fillRect(0, 0, 8, SIZE);
    g.fillRect(124, 0, 4, SIZE);
  },
  roofTile: (g) => {
    rect(g, "#ffffff", 0, 0, SIZE, SIZE);
    for (let row = 0; row < 8; row++) {
      const y = row * 32;
      const off = row % 2 ? 16 : 0;
      for (let x = -32 + off; x < SIZE + 32; x += 32) {
        g.fillStyle = "#d9d9d9";
        g.beginPath();
        g.ellipse(x + 16, y + 24, 15, 10, 0, 0, Math.PI);
        g.fill();
        rect(g, "#e9e9e9", x + 2, y, 28, 22);
      }
      rect(g, "#b8b8b8", 0, y + 30, SIZE, 2);
    }
  },
  roofFlat: (g, r) => {
    rect(g, "#a7abb1", 0, 0, SIZE, SIZE);
    speckle(g, r, ["#9a9ea5", "#b4b8be", "#8f949b", "#bfc2c7"], 2600, 2);
    rect(g, "#8d9198", 0, 0, SIZE, 4);
  },
  grass: (g, r) => {
    rect(g, "#86b85a", 0, 0, SIZE, SIZE);
    speckle(g, r, ["#7aad50", "#92c464", "#6fa247", "#9bcb6c"], 3200, 3);
  },
  plaza: (g, r) => {
    rect(g, "#d8d2c6", 0, 0, SIZE, SIZE);
    for (let y = 0; y < SIZE; y += 32) {
      for (let x = 0; x < SIZE; x += 64) {
        const off = (y / 32) % 2 ? 32 : 0;
        const shade = 200 + Math.floor(r() * 24);
        g.fillStyle = `rgb(${shade + 14},${shade + 8},${shade - 4})`;
        g.fillRect(x + off + 2, y + 2, 60, 28);
      }
    }
  },
  sidewalk: (g, r) => {
    rect(g, "#b9b4aa", 0, 0, SIZE, SIZE);
    for (let y = 0; y < SIZE; y += 64) {
      for (let x = 0; x < SIZE; x += 64) {
        const shade = 196 + Math.floor(r() * 18);
        g.fillStyle = `rgb(${shade},${shade - 4},${shade - 12})`;
        g.fillRect(x + 2, y + 2, 60, 60);
      }
    }
  },
  asphalt: (g, r) => {
    rect(g, "#43474e", 0, 0, SIZE, SIZE);
    speckle(g, r, ["#3c4047", "#4a4e55", "#383b41", "#50545b"], 4200, 2);
  },
  door: (g) => {
    rect(g, "#7a4b2e", 0, 0, SIZE, SIZE);
    rect(g, "#5d3820", 0, 0, SIZE, 12);
    rect(g, "#5d3820", 0, 0, 12, SIZE);
    rect(g, "#5d3820", SIZE - 12, 0, 12, SIZE);
    rect(g, "#8b5a39", 40, 30, 176, 80);
    rect(g, "#8b5a39", 40, 136, 176, 90);
    rect(g, "#9fc1d6", 70, 46, 116, 48);
    rect(g, "#e1c16e", 196, 128, 14, 14);
  },
  metal: (g, r) => {
    rect(g, "#eeeeee", 0, 0, SIZE, SIZE);
    for (let x = 0; x < SIZE; x += 32) rect(g, "#d6d6d6", x, 0, 6, SIZE);
    speckle(g, r, ["#e4e4e4", "#f6f6f6"], 600, 2);
  },
  carton: (g, r) => {
    rect(g, "#dcaa6e", 0, 0, SIZE, SIZE);
    speckle(g, r, ["#d3a064", "#e4b57c", "#cf9b5f"], 900, 3);
    parcel(g, "#ab7946", "#f1dcb4", "#dfc595");
  },
  crate: (g) => {
    rect(g, "#f2f2f2", 0, 0, SIZE, SIZE);
    parcel(g, "#b4b4b4", "#ffffff", "#d2d2d2");
  },
};

function paint(name: TextureName): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = SIZE;
  canvas.height = SIZE;
  const g = canvas.getContext("2d", { willReadFrequently: true })!;
  PAINTS[name](g, rng(name.length * 7919 + name.charCodeAt(0)));
  return canvas;
}

const cache = new Map<TextureName, THREE.Texture | null>();

export function texture(name: TextureName): THREE.Texture | null {
  if (cache.has(name)) return cache.get(name)!;
  if (typeof document === "undefined") {
    cache.set(name, null);
    return null;
  }
  const t = new THREE.CanvasTexture(paint(name));
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  cache.set(name, t);
  return t;
}

/**
 * The surfaces of the city, in the order of the layers of the texture array. `plain` is white: only the vertex colour.
 * `paint` is the same and glows a little, so a white fence stays white on its side without sun.
 */
export const SKINS = ["plain", "paint", "houseWall", "aptWall", "aptShop", "glass", "roofTile", "roofFlat", "grass", "plaza", "sidewalk", "door", "metal", "carton", "crate"] as const;
export type Skin = (typeof SKINS)[number];

function skinArray(): THREE.DataArrayTexture {
  const bytes = SIZE * SIZE * 4;
  const data = new Uint8Array(bytes * SKINS.length);
  SKINS.forEach((skin, layer) => {
    if (skin === "plain" || skin === "paint") {
      data.fill(255, layer * bytes, (layer + 1) * bytes);
      return;
    }
    const image = paint(skin).getContext("2d")!.getImageData(0, 0, SIZE, SIZE).data;
    // The first row of a canvas is the top, the first row of a texture is the bottom.
    for (let y = 0; y < SIZE; y++) data.set(image.subarray(y * SIZE * 4, (y + 1) * SIZE * 4), layer * bytes + (SIZE - 1 - y) * SIZE * 4);
  });
  const t = new THREE.DataArrayTexture(data, SIZE, SIZE, SKINS.length);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/**
 * One material for the whole city. Every surface is a layer of one texture array (the `layer` attribute picks it),
 * so a part of the city with its houses, trees, lamps and lawn is ONE draw call and not one for each surface.
 */
export function cityMaterial(): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  if (typeof document === "undefined") return material;
  const skins = { value: skinArray() };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.skins = skins;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float layer;\nvarying vec3 vSkin;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\nvSkin = vec3(uv, layer * 255.0);");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform sampler2DArray skins;\nvarying vec3 vSkin;")
      .replace("#include <map_fragment>", "diffuseColor.rgb *= texture(skins, vec3(vSkin.xy, floor(vSkin.z + 0.5))).rgb;")
      .replace("#include <emissivemap_fragment>", `if (floor(vSkin.z + 0.5) == ${SKINS.indexOf("paint")}.0) totalEmissiveRadiance += diffuseColor.rgb * 0.42;`);
  };
  return material;
}

function softCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return [canvas, canvas.getContext("2d")!];
}

/** A soft dark spot with a full middle, for the shadow under a motorcycle or a car. */
export function spotTexture(): THREE.Texture | null {
  if (typeof document === "undefined") return null;
  const [canvas, g] = softCanvas(64, 64);
  const shade = g.createRadialGradient(32, 32, 4, 32, 32, 32);
  shade.addColorStop(0, "rgba(255,255,255,1)");
  shade.addColorStop(0.45, "rgba(255,255,255,0.86)");
  shade.addColorStop(0.75, "rgba(255,255,255,0.34)");
  shade.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = shade;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * The shape of a puddle in the alpha: 1 in the middle, falling softly over the edge. The picture is small and
 * soft on purpose; the shader cuts the water and its wet edge out of it, so they are sharp at every distance.
 */
export function puddleTexture(): THREE.Texture | null {
  if (typeof document === "undefined") return null;
  const W = 256;
  const H = 64;
  const [canvas, g] = softCanvas(W, H);
  const blob = (x: number, y: number, rx: number, ry: number, turn = 0) => {
    const steps = 14;
    for (let k = steps; k > 0; k--) {
      const grow = 0.74 + (0.52 * k) / steps;
      g.globalAlpha = 2.6 / steps;
      g.beginPath();
      g.ellipse(x, y, rx * grow, ry * grow, turn, 0, Math.PI * 2);
      g.fill();
    }
  };
  g.fillStyle = "#ffffff";
  // Overlapping pools along the road. Together they fill the box, because the road is slippery in all of it.
  blob(40, 31, 31, 21, 0.12);
  blob(82, 34, 40, 23, -0.06);
  blob(128, 30, 42, 24, 0.05);
  blob(172, 33, 40, 23.5, -0.05);
  blob(214, 31, 32, 21, 0.1);
  blob(62, 17, 20, 9, -0.2);
  blob(108, 49, 24, 9, 0.1);
  blob(150, 14, 24, 8, 0.08);
  blob(196, 49, 24, 9, -0.12);
  blob(12, 42, 5, 4);
  blob(246, 19, 5, 4);
  const t = new THREE.CanvasTexture(canvas);
  t.anisotropy = 4;
  return t;
}

/** Metres of fence in one picture of it. */
export const FENCE_PICTURE_M = 4;

/** The white picket fence between two posts. A picture on two triangles instead of eighty: from a motorcycle it looks the same. */
export function fenceTexture(): THREE.Texture | null {
  if (typeof document === "undefined") return null;
  const W = 512;
  const H = 128;
  const [canvas, g] = softCanvas(W, H);
  // See-through white, so the soft edges do not get dark.
  g.fillStyle = "rgba(255,255,255,0.004)";
  g.fillRect(0, 0, W, H);
  const rail = (y: number) => {
    g.fillStyle = "#dcdcd4";
    g.fillRect(0, y, W, 13);
    g.fillStyle = "#c4c5be";
    g.fillRect(0, y + 10, W, 3);
  };
  rail(44);
  rail(92);
  const pickets = 10;
  const step = W / pickets;
  const w = step * 0.5;
  for (let i = 0; i < pickets; i++) {
    const x = i * step + (step - w) / 2;
    g.fillStyle = "#fdfdfa";
    g.beginPath();
    g.moveTo(x, H);
    g.lineTo(x, 22);
    g.lineTo(x + w / 2, 4);
    g.lineTo(x + w, 22);
    g.lineTo(x + w, H);
    g.fill();
    // Its thickness.
    g.fillStyle = "#cfd0c9";
    g.fillRect(x + w - 4, 22, 4, H - 22);
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
