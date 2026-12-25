export type Vector = [number, number, number];
const rad = Math.PI / 180;
export function vector(lat: number, lon: number): Vector {
  const cos = Math.cos(lat * rad);
  return [cos * Math.sin(lon * rad), Math.sin(lat * rad), cos * Math.cos(lon * rad)];
}

// Coarse silhouettes only determine dot brightness. City coordinates are independent.
const land = [
  [[-168,66],[-155,72],[-121,69],[-92,78],[-63,72],[-78,62],[-56,51],[-78,37],[-81,24],[-88,30],[-98,25],[-82,9],[-91,14],[-105,20],[-123,39],[-130,54],[-145,60],[-165,55]],
  [[-81,9],[-68,12],[-52,4],[-35,-6],[-43,-22],[-58,-36],[-68,-56],[-75,-45],[-70,-19],[-81,-5]],
  [[-74,79],[-40,84],[-19,78],[-25,66],[-45,59],[-56,70]],
  [[-17,15],[-10,33],[10,37],[33,31],[44,12],[51,11],[43,-3],[35,-22],[25,-35],[16,-34],[9,-4],[-7,5]],
  [[-10,36],[-9,44],[6,52],[21,57],[6,59],[25,71],[44,67],[75,73],[104,77],[140,72],[179,66],[163,59],[158,48],[143,56],[134,43],[128,34],[121,37],[121,23],[108,19],[105,9],[99,16],[103,2],[94,16],[89,22],[78,8],[68,24],[57,26],[54,17],[44,13],[35,31],[26,40],[13,45],[0,38]],
  [[112,-22],[115,-34],[130,-31],[140,-38],[153,-28],[145,-13],[137,-17],[132,-11],[122,-16]],
  [[95,6],[106,-6],[115,-8],[107,-8]],[[108,0],[117,7],[119,-4],[110,-4]],
  [[130,-3],[142,-2],[152,-11],[136,-7]],[[130,31],[139,38],[145,45],[143,36]],
  [[120,19],[126,9],[122,7]],[[166,-46],[178,-36],[174,-43]],[[44,-25],[50,-13],[49,-24]],
  [[-8,50],[-5,59],[2,51]],
];
function isLand(lat: number, lon: number) {
  return lat < -72 || land.some(poly => {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [a, b] = poly[i], [c, d] = poly[j];
      if ((b > lat) !== (d > lat) && lon < (c - a) * (lat - b) / (d - b) + a) inside = !inside;
    }
    return inside;
  });
}

export function geometry() {
  const dots: Vector[][] = [[], []];
  const grid: Vector[][] = [];
  const count = 8800;
  for (let i = 0; i < count; i++) {
    const lat = Math.asin(1 - (2 * i + 1) / count) / rad;
    const lon = i * 180 * (3 - Math.sqrt(5)) % 360 - 180;
    const terrain = isLand(lat, lon);
    if (terrain || i % 3 === 0) dots[+terrain].push(vector(lat, lon));
  }
  for (let lon = 0; lon < 360; lon += 30) grid.push(Array.from({ length: 61 }, (_, i) => vector(i * 3 - 90, lon)));
  for (let lat = -60; lat <= 60; lat += 30) grid.push(Array.from({ length: 121 }, (_, i) => vector(lat, i * 3)));
  return { dots, grid };
}

// Spherical interpolation, with an altitude profile peaking halfway to home.
export function arc(a: Vector, b: Vector): Vector[] {
  const angle = Math.acos(Math.max(-1, Math.min(1, a[0]*b[0] + a[1]*b[1] + a[2]*b[2])));
  if (Math.abs(Math.sin(angle)) < 1e-6) return [];
  return Array.from({ length: 42 }, (_, i) => {
    const t = i / 41;
    const height = 1 + Math.min(.19, angle * .35) * Math.sin(Math.PI * t);
    const from = Math.sin(angle * (1 - t)), to = Math.sin(angle * t);
    return a.map((v, j) => height * (from * v + to * b[j]) / Math.sin(angle)) as Vector;
  });
}
