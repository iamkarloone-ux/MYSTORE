import fs from 'fs';

const code = fs.readFileSync('server.ts', 'utf8');
const lines = code.split('\n');
let inInjector = false;
for (let i = 0; i < lines.length; i++) {
  if (lines[i].includes('case "car_injector":')) {
    inInjector = true;
  }
  if (inInjector) {
    console.log(lines[i]);
    if (lines[i].includes('break;')) {
      break;
    }
  }
}
