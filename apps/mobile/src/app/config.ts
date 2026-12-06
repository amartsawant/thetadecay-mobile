// The server's address, set when the app is built (VITE_API_URL; the APK workflow reads it
// from the repository variable MOBILE_API_URL). Empty means not set: the app says so.
export const API_URL: string = (import.meta.env.VITE_API_URL ?? '').replace(/\/+$/, '');
