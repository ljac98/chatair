import { Body, Controller, Delete, Get, Headers, Patch, Param, Post, Query, Req, UnauthorizedException, ForbiddenException, BadRequestException, UseGuards, Injectable, CanActivate, ExecutionContext } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtService } from '@nestjs/jwt';
import { IsEmail, IsOptional, IsString, MinLength, IsDateString, IsEnum } from 'class-validator';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import * as argon2 from 'argon2';
import { DbService } from './db';
import { FcmService } from './notifications';
import { AuthorizedAirbnbWebhookProvider, SimulatedReservationProvider } from './integration-providers';
import { RealtimeGateway } from './realtime';
import { ReservationEventType, ReservationStatus, Role } from '@prisma/client';

class RegisterDto { @IsEmail() email!: string; @IsString() @MinLength(10) password!: string; @IsString() name!: string; }
class LoginDto { @IsEmail() email!: string; @IsString() password!: string; }
class PropertyDto { @IsString() name!: string; @IsString() address!: string; @IsOptional() @IsString() description?: string; @IsOptional() @IsString() airbnbUrl?: string; }
class MessageDto { @IsString() @MinLength(1) body!: string; @IsOptional() @IsString() replyToId?: string; }
class InvitationDto { @IsEmail() email!: string; @IsOptional() @IsEnum(Role) role?: Role; }
class DemoDto { @IsString() eventId!: string; @IsString() propertyId!: string; @IsString() reservationId!: string; @IsEnum(ReservationEventType) type!: ReservationEventType; @IsOptional() @IsString() guestName?: string; @IsDateString() checkIn!: string; @IsDateString() checkOut!: string; @IsOptional() @IsEnum(ReservationStatus) status?: ReservationStatus; }
class DeviceDto { @IsString() token!: string; @IsString() platform!: string; }
class ProfileDto { @IsOptional() @IsString() @MinLength(1) name?: string; @IsOptional() @IsString() avatarUrl?: string; }
class PropertyPatchDto { @IsOptional() @IsString() name?: string; @IsOptional() @IsString() address?: string; @IsOptional() @IsString() description?: string; @IsOptional() @IsString() airbnbUrl?: string; }

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private jwt: JwtService) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest(); const token = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
    try { req.user = await this.jwt.verifyAsync(token, { secret: process.env.JWT_ACCESS_SECRET }); return true; } catch { throw new UnauthorizedException('Token inválido o vencido'); }
  }
}
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

