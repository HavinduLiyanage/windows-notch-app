// A pretend media script for the tests: two songs, and it understands toggle, next and back.
const songs = [['Morning light', 'The Quiet Lamps'], ['A very long name of a song that does not fit in one line of the notch at all', 'Paper Boats, North Window']];
let at = 0, playing = true;
const cover = process.env.NOTCH_COVER ? require('node:fs').readFileSync(process.env.NOTCH_COVER).toString('base64') : '';
const say = () => console.log(JSON.stringify({ open: true, title: songs[at][0], artist: songs[at][1], playing, cover }));
say();
const hear = (w) => { if (w === 'toggle') playing = !playing; if (w === 'next' || w === 'back') at = (at + 1) % 2; say(); };
process.stdin.on('data', (d) => String(d).split('\n').map((w) => w.trim()).filter(Boolean).forEach(hear)).on('end', () => process.exit());
