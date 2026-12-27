import { PrismaClient, Role, ReservationStatus } from '@prisma/client';
import * as argon2 from 'argon2';
const db=new PrismaClient();
async function main(){
 const samples=[['admin@chatair.local','Ana Administradora',Role.ADMIN],['cohost1@chatair.local','Bruno Copropietario',Role.CO_OWNER],['cohost2@chatair.local','Carla Copropietaria',Role.CO_OWNER],['cohost3@chatair.local','Elena Copropietaria',Role.CO_OWNER],['guest@chatair.local','Diego Invitado',Role.GUEST]] as const;
 const users=[]; for(const [email,name] of samples) users.push(await db.user.upsert({where:{email},update:{},create:{email,name,passwordHash:await argon2.hash('ChatAirDemo#2026')}}));
 const property=await db.property.upsert({where:{id:'seed-property-family-flat'},update:{},create:{id:'seed-property-family-flat',name:'Departamento Familiar',address:'Calle Demo 123, Madrid',description:'Alojamiento de muestra para desarrollo',airbnbUrl:'https://www.airbnb.com/',members:{create:users.map((u,i)=>({userId:u.id,role:i===0?Role.ADMIN:i===4?Role.GUEST:Role.CO_OWNER}))},chat:{create:{members:{create:users.map(u=>({userId:u.id}))}}}}});
 const chat=await db.chat.findUniqueOrThrow({where:{propertyId:property.id}});
 if(await db.message.count({where:{chatId:chat.id}})===0) await db.message.createMany({data:[{chatId:chat.id,senderId:users[0].id,senderName:users[0].name,body:'¡Bienvenidos al grupo del alojamiento!'}, {chatId:chat.id,senderName:'Airbnb Bot',kind:'BOT',body:'🔔 Datos de prueba listos. No son reservas reales de Airbnb.'}]});
 await db.reservation.upsert({where:{propertyId_externalId:{propertyId:property.id,externalId:'seed-reservation-001'}},update:{},create:{propertyId:property.id,externalId:'seed-reservation-001',guestName:'Huésped de prueba',checkIn:new Date('2026-12-28'),checkOut:new Date('2026-12-30'),status:ReservationStatus.CONFIRMED,source:'SEED',isDemo:true}});
 await db.integration.upsert({where:{propertyId_provider:{propertyId:property.id,provider:'AIRBNB'}},update:{},create:{propertyId:property.id,provider:'AIRBNB',mode:'SIMULATED',enabled:true}});
 console.log('Seed listo. Usuarios demo: admin@chatair.local, cohost1@chatair.local, cohost2@chatair.local, cohost3@chatair.local, guest@chatair.local. Contraseña: ChatAirDemo#2026');
}
main().finally(()=>db.$disconnect());
