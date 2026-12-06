// One HTTP function for the app. On a phone requests go through Capacitor's native client, so
// they leave from the phone's own network stack (no browser CORS rules). In a desktop browser
// (development) they use fetch.
import { Capacitor, CapacitorHttp } from '@capacitor/core';

export type HttpRequest = {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  url: string;
  headers: Record<string, string>;
  body?: unknown;
};
export type HttpResponse = { status: number; body: unknown };
export type Http = (request: HttpRequest) => Promise<HttpResponse>;

const nativeHttp: Http = async (r) => {
  const res = await CapacitorHttp.request({
    method: r.method,
    url: r.url,
    headers: r.headers,
    data: r.body,
    responseType: 'json',
    connectTimeout: 15_000,
    readTimeout: 30_000,
  });
  return { status: res.status, body: typeof res.data === 'string' ? parse(res.data) : res.data };
};

const fetchHttp: Http = async (r) => {
  const res = await fetch(r.url, {
    method: r.method,
    headers: r.headers,
    body: r.body === undefined ? undefined : JSON.stringify(r.body),
  });
  const text = await res.text();
  return { status: res.status, body: parse(text) };
};

function parse(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export const http: Http = Capacitor.isNativePlatform() ? nativeHttp : fetchHttp;
