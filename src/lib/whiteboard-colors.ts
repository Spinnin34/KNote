/** Twelve families, from the softest to the deepest shade. */
const FAMILIES: readonly (readonly [string, readonly [string, string, string, string, string]])[] = [
  ['Neutro', ['#ffffff', '#ced4da', '#868e96', '#495057', '#1e1e1e']],
  ['Rojo', ['#ffc9c9', '#ff8787', '#fa5252', '#e03131', '#8f1d1d']],
  ['Naranja', ['#ffd8a8', '#ffa94d', '#fd7e14', '#e8590c', '#a33a00']],
  ['Amarillo', ['#ffec99', '#ffd43b', '#fab005', '#f08c00', '#8a5200']],
  ['Lima', ['#d8f5a2', '#a9e34b', '#82c91e', '#66a80f', '#3f6600']],
  ['Verde', ['#b2f2bb', '#69db7c', '#40c057', '#2f9e44', '#1b6329']],
  ['Turquesa', ['#96f2d7', '#38d9a9', '#12b886', '#099268', '#065f46']],
  ['Cian', ['#99e9f2', '#3bc9db', '#15aabf', '#0c8599', '#07596a']],
  ['Azul', ['#a5d8ff', '#4dabf7', '#228be6', '#1971c2', '#0f4a80']],
  ['Añil', ['#bac8ff', '#748ffc', '#4c6ef5', '#3b5bdb', '#25388f']],
  ['Violeta', ['#d0bfff', '#9775fa', '#7950f2', '#6741d9', '#42259c']],
  ['Rosa', ['#fcc2d7', '#f783ac', '#e64980', '#c2255c', '#861a42']],
];
/** Row by row, as the grid shows them. */
export const BOARD_COLORS = [0, 1, 2, 3, 4].flatMap((shade) => FAMILIES.map(([name, shades]) => ({ name: `${name} ${shade + 1}`, color: shades[shade] })));

export const MAX_RECENT = 12;
export const isHex = (value: unknown): value is string => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);
export function addRecentColor(recent: readonly string[], color: string): string[] {
  if (!isHex(color) || BOARD_COLORS.some((entry) => entry.color === color)) return [...recent];
  return [color, ...recent.filter((entry) => entry !== color)].slice(0, MAX_RECENT);
}

type Channels = [number, number, number];
const read = (hex: string): Channels => [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16) / 255) as Channels;
const write = (channels: Channels): string => '#' + channels.map((channel) => Math.round(channel * 255).toString(16).padStart(2, '0')).join('');
const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** The dark canvas goes through `invert(93%) hue-rotate(180deg)`: this is what the eye gets. */
function throughFilter(channels: Channels): Channels {
  const [red, green, blue] = channels.map((channel) => .93 - .86 * channel);
  const light = 2 * (.213 * red + .715 * green + .072 * blue);
  return [clamp(light - red), clamp(light - green), clamp(light - blue)];
}
export const seenOnDark = (color: string): string => isHex(color) ? write(throughFilter(read(color))) : color;

function oklab(channels: Channels): Channels {
  const [red, green, blue] = channels.map((channel) => channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4);
  const long = Math.cbrt(.4122 * red + .5363 * green + .0515 * blue);
  const medium = Math.cbrt(.2119 * red + .6807 * green + .1074 * blue);
  const short = Math.cbrt(.0883 * red + .2817 * green + .63 * blue);
  return [.2105 * long + .7936 * medium - .0041 * short, 1.978 * long - 2.4286 * medium + .4506 * short, .0259 * long + .7828 * medium - .8087 * short];
}

/** The color to keep so that the dark canvas shows the wanted one, or the closest it is able to show. */
export function colorForDark(wanted: string): string {
  if (!isHex(wanted)) return wanted;
  const goal = oklab(read(wanted));
  let best: Channels = [0, 0, 0];
  let least = Infinity;
  const attempt = (channels: Channels) => {
    const [light, warm, cool] = oklab(throughFilter(channels));
    const vivid = (Math.hypot(warm, cool) - Math.hypot(goal[1], goal[2])) ** 2;
    const turned = (warm - goal[1]) ** 2 + (cool - goal[2]) ** 2 - vivid;
    // Its hue matters more than how bright or how vivid it is.
    const distance = .15 * (light - goal[0]) ** 2 + vivid + 4 * turned;
    if (distance < least) { least = distance; best = channels; }
  };
  for (let red = 0; red <= 10; red++) for (let green = 0; green <= 10; green++) for (let blue = 0; blue <= 10; blue++) attempt([red / 10, green / 10, blue / 10]);
  for (let step = .05; step > .001; step /= 2) {
    const [red, green, blue] = best;
    for (const x of [-step, 0, step]) for (const y of [-step, 0, step]) for (const z of [-step, 0, step]) attempt([clamp(red + x), clamp(green + y), clamp(blue + z)]);
  }
  return write(best);
}
