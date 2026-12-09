import { readFileSync } from 'fs';

const xml = readFileSync(process.argv[2] || 'tests/integration/ui-dump.xml', 'utf8');
const re = /text="([^"]*)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g;
let m;
while ((m = re.exec(xml))) {
  const text = m[1];
  if (!text.trim()) continue;
  const cx = Math.round((Number(m[2]) + Number(m[4])) / 2);
  const cy = Math.round((Number(m[3]) + Number(m[5])) / 2);
  console.log(JSON.stringify({ text, cx, cy }));
}