// The API sets this header itself from Fastify's request.ip (which honours TRUST_PROXY_HOPS)
// and drops any value the client sent, so the auth library and rate limits see a trusted IP.
export const CLIENT_IP_HEADER = 'x-optiq-client-ip';
