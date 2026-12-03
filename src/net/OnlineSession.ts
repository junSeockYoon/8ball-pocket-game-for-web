import type { DataConnection, Peer } from 'peerjs';
import { isNetMsg, type NetMsg } from './protocol';

export type OnlineStatus =
  | 'idle'
  | 'creating' // 방 코드를 받는 중
  | 'waiting' // 방을 만들고 상대를 기다리는 중
  | 'joining' // 방에 접속하는 중
  | 'connected'
  | 'error';

export type OnlineRole = 'host' | 'guest';

export interface OnlineState {
  status: OnlineStatus;
  role: OnlineRole | null;
  code: string | null;
  error: string | null;
}

const ID_PREFIX = 'pool8-';
/** 헷갈리는 글자(0/O, 1/I)를 뺀 방 코드 문자 */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LEN = 5;
const JOIN_TIMEOUT_MS = 15000;

export function normalizeCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LEN);
}

function randomCode(): string {
  let s = '';
  for (let i = 0; i < CODE_LEN; i++) s += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return s;
}

/**
 * 방 코드로 두 브라우저를 직접(WebRTC) 연결한다.
 * 연결 중개(시그널링)에만 PeerJS 공개 서버를 쓰고, 게임 데이터는 서버를 거치지 않는다.
 * peerjs 는 필요할 때만 내려받는다.
 */
export class OnlineSession {
  private state: OnlineState = { status: 'idle', role: null, code: null, error: null };
  private listeners = new Set<() => void>();
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private joinTimer = 0;
  /** reset 이 일어날 때마다 올라가 이전 비동기 작업을 무효화한다 */
  private epoch = 0;

  onOpen: (role: OnlineRole) => void = () => {};
  onMessage: (msg: NetMsg) => void = () => {};
  /** 연결된 뒤에 끊겼을 때 (leave() 로 직접 나간 경우는 호출되지 않는다) */
  onClose: () => void = () => {};

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = (): OnlineState => this.state;

  get connected(): boolean {
    return this.state.status === 'connected' && !!this.conn?.open;
  }

  send(msg: NetMsg): void {
    if (!this.connected) return;
    try {
      this.conn!.send(msg);
    } catch {
      /* 연결이 끊기면 close 이벤트가 처리한다 */
    }
  }

  /** 방을 만들고 상대를 기다린다 */
  async host(): Promise<void> {
    this.reset();
    const epoch = this.epoch;
    this.set({ status: 'creating', role: 'host' });
    try {
      const { Peer } = await import('peerjs');
      for (let attempt = 0; attempt < 6; attempt++) {
        const code = randomCode();
        const peer = new Peer(ID_PREFIX + code);
        const result = await waitOpen(peer);
        if (epoch !== this.epoch) {
          peer.destroy();
          return;
        }
        if (result === 'taken') {
          peer.destroy();
          continue;
        }
        if (result !== 'open') {
          peer.destroy();
          throw new Error(result);
        }
        this.peer = peer;
        peer.on('connection', (conn) => {
          if (epoch !== this.epoch) return;
          if (this.conn) {
            conn.close(); // 이미 한 명이 들어와 있다
            return;
          }
          this.attach(conn, 'host', epoch);
        });
        peer.on('error', (err) => {
          if (epoch === this.epoch && this.state.status !== 'connected') this.fail(errorText(err));
        });
        this.set({ status: 'waiting', code });
        return;
      }
      throw new Error('방 코드를 만들지 못했습니다. 잠시 후 다시 시도해 주세요.');
    } catch (e) {
      if (epoch === this.epoch) this.fail(e instanceof Error ? errorText(e) : '연결 서버에 접속하지 못했습니다.');
    }
  }