@ApiTags('API v1')
@Controller()
export class ApiController {
  constructor(private db: DbService, private jwt: JwtService, private fcm: FcmService) {}
  @Get('health') health() { return { status: 'ok' }; }
  private access(user: { id: string; email: string }) { return this.jwt.signAsync({ sub: user.id, email: user.email }, { secret: process.env.JWT_ACCESS_SECRET, expiresIn: (process.env.JWT_ACCESS_TTL ?? '15m') as any }); }
  private async tokens(user: { id: string; email: string }) {
    const accessToken = await this.access(user); const refreshToken = randomBytes(48).toString('base64url');
    await this.db.refreshToken.create({ data: { userId: user.id, tokenHash: sha(refreshToken), expiresAt: new Date(Date.now() + 30 * 864e5) } });
    return { accessToken, refreshToken, user };
  }
  @Post('auth/register') async register(@Body() dto: RegisterDto) {
    if (await this.db.user.findUnique({ where: { email: dto.email.toLowerCase() } })) throw new BadRequestException('Ese correo ya está registrado');
    const user = await this.db.user.create({ data: { email: dto.email.toLowerCase(), name: dto.name, passwordHash: await argon2.hash(dto.password) }, select: { id: true, email: true, name: true, avatarUrl: true } }); return this.tokens(user);
  }
  @Post('auth/login') async login(@Body() dto: LoginDto) {
    const user = await this.db.user.findUnique({ where: { email: dto.email.toLowerCase() } });
    if (!user || !(await argon2.verify(user.passwordHash, dto.password))) throw new UnauthorizedException('Correo o contraseña incorrectos');
    return this.tokens({ id: user.id, email: user.email });
  }
  @Post('auth/refresh') async refresh(@Body() body: { refreshToken: string }) {
    if (!body?.refreshToken) throw new UnauthorizedException(); const row = await this.db.refreshToken.findUnique({ where: { tokenHash: sha(body.refreshToken) } });
    if (!row || row.revokedAt || row.expiresAt < new Date()) throw new UnauthorizedException('Refresh token inválido');
    await this.db.refreshToken.update({ where: { id: row.id }, data: { revokedAt: new Date() } });
    const user = await this.db.user.findUniqueOrThrow({ where: { id: row.userId }, select: { id: true, email: true, name: true, avatarUrl: true } }); return this.tokens(user);
  }
  @Post('auth/logout') @UseGuards(AuthGuard) @ApiBearerAuth() async logout(@Req() req: any, @Body() body: { refreshToken?: string }) {
    if (body?.refreshToken) await this.db.refreshToken.updateMany({ where: { userId: req.user.sub, tokenHash: sha(body.refreshToken), revokedAt: null }, data: { revokedAt: new Date() } }); return { ok: true };
  }
  @Get('users/me') @UseGuards(AuthGuard) @ApiBearerAuth() me(@Req() req: any) { return this.db.user.findUnique({ where: { id: req.user.sub }, select: { id: true, email: true, name: true, avatarUrl: true, createdAt: true } }); }
  @Patch('users/me') @UseGuards(AuthGuard) @ApiBearerAuth() async updateMe(@Req() req:any,@Body() d:ProfileDto) { return this.db.user.update({where:{id:req.user.sub},data:d,select:{id:true,email:true,name:true,avatarUrl:true,createdAt:true}}); }
  @Post('notifications/devices') @UseGuards(AuthGuard) @ApiBearerAuth() registerDevice(@Req() req:any,@Body() d:DeviceDto) { return this.fcm.saveToken(req.user.sub,d.token,d.platform); }
  @Delete('notifications/devices') @UseGuards(AuthGuard) @ApiBearerAuth() removeDevice(@Req() req:any,@Body() d:DeviceDto) { return this.fcm.removeToken(req.user.sub,d.token); }
  @Get('notifications') @UseGuards(AuthGuard) @ApiBearerAuth() notifications(@Req() req:any) { return this.db.notification.findMany({where:{userId:req.user.sub},orderBy:{createdAt:'desc'},take:50}); }
  @Post('properties') @UseGuards(AuthGuard) @ApiBearerAuth() async createProperty(@Req() req: any, @Body() d: PropertyDto) {
    return this.db.property.create({ data: { ...d, members: { create: { userId: req.user.sub, role: Role.ADMIN } }, chat: { create: { members: { create: { userId: req.user.sub } } } } }, include: { chat: true, members: { include: { user: { select: { id: true, name: true, email: true } } } } } });
  }
  @Get('properties') @UseGuards(AuthGuard) @ApiBearerAuth() properties(@Req() req: any) { return this.db.property.findMany({ where: { members: { some: { userId: req.user.sub } } }, include: { chat: true, members: { include: { user: { select: { id: true, name: true, email: true, avatarUrl: true } } } }, _count: { select: { reservations: true } } }, orderBy: { updatedAt: 'desc' } }); }
  @Get('properties/:id') @UseGuards(AuthGuard) @ApiBearerAuth() async property(@Req() req: any, @Param('id') id: string) { await this.member(req.user.sub,id); return this.db.property.findUnique({ where:{id}, include:{ members:{include:{user:{select:{id:true,name:true,email:true,avatarUrl:true}}}},chat:true } }); }
  @Patch('properties/:id') @UseGuards(AuthGuard) @ApiBearerAuth() async updateProperty(@Req() req:any,@Param('id') id:string,@Body() d:PropertyPatchDto) { await this.admin(req.user.sub,id); return this.db.property.update({where:{id},data:d}); }
  @Delete('properties/:id') @UseGuards(AuthGuard) @ApiBearerAuth() async deleteProperty(@Req() req:any,@Param('id') id:string) { await this.admin(req.user.sub,id); await this.db.property.delete({where:{id}}); return {ok:true}; }
  @Post('properties/:id/invitations') @UseGuards(AuthGuard) @ApiBearerAuth() async invite(@Req() req:any,@Param('id') id:string,@Body() d:InvitationDto) {
    await this.admin(req.user.sub,id); const token=randomBytes(32).toString('base64url'); const inv=await this.db.invitation.create({data:{propertyId:id,invitedById:req.user.sub,email:d.email.toLowerCase(),role:d.role??Role.CO_OWNER,tokenHash:sha(token),expiresAt:new Date(Date.now()+7*864e5)}}); return {id:inv.id,email:inv.email,expiresAt:inv.expiresAt,inviteToken:token,acceptPath:`/invitations/accept?token=${token}`};
  }
  @Post('invitations/accept') @UseGuards(AuthGuard) @ApiBearerAuth() async accept(@Req() req:any,@Body() body:{token:string}) { const inv=await this.db.invitation.findUnique({where:{tokenHash:sha(body.token)}}); if(!inv||inv.acceptedAt||inv.expiresAt<new Date()||inv.email!==req.user.email) throw new BadRequestException('Invitación inválida o no corresponde a tu cuenta'); await this.db.$transaction([this.db.propertyMember.upsert({where:{propertyId_userId:{propertyId:inv.propertyId,userId:req.user.sub}},create:{propertyId:inv.propertyId,userId:req.user.sub,role:inv.role},update:{role:inv.role}}),this.db.chatMember.upsert({where:{chatId_userId:{chatId:(await this.db.chat.findUniqueOrThrow({where:{propertyId:inv.propertyId}})).id,userId:req.user.sub}},create:{chatId:(await this.db.chat.findUniqueOrThrow({where:{propertyId:inv.propertyId}})).id,userId:req.user.sub},update:{} }),this.db.invitation.update({where:{id:inv.id},data:{acceptedAt:new Date()}})]); return {ok:true}; }
  @Get('properties/:id/members') @UseGuards(AuthGuard) @ApiBearerAuth() async members(@Req() req:any,@Param('id') id:string) { await this.member(req.user.sub,id); return this.db.propertyMember.findMany({where:{propertyId:id},include:{user:{select:{id:true,name:true,email:true,avatarUrl:true}}}}); }
  @Delete('properties/:id/members/:userId') @UseGuards(AuthGuard) @ApiBearerAuth() async removeMember(@Req() req:any,@Param('id') id:string,@Param('userId') userId:string) { await this.admin(req.user.sub,id); if(userId===req.user.sub) throw new BadRequestException('No puedes eliminarte a ti mismo'); await this.db.propertyMember.delete({where:{propertyId_userId:{propertyId:id,userId}}}); return {ok:true}; }
  @Get('chats/:id/messages') @UseGuards(AuthGuard) @ApiBearerAuth() async messages(@Req() req:any,@Param('id') id:string,@Query('before') before?:string,@Query('limit') limit='50') { await this.chatMember(req.user.sub,id); const take=Math.min(100,Math.max(1,Number(limit)||50)); const rows=await this.db.message.findMany({where:{chatId:id,...(before?{createdAt:{lt:new Date(before)}}:{})},orderBy:{createdAt:'desc'},take,include:{reads:{select:{userId:true}},replyTo:true}}); return rows.reverse(); }
  @Post('chats/:id/messages') @UseGuards(AuthGuard) @ApiBearerAuth() async sendMessage(@Req() req:any,@Param('id') id:string,@Body() d:MessageDto) { await this.chatMember(req.user.sub,id); const user=await this.db.user.findUniqueOrThrow({where:{id:req.user.sub},select:{name:true}}); const m=await this.db.message.create({data:{chatId:id,senderId:req.user.sub,senderName:user.name,body:d.body.trim(),replyToId:d.replyToId}}); RealtimeGateway.emitMessage(id,m); return m; }
  @Post('chats/:id/read/:messageId') @UseGuards(AuthGuard) @ApiBearerAuth() async read(@Req() req:any,@Param('id') id:string,@Param('messageId') messageId:string) { await this.chatMember(req.user.sub,id); await this.db.messageRead.upsert({where:{messageId_userId:{messageId,userId:req.user.sub}},create:{messageId,userId:req.user.sub},update:{readAt:new Date()}}); return {ok:true}; }
  @Get('properties/:id/reservations') @UseGuards(AuthGuard) @ApiBearerAuth() async reservations(@Req() req:any,@Param('id') id:string) { await this.member(req.user.sub,id); return this.db.reservation.findMany({where:{propertyId:id},orderBy:{checkIn:'asc'}}); }
  @Get('properties/:id/calendar') @UseGuards(AuthGuard) @ApiBearerAuth() async calendar(@Req() req:any,@Param('id') id:string) { await this.member(req.user.sub,id); return this.reservations(req,id); }
  @Get('properties/:id/integrations') @UseGuards(AuthGuard) @ApiBearerAuth() async integrations(@Req() req:any,@Param('id') id:string) { await this.member(req.user.sub,id); return this.db.integration.findMany({where:{propertyId:id}}); }
  @Post('properties/:id/integrations/airbnb') @UseGuards(AuthGuard) @ApiBearerAuth() async setupIntegration(@Req() req:any,@Param('id') id:string,@Body() body:{mode?:string;enabled?:boolean}) { await this.admin(req.user.sub,id); return this.db.integration.upsert({where:{propertyId_provider:{propertyId:id,provider:'AIRBNB'}},create:{propertyId:id,provider:'AIRBNB',mode:body.mode??'SIMULATED',enabled:body.enabled??true},update:{mode:body.mode??'SIMULATED',enabled:body.enabled??true}}); }
  @Post('integrations/airbnb/webhook') async webhook(@Headers('x-chatair-signature') signature:string,@Body() d:DemoDto) {
    const secret=process.env.AIRBNB_WEBHOOK_SECRET??''; const expected=createHmac('sha256',secret).update(JSON.stringify(d)).digest(); let actual:Buffer; try { actual=Buffer.from((signature??'').replace(/^sha256=/,''),'hex'); } catch { throw new UnauthorizedException('Firma de webhook no válida'); } if(!secret || actual.length!==expected.length || !timingSafeEqual(expected,actual)) throw new UnauthorizedException('Firma de webhook no válida');
    return this.processEvent(d,'AUTHORIZED_PROVIDER');
  }
  @Post('properties/:id/integrations/airbnb/simulate') @UseGuards(AuthGuard) @ApiBearerAuth() async simulate(@Req() req:any,@Param('id') id:string,@Body() d:DemoDto) { await this.member(req.user.sub,id); if(process.env.DEMO_MODE!=='true') throw new ForbiddenException('El modo demo está desactivado'); return this.processEvent({...d,propertyId:id},'SIMULATED'); }
  private async processEvent(d:DemoDto,source:string) {
    d=(source==='SIMULATED'?new SimulatedReservationProvider():new AuthorizedAirbnbWebhookProvider()).normalize(d);
    const property=await this.db.property.findUnique({where:{id:d.propertyId},include:{chat:true}}); if(!property?.chat) throw new BadRequestException('Alojamiento no encontrado');
    const start=new Date(d.checkIn),end=new Date(d.checkOut); if(!(start<end)) throw new BadRequestException('Rango de fechas inválido');
    const status=d.status??(d.type==='RESERVATION_CANCELLED'?ReservationStatus.CANCELLED:d.type==='RESERVATION_REQUESTED'?ReservationStatus.PENDING:ReservationStatus.CONFIRMED);
    const eventText:Record<string,string>={RESERVATION_REQUESTED:'Nueva solicitud de reserva',RESERVATION_CONFIRMED:'Reserva confirmada',RESERVATION_CANCELLED:'Reserva cancelada',RESERVATION_MODIFIED:'Reserva modificada',CHECK_IN_REMINDER:'Recordatorio de check-in',CHECK_OUT_REMINDER:'Recordatorio de check-out'};
    try { const result=await this.db.$transaction(async tx=>{ const reservation=await tx.reservation.upsert({where:{propertyId_externalId:{propertyId:d.propertyId,externalId:d.reservationId}},create:{propertyId:d.propertyId,externalId:d.reservationId,guestName:d.guestName,checkIn:start,checkOut:end,status,source,isDemo:source==='SIMULATED'},update:{guestName:d.guestName,checkIn:start,checkOut:end,status,source}}); const event=await tx.reservationEvent.create({data:{reservationId:reservation.id,eventId:d.eventId,type:d.type,payload:d as any,processedAt:new Date()}}); const nights=Math.round((end.getTime()-start.getTime())/864e5); const body=`🔔 ${eventText[d.type]}\nAlojamiento: ${property.name}\nHuésped: ${d.guestName||'No informado'}\nCheck-in: ${start.toLocaleDateString('es-ES')}\nCheck-out: ${end.toLocaleDateString('es-ES')}\nNoches: ${nights}\nEstado: ${status}${source==='SIMULATED'?' · DATOS DE PRUEBA':''}`; const msg=await tx.message.create({data:{chatId:property.chat!.id,senderName:'Airbnb Bot',body,kind:'BOT'}}); const members=await tx.propertyMember.findMany({where:{propertyId:d.propertyId},select:{userId:true}}); if(members.length) await tx.notification.createMany({data:members.map(m=>({userId:m.userId,title:eventText[d.type],body:`${property.name}: ${d.guestName||'reserva'}`,data:{reservationId:reservation.id,eventId:d.eventId}}))}); RealtimeGateway.emitMessage(property.chat!.id,msg); return {reservation,event,message:msg,memberIds:members.map(m=>m.userId)}; }); try { await this.fcm.sendToUsers(result.memberIds,eventText[d.type],`${property.name}: ${d.guestName||'reserva'}`,{propertyId:d.propertyId,reservationId:result.reservation.id,eventId:d.eventId}); } catch { /* Notification row remains available in the inbox if FCM is unavailable. */ } const {memberIds,...response}=result; return response; } catch (e:any) { if(e.code==='P2002') return {duplicate:true,eventId:d.eventId}; throw e; }
  }
  private async member(userId:string,propertyId:string) { const m=await this.db.propertyMember.findUnique({where:{propertyId_userId:{propertyId,userId}}}); if(!m) throw new ForbiddenException('No perteneces a este alojamiento'); return m; }
  private async admin(userId:string,propertyId:string) { const m=await this.member(userId,propertyId); if(m.role!==Role.ADMIN) throw new ForbiddenException('Se requiere rol de administrador'); }
  private async chatMember(userId:string,chatId:string) { if(!await this.db.chatMember.findUnique({where:{chatId_userId:{chatId,userId}}})) throw new ForbiddenException('No perteneces a este chat'); }
}
