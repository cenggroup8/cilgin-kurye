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
  | "tiles"
  | "bag"
  | "pizzaStack"
  | "pizzaBox"
  | "greens"
  | "stove"
  | "burger"
  | "pizza"
  | "durum"
  | "menu"
  | "service"
  | "fridge"
  | "fire"
  | "table"
  | "cloth"
  | "awning"
  | "thermal";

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

function disc(g: CanvasRenderingContext2D, color: string, x: number, y: number, rx: number, ry = rx, from = 0, to = Math.PI * 2): void {
  g.fillStyle = color;
  g.beginPath();
  g.ellipse(x, y, rx, ry, 0, from, to);
  g.fill();
}

function pizza(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  disc(g, "#c98236", x, y, r);
  disc(g, "#e2a34c", x, y, r * 0.95);
  disc(g, "#c8371f", x, y, r * 0.84);
  disc(g, "#ffd35c", x, y, r * 0.79);
  for (let k = 0; k < 11; k++) {
    const a = k * 2.4;
    const d = r * 0.21 * Math.sqrt(k + 0.4);
    disc(g, "#a92a1c", x + Math.cos(a) * d, y + Math.sin(a) * d, r * 0.115);
    disc(g, "#d3472f", x + Math.cos(a) * d, y + Math.sin(a) * d, r * 0.09);
    disc(g, "#4f9a3a", x + Math.cos(a + 1.1) * d * 1.05, y + Math.sin(a + 1.1) * d * 1.05, r * 0.045);
  }
  g.strokeStyle = "rgba(140,70,20,0.55)";
  g.lineWidth = 3;
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 4 + 0.2;
    g.beginPath();
    g.moveTo(x - Math.cos(a) * r, y - Math.sin(a) * r);
    g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    g.stroke();
  }
}

function checks(g: CanvasRenderingContext2D, step: number): void {
  rect(g, "#fff8ec", 0, 0, SIZE, SIZE);
  for (let y = 0; y < SIZE; y += step) for (let x = 0; x < SIZE; x += step) {
    const n = ((x / step) % 2) + ((y / step) % 2);
    if (n < 2) rect(g, n ? "#ea9a8c" : "#d23a24", x, y, step, step);
  }
}

