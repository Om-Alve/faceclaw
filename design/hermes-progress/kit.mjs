// Drawing on the 640-wide lens: brightness is opacity, as the lens has one colour.
export const HI = 1, MID = 0.72, LOW = 0.48;
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
export const T = (x, y, s, z = 24, o = HI, a = "middle") => `<text x="${x}" y="${y}" font-size="${z}" text-anchor="${a}" opacity="${o}">${esc(s)}</text>`;
/** The eclipse, working: a dark disc in a wavy corona. */
export const working = (x, y, r) => { const ring = (amp, o, k) => { let d = ""; for (let i = 0; i <= 72; i++) { const g = i / 72 * 2 * Math.PI, R = r * (1 + amp * (0.5 + 0.5 * Math.sin(g * 3 + k) * Math.sin(g * 2 + 1))); d += `${i ? "L" : "M"}${(x + R * Math.cos(g)).toFixed(1)} ${(y + R * Math.sin(g)).toFixed(1)}`; } return `<path d="${d}Z" fill="currentColor" opacity="${o}"/>`; };
  return `<g class="rip">${ring(0.75, 0.22, 0)}${ring(0.45, 0.45, 0)}${ring(0.2, 1, 0)}</g><circle cx="${x}" cy="${y}" r="${r * 0.86}" fill="#000"/>`; };
export const done = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r * 1.12}" fill="currentColor"/>`;
/** Needs the wearer: a ring with a dot. */
export const asks = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="currentColor" stroke-width="2.5"/><circle cx="${x}" cy="${y}" r="${r * 0.36}" fill="currentColor"/>`;
export const failed = (x, y, r) => `<path d="M${x - r * .7} ${y - r * .7}L${x + r * .7} ${y + r * .7}M${x + r * .7} ${y - r * .7}L${x - r * .7} ${y + r * .7}" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>`;
const batt = (x, y) => [0, 1, 2, 3].map((i) => `<rect x="${x + (i % 2) * 40}" y="${y + (i >> 1) * 13}" width="26" height="9" fill="none" stroke="currentColor" opacity=".72"/><rect x="${x + 2 + (i % 2) * 40}" y="${y + 2 + (i >> 1) * 13}" width="${[18, 16, 11, 21][i]}" height="5" fill="currentColor" opacity=".72"/>`).join("");
/** The wake screen as it is today. */
export const glance = () => T(146, 88, "9:41", 57) + T(146, 128, "Fri 12 Jun", 23, MID) + T(494, 88, "68°", 57) + T(494, 128, "Partly cloudy", 23, MID) + batt(461, 150);
