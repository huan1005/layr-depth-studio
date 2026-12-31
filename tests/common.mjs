import { existsSync } from 'node:fs';
export const root = new URL(
  existsSync(new URL('../dist/index.html', import.meta.url)) ? '../dist/' : '../',
  import.meta.url,
);
export const modules = async (name) => import(new URL('js/' + name + '.js', root));
