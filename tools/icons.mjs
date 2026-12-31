// Regenerate the local, single-file icon subset from lucide-static.
import {readFileSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
const names = `book-open circle-help upload download image-up image-plus plus arrow-down-to-line
sliders-horizontal rotate-ccw box layers-2 scan-face
fullscreen maximize minimize maximize-2 minimize-2 images grid-2x2 sparkles
aperture camera focus rotate-3d chevron-down chevron-right chevron-left check x
mouse-pointer-2 mouse move-3d move-horizontal octagon-alert circle-alert loader-circle
video film file-image panel-left-close picture-in-picture-2
lock-keyhole brain-circuit cpu network keyboard circle-check repeat
repeat-1 trash-2 audio-waveform scan scan-line circle-play link
copy external-link scan-eye orbit crosshair refresh-ccw flip-horizontal
flip-horizontal-2 zap file-down flask-conical layers-3 monitor-dot
chart-no-axes-column settings-2 axis-3d wand-sparkles blend info compass rotate-cw
hand share-2 panel-top images focus target refresh-cw shield-check`.split(/\s+/);
const library = {};
for (const name of new Set(names)) {
    try {
      const svg=readFileSync(resolve(process.argv[2]||'node_modules/lucide-static/icons',name+'.svg'),'utf8');
      library[name]=svg.slice(svg.indexOf('>',svg.indexOf('<svg'))+1,svg.indexOf('</svg>')).trim().replaceAll(/\s+/g,' ');
    } catch { console.warn('Skipped',name); }
}
Object.assign(library,{
  play:'<path fill="currentColor" stroke="none" d="M6 4.8c0-1.29 1.4-2.1 2.51-1.45l12 7.2a1.69 1.69 0 0 1 0 2.9l-12 7.2A1.67 1.67 0 0 1 6 19.2Z"/>',
  pause:'<rect x="5.5" y="4" width="4.8" height="16" rx="1.25" fill="currentColor" stroke="none"/><rect x="13.7" y="4" width="4.8" height="16" rx="1.25" fill="currentColor" stroke="none"/>',
  compare:'<path d="M12 2v20M8 5H4a1.5 1.5 0 0 0-1.5 1.5v11A1.5 1.5 0 0 0 4 19h4m8-14h4a1.5 1.5 0 0 1 1.5 1.5v11A1.5 1.5 0 0 1 20 19h-4"/><path fill="currentColor" stroke="none" d="M12 5h7.7l1.4 1.5v11L19.7 19H12Z" opacity=".25"/>',
  points:'<g stroke="none" fill="currentColor">'+ Array.from({length:25},(_,i)=>'<circle cx="'+(3+(i%5)*4.5)+'" cy="'+(3+Math.floor(i/5)*4.5)+'" r="'+(i%5===0||i%5===4||i<5||i>19?0.9:1.45)+'"/>').join('')+'</g>',
  depth:'<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M3 15.5c3.5-4 7.5-1 10-5 2-3 4-3 8-2M4 19c3.5-4.5 8-2 11-6 2-2.5 4-2 6-2M10 21c3-2 5-1 7-4 1-1.5 2-2 4-2"/>',
  stack:'<path d="m12 2 10 5.4L12 13 2 7.4 12 2ZM2 12l10 5.4L22 12M2 16.5 12 22l10-5.5"/>',
  'split-knob':'<path d="m7.5 8-4 4 4 4M16.5 8l4 4-4 4"/>',
  github:'<path fill="currentColor" stroke="none" d="M12 .7a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.55v-2.18c-3.21.7-3.88-1.37-3.88-1.37-.52-1.34-1.28-1.7-1.28-1.7-1.04-.72.08-.7.08-.7 1.16.08 1.77 1.2 1.77 1.2 1.03 1.77 2.7 1.26 3.36.97.11-.74.41-1.25.74-1.54-2.56-.3-5.25-1.28-5.25-5.69 0-1.26.45-2.29 1.19-3.1-.12-.3-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11.1 11.1 0 0 1 5.78 0c2.2-1.49 3.16-1.18 3.16-1.18.64 1.59.24 2.75.12 3.05.74.81 1.18 1.84 1.18 3.1 0 4.42-2.7 5.39-5.26 5.68.42.36.78 1.06.78 2.14v3.18c0 .3.21.66.79.55A11.5 11.5 0 0 0 12 .7Z"/>'
});
const code = `/* Lucide icons, see licenses/lucide.txt. Custom studio glyphs. */
const shapes = ${JSON.stringify(library,null,1)};
export function icon(name, size = 18) {
  return '<svg viewBox="0 0 24 24" width="'+size+'" height="'+size+'" aria-hidden="true" class="icon icon-'+name+'" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">'+shapes[name]+'</svg>';
}
export function icons(root = document) {
    root.querySelectorAll('[data-icon]').forEach(el => {
      el.innerHTML = icon(el.dataset.icon, Number(el.dataset.size) || 18);
    });
}
`;
writeFileSync(resolve(process.argv[3] || 'js/icons.js'),code);
