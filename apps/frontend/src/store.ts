import { create } from 'zustand';
type State = { token: string|null; refresh: string|null; user: any; setSession:(x:any)=>void; signOut:()=>void };
export const useStore=create<State>((set)=>({token:localStorage.getItem('accessToken'),refresh:localStorage.getItem('refreshToken'),user:null,setSession:(x)=>{localStorage.setItem('accessToken',x.accessToken);localStorage.setItem('refreshToken',x.refreshToken);set({token:x.accessToken,refresh:x.refreshToken,user:x.user})},signOut:()=>{localStorage.clear();set({token:null,refresh:null,user:null})}}));
