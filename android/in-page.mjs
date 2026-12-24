// Runs one expression in the Two Pots page open in the emulator's Chrome. Fails unless it's true.
import process from 'node:process';

const tabs = await (await fetch('http://127.0.0.1:9222/json')).json();
const pages = tabs.filter((tab) => tab.type === 'page' && tab.url.includes('/two-pots/'));
console.log(pages.map((page) => page.url));
if (pages.length !== 1) throw new Error(`expected one open page, found ${pages.length}`);

const socket = new WebSocket(pages[0].webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.onopen = resolve;
  socket.onerror = reject;
});
const answer = new Promise((resolve) => (socket.onmessage = (event) => resolve(JSON.parse(event.data))));
socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: process.argv[2], returnByValue: true } }));
const { result } = await answer;
socket.close();
console.log(process.argv[2], '=>', result.result.value);
if (result.result.value !== true) process.exitCode = 1;
