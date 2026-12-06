// Privacy settings for Sentry, shared by every server process. Plain data (no Sentry import),
// so the web app can import this package safely. Nothing personal or secret leaves the server:
// no user info, cookies, headers, query strings, bodies, database data or local variables.
export const errorReportingPrivacy = {
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
    databaseQueryData: false,
    queues: false,
    localVariables: false,
  },
  tracesSampleRate: 0,
};
