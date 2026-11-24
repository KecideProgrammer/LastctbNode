import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket, MessageBody, OnGatewayConnection, OnGatewayInit,
  SubscribeMessage, WebSocketGateway, WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { TableManager } from './table-manager';

type Ack = (res: { ok: boolean; error?: string }) => void;

@WebSocketGateway({ cors: { origin: '*' } })
export class GameGateway implements OnGatewayInit, OnGatewayConnection {
  @WebSocketServer() server!: Server;
  private log = new Logger('GameGateway');

  constructor(private jwt: JwtService, private tables: TableManager) {}

  afterInit() {
    // every user has a personal room, so reconnects / multiple tabs just work
    this.tables.setEmitter((userId, event, payload) => this.server.to(`user:${userId}`).emit(event, payload));
  }

  handleConnection(client: Socket) {
    try {
      const token = client.handshake.auth?.token ?? '';
      const p = this.jwt.verify(token);
      client.data.userId = p.sub;
      client.data.username = p.username;
      client.join(`user:${p.sub}`);
      const state = this.tables.stateFor(p.sub); // reconnect -> restore table view
      if (state) client.emit('table:state', state);
    } catch {
      client.emit('auth:error', 'Invalid token');
      client.disconnect(true);
    }
  }

  private async run(fn: () => unknown, ack?: Ack) {
    try {
      await fn();
      ack?.({ ok: true });
    } catch (e) {
      ack?.({ ok: false, error: (e as Error).message });
    }
  }

  @SubscribeMessage('table:join')
  join(@ConnectedSocket() c: Socket, @MessageBody() b: { tableId: string; buyIn: number }, ack?: Ack) {
    return this.run(() => this.tables.join(c.data.userId, c.data.username, String(b?.tableId), Number(b?.buyIn)), ack);
  }

  @SubscribeMessage('table:leave')
  leave(@ConnectedSocket() c: Socket, _b: unknown, ack?: Ack) {
    return this.run(() => this.tables.leave(c.data.userId), ack);
  }

  @SubscribeMessage('table:addBot')
  addBot(@ConnectedSocket() c: Socket, @MessageBody() b: { tableId: string }, ack?: Ack) {
    return this.run(() => this.tables.addBot(String(b?.tableId)), ack);
  }

  @SubscribeMessage('game:action')
  action(@ConnectedSocket() c: Socket, @MessageBody() b: { type: string; amount?: number }, ack?: Ack) {
    return this.run(() => {
      const allowed = ['fold', 'check', 'call', 'raise', 'allin'];
      if (!allowed.includes(b?.type)) throw new Error('Invalid action');
      this.tables.act(c.data.userId, { type: b.type as any, amount: b.amount });
    }, ack);
  }

  @SubscribeMessage('table:chat')
  chat(@ConnectedSocket() c: Socket, @MessageBody() b: { text: string }, ack?: Ack) {
    return this.run(() => this.tables.chat(c.data.userId, String(b?.text ?? '')), ack);
  }
}
