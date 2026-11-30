/** Kleine, leesbare logs zodat je de flow in de terminal kunt volgen. */

const colors = {
  reset: "\x1b[0m",
  dim: "\x1b[2m",
  bold: "\x1b[1m",
  cyan: "\x1b[36m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  red: "\x1b[31m",
  magenta: "\x1b[35m",
  blue: "\x1b[34m",
};

function stamp(role: string, color: string, message: string): void {
  const time = new Date().toISOString().slice(11, 23);
  console.log(
    `${colors.dim}${time}${colors.reset} ${color}${colors.bold}[${role}]${colors.reset} ${message}`,
  );
}

export const log = {
  info: (msg: string) => stamp("demo", colors.blue, msg),
  koper: (msg: string) => stamp("koper", colors.cyan, msg),
  verkoper: (msg: string) => stamp("verkoper", colors.green, msg),
  beleid: (msg: string) => stamp("beleid", colors.yellow, msg),
  x402: (msg: string) => stamp("x402", colors.magenta, msg),
  mock: (msg: string) => stamp("MOCK-facilitator", colors.yellow, msg),
  ok: (msg: string) => stamp("ok", colors.green, msg),
  fout: (msg: string) => stamp("fout", colors.red, msg),
};
