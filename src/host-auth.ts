import { spawn, type ChildProcess } from "node:child_process";

const OUTPUT_LIMIT = 8_000;
const SIGN_IN_TIMEOUT_MS = 10 * 60_000;

function cliEnv(): NodeJS.ProcessEnv {
  // Freehand is Python: without this its output is block-buffered on a pipe.
  return { ...process.env, PYTHONUNBUFFERED: "1", NO_COLOR: "1" };
}

function bounded(text: string): string {
  return text.length > OUTPUT_LIMIT ? `${text.slice(0, OUTPUT_LIMIT)}\n…` : text;
}

/** Runs one Freehand command to completion. `stdin`, when given, is written then closed. */
export function runFreehand(
  command: string,
  args: string[],
  options: { stdin?: string; timeoutMs?: number } = {},
): Promise<{ ok: boolean; output: string }> {
  return new Promise((resolve) => {
    let output = "";
    let child: ChildProcess;
    try {
      child = spawn(command, args, { env: cliEnv(), stdio: ["pipe", "pipe", "pipe"] });
    } catch (error) {
      resolve({ ok: false, output: String(error) });
      return;
    }
    const timer = setTimeout(() => child.kill("SIGTERM"), options.timeoutMs ?? 30_000);
    child.stdout?.on("data", (chunk) => (output += String(chunk)));
    child.stderr?.on("data", (chunk) => (output += String(chunk)));
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ ok: false, output: `Could not start ${command}: ${error.message}` });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ ok: code === 0, output: bounded(output.trim()) });
    });
    child.stdin?.end(options.stdin ?? "");
  });
}

let pendingSignIn: ChildProcess | null = null;

/**
 * Starts `freehand login chatgpt --no-browser` and returns its sign-in link.
 * The process keeps running until the browser callback arrives on the host, or it times out.
 */
export function startChatgptSignIn(
  command: string,
): Promise<{ url: string | null; output: string }> {
  pendingSignIn?.kill("SIGTERM");
  return new Promise((resolve) => {
    let output = "";
    let settled = false;
    const child = spawn(command, ["login", "chatgpt", "--no-browser"], {
      env: cliEnv(),
      stdio: ["ignore", "pipe", "pipe"],
    });
    pendingSignIn = child;
    const finish = (url: string | null) => {
      if (settled) return;
      settled = true;
      resolve({ url, output: bounded(output.trim()) });
    };
    const onData = (chunk: unknown) => {
      output += String(chunk);
      const match = /https:\/\/\S+/.exec(output);
      if (match) finish(match[0]);
    };
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    child.on("error", (error) => {
      output += `Could not start ${command}: ${error.message}`;
      finish(null);
    });
    child.on("close", () => {
      if (pendingSignIn === child) pendingSignIn = null;
      finish(null);
    });
    setTimeout(() => finish(null), 15_000).unref();
    setTimeout(() => child.kill("SIGTERM"), SIGN_IN_TIMEOUT_MS).unref();
  });
}

export function disposeSignIn(): void {
  pendingSignIn?.kill("SIGTERM");
  pendingSignIn = null;
}
