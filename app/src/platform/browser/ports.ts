// The ports the simulated servers hold, so that a second server really finds its port busy.
interface Holder {
  pid: number;
  name: string;
  startedAt: number;
  end: () => void;
}

const held = new Map<number, Holder>();
let pid = 4100;

export function holdPort(port: number, name: string, end: () => void): void {
  held.set(port, { pid: ++pid, name, startedAt: Date.now(), end });
}

export function freePort(port: number): void {
  held.delete(port);
}

export const portHolder = (port: number): Holder | undefined => held.get(port);