  /** 방 코드로 접속한다 */
  async join(rawCode: string): Promise<void> {
    const code = normalizeCode(rawCode);
    this.reset();
    const epoch = this.epoch;
    if (code.length !== CODE_LEN) {
      this.fail(`방 코드는 ${CODE_LEN}자리입니다.`);
      return;
    }
    this.set({ status: 'joining', role: 'guest', code });
    try {
      const { Peer } = await import('peerjs');
      const peer = new Peer();
      const result = await waitOpen(peer);
      if (epoch !== this.epoch) {
        peer.destroy();
        return;
      }
      if (result !== 'open') {
        peer.destroy();
        throw new Error(result === 'taken' ? '접속 서버 오류' : result);
      }
      this.peer = peer;
      peer.on('error', (err) => {
        if (epoch === this.epoch && this.state.status !== 'connected') this.fail(errorText(err));
      });
      const conn = peer.connect(ID_PREFIX + code, { reliable: true, serialization: 'json' });
      this.attach(conn, 'guest', epoch);
      this.joinTimer = window.setTimeout(() => {
        if (epoch === this.epoch && this.state.status === 'joining') {
          this.fail('방에 연결하지 못했습니다. 코드를 확인하거나 네트워크를 바꿔 보세요.');
        }
      }, JOIN_TIMEOUT_MS);
    } catch (e) {
      if (epoch === this.epoch) this.fail(e instanceof Error ? errorText(e) : '연결 서버에 접속하지 못했습니다.');
    }
  }

  /** 연결을 닫고 처음 상태로 돌아간다 */
  leave(): void {
    this.reset();
    this.set({ status: 'idle', role: null, code: null, error: null });
  }

  /** 오류 표시를 지운다 */
  dismissError(): void {
    if (this.state.status === 'error') this.leave();
  }

  private attach(conn: DataConnection, role: OnlineRole, epoch: number): void {
    this.conn = conn;
    const opened = () => {
      if (epoch !== this.epoch || this.conn !== conn) return;
      window.clearTimeout(this.joinTimer);
      this.set({ status: 'connected', role, error: null });
      this.onOpen(role);
    };
    conn.on('open', opened);
    if (conn.open) opened();
    conn.on('data', (data) => {
      if (epoch !== this.epoch || this.conn !== conn) return;
      if (isNetMsg(data)) this.onMessage(data);
    });
    const closed = () => {
      if (epoch !== this.epoch || this.conn !== conn) return;
      const wasConnected = this.state.status === 'connected';
      this.conn = null;
      if (wasConnected) {
        this.set({ status: 'idle', role: null, code: null, error: null });
        this.close();
        this.onClose();
      } else {
        this.fail('상대와 연결하지 못했습니다.');
      }
    };
    conn.on('close', closed);
    conn.on('error', closed);
  }

  private fail(message: string): void {
    this.close();
    this.set({ status: 'error', error: message });
  }

  private reset(): void {
    this.epoch++;
    this.close();
  }

  private close(): void {
    window.clearTimeout(this.joinTimer);
    const conn = this.conn;
    const peer = this.peer;
    this.conn = null;
    this.peer = null;
    try {
      conn?.close();
    } catch {
      /* ignore */
    }
    try {
      peer?.destroy();
    } catch {
      /* ignore */
    }
  }

  private set(patch: Partial<OnlineState>): void {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }
}

/** peer 가 시그널링 서버에 등록될 때까지 기다린다 */
function waitOpen(peer: Peer): Promise<'open' | 'taken' | string> {
  return new Promise((resolve) => {
    peer.on('open', () => resolve('open'));
    peer.on('error', (err) => {
      const type = (err as { type?: string }).type;
      resolve(type === 'unavailable-id' ? 'taken' : errorText(err));
    });
  });
}

function errorText(err: unknown): string {
  const type = (err as { type?: string } | null)?.type;
  switch (type) {
    case 'peer-unavailable':
      return '방을 찾을 수 없습니다. 코드를 다시 확인해 주세요.';
    case 'network':
    case 'server-error':
    case 'socket-error':
    case 'socket-closed':
      return '연결 서버에 접속하지 못했습니다. 네트워크를 확인해 주세요.';
    case 'webrtc':
      return '브라우저 간 직접 연결에 실패했습니다. 다른 네트워크에서 다시 시도해 주세요.';
    default:
      return err instanceof Error && err.message ? err.message : '연결 중 오류가 발생했습니다.';
  }
}
