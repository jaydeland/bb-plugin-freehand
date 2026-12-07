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

interface PendingSignIn {
  readonly key: string;
  readonly child: ChildProcess;
  output: string;
  readonly listeners: Set<() => void>;
}

let pending: PendingSignIn | null = null;

// bb ends a host call after about 30 s, so each call waits less than that.
const HOST_CALL_WAIT_MS = 20_000;

/**
 * Starts a `freehand login` command that waits for the person, and resolves once its output matches `pattern`
 * (or after `waitMs`). The process keeps running until the sign-in completes on the host, or it times out.
 * A second call with the same arguments attaches to the running process instead of starting again.
 */
function startSignIn(
  command: string,
  args: string[],
  pattern: RegExp,
  waitMs: number,
): Promise<{ match: RegExpExecArray | null; output: string; running: boolean }> {
  const key = JSON.stringify([command, ...args]);
  if (pending && pending.key !== key) disposeSignIn();
  if (!pending) {
    const child = spawn(command, args, { env: cliEnv(), stdio: ["ignore", "pipe", "pipe"] });
    const started: PendingSignIn = { key, child, output: "", listeners: new Set() };
    pending = started;
    const notify = () => started.listeners.forEach((listener) => listener());
    const onData = (chunk: unknown) => {
      started.output += String(chunk);
      notify();
    };
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    child.on("error", (error) => {
      started.output += `Could not start ${command}: ${error.message}`;
    });
    child.on("close", () => {
      if (pending === started) pending = null;
      notify();
    });
    setTimeout(() => child.kill("SIGTERM"), SIGN_IN_TIMEOUT_MS).unref();
  }
  const current = pending;
  return new Promise((resolve) => {
    let timer: NodeJS.Timeout | undefined;
    const check = (force: boolean) => {
      const match = pattern.exec(current.output);
      const running = pending === current;
      if (!match && running && !force) return;
      current.listeners.delete(listener);
      clearTimeout(timer);
      resolve({ match, output: bounded(current.output.trim()), running });
    };
    const listener = () => check(false);
    current.listeners.add(listener);
    timer = setTimeout(() => check(true), waitMs);
    timer.unref();
    check(false);
  });
}

/** `freehand login chatgpt --no-browser`: returns the link; the browser callback must reach 127.0.0.1 on the host. */
export async function startChatgptSignIn(command: string): Promise<{ url: string | null; output: string }> {
  const { match, output } = await startSignIn(command, ["login", "chatgpt", "--no-browser"], /https:\/\/\S+/, 15_000);
  return { url: match?.[0] ?? null, output };
}

/**
 * `freehand login copilot --no-browser`: GitHub's device flow. Returns the page and the one-time code; any browser
 * can finish it. The first run downloads the Copilot runtime, which can take more than one call.
 */
export async function startCopilotSignIn(
  command: string,
  makeDefault: boolean,
): Promise<{ url: string | null; code: string | null; output: string }> {
  const args = ["login", "copilot", "--no-browser", ...(makeDefault ? ["--default"] : [])];
  const { match, output, running } = await startSignIn(command, args, /Open (https:\/\/\S+) and enter code (\S+?)\.?\s/, HOST_CALL_WAIT_MS);
  const note = !match && running ? "\nCopilot is still starting. The first use downloads its runtime. Select Sign in with Copilot again in a minute." : "";
  return { url: match?.[1] ?? null, code: match?.[2] ?? null, output: `${output}${note}`.trim() };
}

export function disposeSignIn(): void {
  pending?.child.kill("SIGTERM");
  pending = null;
}
