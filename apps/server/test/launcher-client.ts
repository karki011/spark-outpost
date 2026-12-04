import { request } from 'node:http';
import type { Socket } from 'node:net';
import { StringDecoder } from 'node:string_decoder';
import {
  FRAME,
  FrameDecoder,
  encodeFrame,
  encodeJsonFrame,
  frameJson,
} from '../src/hosted/launcher/framing.ts';

export interface LauncherResponse {
  status: number;
  body: string;
}

export interface ExecResult {
  stdout: string;
  stderr: string;
  code: number | null;
  error: string | null;
}

export interface ExecSession {
  socket: Socket;
  result: Promise<ExecResult>;
}

export function launcherRequest(
  socketPath: string,
  token: string | null,
  method: string,
  path: string,
  body?: string,
): Promise<LauncherResponse> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};
    const sent = request({ socketPath, method, path, headers }, (response) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('end', () =>
        resolve({ status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }),
      );
    });
    sent.on('error', reject);
    sent.end(body);
  });
}

function collect(socket: Socket, head: Buffer): Promise<ExecResult> {
  const decoder = new FrameDecoder();
  const result: ExecResult = { stdout: '', stderr: '', code: null, error: null };
  const stdout = new StringDecoder('utf8');
  const stderr = new StringDecoder('utf8');
  return new Promise((resolve) => {
    const take = (chunk: Buffer) => {
      for (const frame of decoder.push(chunk)) {
        if (frame.type === FRAME.stdout) result.stdout += stdout.write(frame.payload);
        else if (frame.type === FRAME.stderr) result.stderr += stderr.write(frame.payload);
        else if (frame.type === FRAME.exit)
          result.code = (frameJson(frame) as { code: number }).code;
        else if (frame.type === FRAME.error)
          result.error = (frameJson(frame) as { error: string }).error;
      }
    };
    if (head.length > 0) take(head);
    socket.on('data', take);
    socket.on('close', () => {
      result.stdout += stdout.end();
      result.stderr += stderr.end();
      resolve(result);
    });
    socket.on('error', () => undefined);
  });
}

export function openExec(
  socketPath: string,
  token: string,
  id: string,
  start: unknown,
): Promise<ExecSession | LauncherResponse> {
  return new Promise((resolve, reject) => {
    const sent = request({
      socketPath,
      method: 'POST',
      path: `/runs/${id}/exec`,
      headers: { authorization: `Bearer ${token}`, connection: 'Upgrade', upgrade: 'spark-exec' },
    });
    sent.on('upgrade', (_response, socket: Socket, head: Buffer) => {
      const result = collect(socket, head);
      socket.write(Buffer.isBuffer(start) ? start : encodeJsonFrame(FRAME.start, start));
      resolve({ socket, result });
    });
    sent.on('response', (response) => {
      response.resume();
      resolve({ status: response.statusCode ?? 0, body: '' });
    });
    sent.on('error', reject);
    sent.end();
  });
}

export async function runExec(
  socketPath: string,
  token: string,
  id: string,
  start: unknown,
  stdin?: string,
): Promise<ExecResult> {
  const session = await openExec(socketPath, token, id, start);
  if (!('socket' in session)) throw new Error(`exec refused with ${session.status}`);
  if (stdin !== undefined) session.socket.write(encodeFrame(FRAME.stdin, stdin));
  session.socket.write(encodeFrame(FRAME.stdinEnd));
  return session.result;
}
