import { ConnectedSocket, MessageBody, SubscribeMessage, WebSocketGateway, WebSocketServer, OnGatewayConnection } from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { JwtService } from '@nestjs/jwt';
import { DbService } from './db';

@WebSocketGateway({ cors: { origin: process.env.WEB_ORIGIN ?? 'http://localhost:5173', credentials: false } })
export class RealtimeGateway implements OnGatewayConnection {
  @WebSocketServer() server!: Server;
  static instance?: RealtimeGateway;
  constructor(private jwt: JwtService, private db: DbService) { RealtimeGateway.instance=this; }
  async handleConnection(client:Socket) {
    try { const token=client.handshake.auth?.token; const claims=await this.jwt.verifyAsync(token,{secret:process.env.JWT_ACCESS_SECRET}); client.data.userId=claims.sub; }
    catch { client.disconnect(true); }
  }
  @SubscribeMessage('chat:join') async join(@ConnectedSocket() client:Socket,@MessageBody() chatId:string) {
    if(!client.data.userId) return {error:'unauthorized'};
    const member=await this.db.chatMember.findUnique({where:{chatId_userId:{chatId,userId:client.data.userId}}});
    if(!member) return {error:'forbidden'}; await client.join(`chat:${chatId}`); return {ok:true};
  }
  @SubscribeMessage('chat:leave') leave(@ConnectedSocket() client:Socket,@MessageBody() chatId:string) { client.leave(`chat:${chatId}`); return {ok:true}; }
  static emitMessage(chatId:string,message:unknown) { RealtimeGateway.instance?.server?.to(`chat:${chatId}`).emit('chat:message',message); }
}
