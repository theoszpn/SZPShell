// Numbered lines, slowly: node tick.mjs <count> <milliseconds>. Every line must arrive once, in order.
const [count = "20", every = "100"] = process.argv.slice(2);
let n = 0;
const timer = setInterval(() => {
  console.log(`tick-${++n}-of-${count}`);
  if (n < Number(count)) return;
  clearInterval(timer);
  console.log("TICK DONE");
}, Number(every));
