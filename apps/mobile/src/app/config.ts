// The server's address, set when the app is built (VITE_API_URL; the APK workflow reads it
// from the repository variable MOBILE_API_URL). Empty means demo mode: the app answers its
// own calls on the phone (api/demo.ts) until the server is online.
export const API_URL: string = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '');
export const DEMO = API_URL === '';
