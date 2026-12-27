import { Injectable } from '@nestjs/common';
import { cert, getApps, initializeApp, App } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import { DbService } from './db';

@Injectable()
export class FcmService {
  private app?: App;
  constructor(private db: DbService) {
    const raw=process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if(raw) { try { this.app=getApps()[0]??initializeApp({credential:cert(JSON.parse(raw))}); } catch { this.app=undefined; } }
  }
  async saveToken(userId:string,token:string,platform:string) { return this.db.deviceToken.upsert({where:{token},create:{userId,token,platform},update:{userId,platform}}); }
  async removeToken(userId:string,token:string) { await this.db.deviceToken.deleteMany({where:{userId,token}}); return {ok:true}; }
  async sendToUsers(userIds:string[],title:string,body:string,data:Record<string,string>) {
    if(!this.app||!userIds.length) return;
    const devices=await this.db.deviceToken.findMany({where:{userId:{in:userIds}},select:{id:true,token:true}}); if(!devices.length) return;
    const result=await getMessaging(this.app).sendEachForMulticast({tokens:devices.map(d=>d.token),notification:{title,body},data});
    const dead=devices.filter((_,i)=>!result.responses[i].success&&['messaging/registration-token-not-registered','messaging/invalid-registration-token'].includes(result.responses[i].error?.code??''));
    if(dead.length) await this.db.deviceToken.deleteMany({where:{id:{in:dead.map(d=>d.id)}}});
  }
}
