import fs from 'node:fs';
import path from 'node:path';

const [scribblesDir, handcraftBundle, outputDir] = process.argv.slice(2);
fs.mkdirSync(outputDir, { recursive: true });

const scribbleNames = [
  'ShoppingBag', 'Bus', 'Coffee', 'House', 'Gamepad2', 'BookOpen', 'HeartPulse',
  'Gift', 'Wallet', 'ReceiptText', 'ChartPie', 'User', 'Plus', 'CalendarDays',
  'Tag', 'Settings', 'Download', 'Upload', 'RotateCcw', 'Trash2', 'ChevronRight', 'Pencil',
  'Briefcase', 'Repeat', 'Ellipsis',
];

const kebab = (name) => name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
for (const name of scribbleNames) {
  const source = fs.readFileSync(path.join(scribblesDir, `${name}.js`), 'utf8');
  const match = source.match(/"regular":\s*"([^"]+)"/);
  if (!match) throw new Error(`No regular path for ${name}`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><path d="${match[1]}" fill="#35241D"/></svg>\n`;
  fs.writeFileSync(path.join(outputDir, `${kebab(name)}.svg`), svg);
}

if (handcraftBundle && fs.existsSync(handcraftBundle)) {
  const handcraftSource = fs.readFileSync(handcraftBundle, 'utf8');
  for (const [title, fileName, color] of [
    ['Fun Underline', 'handcraft-underline.svg', '#FFCA28'],
    ['Heart Fun', 'handcraft-heart.svg', '#FF786B'],
    ['Star', 'handcraft-star.svg', '#FFCA28'],
  ]) {
    const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = handcraftSource.match(new RegExp(`title:"${escaped}"[\\s\\S]*?,b:'([^']+)'`));
    if (!match) throw new Error(`No Handcrafts asset for ${title}`);
    const svg = match[1].replaceAll('currentColor', color);
    fs.writeFileSync(path.join(outputDir, fileName), `${svg}\n`);
  }
}
