import { ReservationEventType, ReservationStatus } from '@prisma/client';

export type NormalizedReservationEvent={eventId:string;propertyId:string;reservationId:string;type:ReservationEventType;guestName?:string;checkIn:string;checkOut:string;status?:ReservationStatus};
export interface ReservationEventProvider { readonly name:string; normalize(input:unknown):NormalizedReservationEvent; }

/** Events delivered by Airbnb or a licensed partner must be mapped by its authorized adapter. */
export class AuthorizedAirbnbWebhookProvider implements ReservationEventProvider {
  readonly name='AUTHORIZED_PROVIDER';
  normalize(input:unknown):NormalizedReservationEvent {
    if(!input||typeof input!=='object') throw new Error('Invalid reservation event');
    const value=input as Record<string,unknown>;
    if(typeof value.eventId!=='string'||typeof value.propertyId!=='string'||typeof value.reservationId!=='string'||typeof value.type!=='string'||typeof value.checkIn!=='string'||typeof value.checkOut!=='string') throw new Error('Invalid reservation event');
    return value as unknown as NormalizedReservationEvent;
  }
}

/** Explicit test/demo source. Every generated event uses a visibly simulated identity. */
export class SimulatedReservationProvider implements ReservationEventProvider {
  readonly name='SIMULATED';
  normalize(input:unknown):NormalizedReservationEvent { return new AuthorizedAirbnbWebhookProvider().normalize(input); }
}

/** Implement this only after Gmail OAuth scope, consent and mailbox ownership are configured. */
export interface EmailReservationProvider { connect(authorizedMailbox:string):Promise<void>; poll():Promise<NormalizedReservationEvent[]>; }