/** The frame of a menu board. */
function board(g: CanvasRenderingContext2D, color: string): void {
  rect(g, "#2a2624", 0, 0, SIZE, SIZE);
  rect(g, color, 10, 10, SIZE - 20, SIZE - 20);
  disc(g, "rgba(255,255,255,0.22)", 128, 128, 108);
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
  tiles: (g, r) => {
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        rect(g, "#a89c88", x * 64, y * 64, 64, 64);
        rect(g, (x + y) % 2 ? "#eee6d6" : "#d2b896", x * 64 + 1, y * 64 + 1, 62, 62);
      }
    }
    speckle(g, r, ["rgba(90,70,40,0.10)", "rgba(255,255,255,0.18)"], 500, 3);
  },
  bag: (g) => {
    rect(g, "#f0cf9c", 0, 0, SIZE, SIZE);
    rect(g, "#dcb67e", 0, 0, 10, SIZE);
    rect(g, "#dcb67e", SIZE - 10, 0, 10, SIZE);
    rect(g, "#d2aa70", 0, 34, SIZE, 5);
    // The receipt that is stapled to the folded top.
    rect(g, "#ffffff", 150, 14, 62, 74);
    for (let y = 28; y < 80; y += 11) rect(g, "#9a9a9a", 160, y, 42, 4);
    // Fork and knife.
    disc(g, "#c8371f", 128, 162, 66);
    for (const x of [90, 100, 110]) rect(g, "#fff6e6", x, 118, 5, 34);
    rect(g, "#fff6e6", 90, 146, 25, 10);
    rect(g, "#fff6e6", 98, 150, 9, 58);
    disc(g, "#fff6e6", 150, 146, 12, 30);
    rect(g, "#fff6e6", 146, 150, 9, 58);
  },
  pizzaStack: (g) => {
    for (let k = 0; k < 4; k++) {
      rect(g, "#f6efe2", 0, k * 64, SIZE, 64);
      rect(g, "#c8371f", 0, k * 64 + 24, SIZE, 18);
      rect(g, "#a3937c", 0, k * 64 + 58, SIZE, 6);
    }
  },
  pizzaBox: (g) => {
    rect(g, "#f6efe2", 0, 0, SIZE, SIZE);
    rect(g, "#c8371f", 8, 8, SIZE - 16, SIZE - 16);
    rect(g, "#f6efe2", 18, 18, SIZE - 36, SIZE - 36);
    pizza(g, 128, 128, 92);
  },
  greens: (g, r) => {
    rect(g, "#6b4423", 0, 0, SIZE, SIZE);
    for (let y = 26; y < SIZE; y += 40) {
      for (let x = 26; x < SIZE; x += 40) {
        const red = x < 128;
        disc(g, red ? "#a82a1a" : "#3f7f2c", x + r() * 6, y + r() * 6, 24);
        disc(g, red ? "#e0452c" : "#6bb83e", x + r() * 6 - 3, y + r() * 6 - 3, 18);
        disc(g, red ? "#f58a70" : "#a5dc72", x - 5, y - 5, 5);
      }
    }
  },
  stove: (g) => {
    rect(g, "#d5dade", 0, 0, SIZE, SIZE);
    rect(g, "#aab1b7", 0, 0, 5, SIZE);
    rect(g, "#aab1b7", SIZE - 5, 0, 5, SIZE);
    rect(g, "#8b9298", 0, 58, SIZE, 5);
    for (let x = 40; x < SIZE; x += 44) disc(g, "#33373c", x, 32, 13);
    rect(g, "#8b9298", 34, 78, 188, 10);
    rect(g, "#2d2a2a", 28, 102, 200, 112);
    rect(g, "#f08a2c", 38, 112, 180, 92);
    rect(g, "#ffc057", 38, 112, 180, 34);
    rect(g, "#5a3018", 38, 168, 180, 6);
    for (const x of [78, 128, 178]) disc(g, "#8c4a20", x, 168, 20, 15, Math.PI, Math.PI * 2);
  },
  burger: (g) => {
    board(g, "#f7b52c");
    disc(g, "#d88a35", 128, 112, 86, 66, Math.PI, Math.PI * 2);
    disc(g, "#eeae5a", 122, 104, 66, 44, Math.PI, Math.PI * 2);
    for (const [x, y] of [[92, 76], [118, 62], [148, 66], [170, 84], [130, 86]]) disc(g, "#fff1cf", x!, y!, 6, 4);
    for (let x = 46; x < 212; x += 24) disc(g, "#5fae3a", x + 10, 122, 17, 13);
    rect(g, "#d93a26", 48, 126, 160, 12);
    rect(g, "#6d3a1d", 42, 138, 172, 28);
    g.fillStyle = "#ffd23f";
    g.beginPath();
    g.moveTo(44, 136);
    g.lineTo(212, 136);
    g.lineTo(170, 158);
    g.lineTo(128, 138);
    g.lineTo(86, 158);
    g.fill();
    rect(g, "#d88a35", 46, 168, 164, 18);
    disc(g, "#d88a35", 128, 184, 82, 20, 0, Math.PI);
  },
  pizza: (g) => {
    board(g, "#c8371f");
    pizza(g, 128, 128, 96);
  },
  durum: (g) => {
    board(g, "#3f9a4a");
    g.save();
    g.translate(128, 128);
    g.rotate(0.5);
    for (const [x, c] of [[-26, "#5fae3a"], [-8, "#7c4221"], [10, "#d93a26"], [26, "#7c4221"]] as const) disc(g, c, x, -84, 17, 20);
    rect(g, "#f0d09a", -42, -82, 84, 104);
    for (const y of [-66, -42, -18]) rect(g, "#b98748", -34, y, 68, 6);
    rect(g, "#fbfaf5", -46, 0, 92, 96);
    rect(g, "#d93a26", -46, 18, 92, 12);
    rect(g, "#d93a26", -46, 62, 92, 12);
    g.restore();
  },
  menu: (g) => {
    board(g, "#2f8fd0");
    // Fries.
    for (let k = 0; k < 7; k++) rect(g, k % 2 ? "#ffd458" : "#f3b52f", 34 + k * 13, 66 + ((k * 37) % 28), 11, 90);
    rect(g, "#c8371f", 28, 134, 104, 82);
    disc(g, "#ffd458", 80, 176, 22);
    // A cup with a straw.
    rect(g, "#ffffff", 186, 30, 9, 60);
    rect(g, "#f4f4f4", 146, 82, 82, 16);
    g.fillStyle = "#e0452c";
    g.beginPath();
    g.moveTo(150, 98);
    g.lineTo(224, 98);
    g.lineTo(214, 216);
    g.lineTo(160, 216);
    g.fill();
    rect(g, "#ffffff", 156, 140, 62, 26);
  },
  service: (g) => {
    rect(g, "#c8371f", 0, 0, SIZE, SIZE);
    rect(g, "#fff3d6", 3, 14, SIZE - 6, SIZE - 28);
    g.save();
    g.scale(1, 4); // the sign is four times as wide as high
    g.fillStyle = "#b52c17";
    g.font = "900 34px system-ui, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("PAKET SERVİS", 128, 33, 236);
    g.restore();
  },
  fridge: (g) => {
    rect(g, "#33393f", 0, 0, SIZE, SIZE);
    rect(g, "#dff3fb", 16, 40, 224, 200);
    rect(g, "#c8371f", 16, 8, 224, 26);
    const drinks = ["#d93a26", "#f2952b", "#3f9a4a", "#2f8fd0", "#f7d23c"];
    for (let row = 0; row < 4; row++) {
      for (let k = 0; k < 9; k++) {
        const c = drinks[(row * 2 + Math.floor(k / 2)) % drinks.length]!;
        rect(g, c, 22 + k * 24, 54 + row * 50, 17, 32);
        rect(g, c, 27 + k * 24, 46 + row * 50, 7, 9);
        rect(g, "#ffffff", 22 + k * 24, 64 + row * 50, 17, 9);
      }
      rect(g, "#8b9298", 16, 86 + row * 50, 224, 4);
    }
    rect(g, "#33393f", 124, 40, 8, 200);
  },
  // A laid table from above: a checked cloth, a pizza, two plates and two drinks.
  table: (g) => {
    checks(g, 32);
    pizza(g, 128, 128, 58);
    for (const [x, y] of [[54, 60], [202, 196]] as const) {
      disc(g, "#b9b4aa", x + 2, y + 3, 38);
      disc(g, "#ffffff", x, y, 37);
      disc(g, "#e4e0d8", x, y, 27);
      disc(g, "#d88a35", x, y, 20);
      disc(g, "#eeae5a", x - 3, y - 3, 13);
      disc(g, "#5fae3a", x + 17, y + 13, 8);
    }
    for (const [x, y] of [[200, 58], [56, 200]] as const) {
      disc(g, "#ffffff", x, y, 19);
      disc(g, "#8c2417", x, y, 14);
      rect(g, "#ffffff", x - 2, y - 16, 5, 18);
    }
  },
  cloth: (g) => {
    checks(g, 32);
    rect(g, "#c8371f", 0, SIZE - 14, SIZE, 14);
  },
  awning: (g) => {
    for (let x = 0; x < SIZE; x += 32) rect(g, (x / 32) % 2 ? "#fff6e6" : "#d23a24", x, 0, 32, SIZE);
    rect(g, "rgba(0,0,0,0.16)", 0, SIZE - 40, SIZE, 6);
  },
  // The bag that keeps the food warm; the colour of the team comes from the vertex colour.
  thermal: (g) => {
    rect(g, "#ffffff", 0, 0, SIZE, SIZE);
    rect(g, "#c4c4c4", 0, 0, SIZE, 10);
    rect(g, "#c4c4c4", 0, 0, 8, SIZE);
    rect(g, "#c4c4c4", SIZE - 8, 0, 8, SIZE);
    rect(g, "#6a6a6a", 0, 50, SIZE, 7);
    rect(g, "#dcdcdc", 0, 206, SIZE, 14);
    disc(g, "#8a8a8a", 128, 132, 52);
    disc(g, "#ffffff", 128, 132, 44);
    for (const x of [106, 114, 122]) rect(g, "#6a6a6a", x, 100, 4, 24);
    rect(g, "#6a6a6a", 106, 120, 20, 7);
    rect(g, "#6a6a6a", 112, 122, 7, 42);
    disc(g, "#6a6a6a", 146, 120, 9, 21);
    rect(g, "#6a6a6a", 143, 122, 7, 42);
  },
  fire: (g) => {
    rect(g, "#8f4a34", 0, 0, SIZE, SIZE);
    for (let y = 0; y < SIZE; y += 24) {
      for (let x = (y / 24) % 2 ? -24 : 0; x < SIZE; x += 48) rect(g, (x + y) % 5 ? "#b8634a" : "#a85540", x + 2, y + 2, 44, 20);
    }
    disc(g, "#e8dcc6", 128, 176, 92, 112, Math.PI, Math.PI * 2);
    rect(g, "#e8dcc6", 36, 174, 184, 34);
    disc(g, "#2a1410", 128, 176, 74, 92, Math.PI, Math.PI * 2);
    rect(g, "#2a1410", 54, 174, 148, 24);
    disc(g, "#e8501c", 128, 198, 70, 72, Math.PI, Math.PI * 2);
    for (const [x, h] of [[84, 66], [112, 96], [142, 84], [170, 62]]) disc(g, "#ff9a26", x!, 198, 18, h!, Math.PI, Math.PI * 2);
    for (const [x, h] of [[92, 38], [120, 58], [150, 46]]) disc(g, "#ffe06a", x!, 198, 12, h!, Math.PI, Math.PI * 2);
    rect(g, "#d9ccb4", 24, 198, 208, 16);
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
 * `paint` is the same and glows a little, so a white fence stays white on its side without sun. Everything from
 * `bag` on (the food and the lit signs) glows in the same way, because it is dark under the roof of a depot.
 */
export const SKINS = ["plain", "paint", "houseWall", "aptWall", "aptShop", "glass", "roofTile", "roofFlat", "grass", "plaza", "sidewalk", "door", "metal", "tiles", "bag", "pizzaStack", "pizzaBox", "greens", "stove", "burger", "pizza", "durum", "menu", "service", "fridge", "fire", "table", "cloth", "awning", "thermal"] as const;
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
      .replace("#include <emissivemap_fragment>", `if (floor(vSkin.z + 0.5) == ${SKINS.indexOf("paint")}.0 || vSkin.z > ${SKINS.indexOf("bag")}.0 - 0.5) totalEmissiveRadiance += diffuseColor.rgb * 0.42;`);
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
