// Runs one expression in the Two Pots page open in the emulator's Chrome. Fails unless it's true within 40 seconds.
import process from 'node:process';
import { setTimeout as wait } from 'node:timers/promises';

const expression = process.argv[2];

async function run() {
  const tabs = await (await fetch('http://127.0.0.1:9222/json')).json();
  const pages = tabs.filter((tab) => tab.type === 'page' && tab.url.includes('/two-pots/'));
  if (pages.length !== 1) throw new Error(`expected one open page, found ${pages.length}`);

  const socket = new WebSocket(pages[0].webSocketDebuggerUrl);
  try {
    return await new Promise((resolve, reject) => {
      socket.onopen = () =>
        socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }));
      socket.onmessage = (event) => resolve(JSON.parse(event.data).result.result.value);
      socket.onerror = () => reject(new Error('Chrome closed the connection'));
      socket.onclose = socket.onerror;
    });
  } finally {
    socket.close();
  }
}

let answer;
const end = Date.now() + 40_000;
do {
  // A new emulator can take a while to start Chrome and load the page.
  answer = await Promise.race([run(), wait(5000, 'no answer')]).catch((error) => error.message);
  if (answer !== true) await wait(1000);
} while (answer !== true && Date.now() < end);
console.log(expression, '=>', answer);
process.exit(answer === true ? 0 : 1);
