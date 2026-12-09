import { fetch as undiciFetch, Headers, Request, Response } from 'undici';

/** jest-expo mocka fetch; o RN já expõe Blob no ambiente de teste. */
(globalThis as unknown as { fetch: typeof fetch }).fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
  undiciFetch(input, init as Parameters<typeof undiciFetch>[1])) as typeof fetch;
(globalThis as unknown as { Headers: typeof Headers }).Headers = Headers as unknown as typeof Headers;
(globalThis as unknown as { Request: typeof Request }).Request = Request as unknown as typeof Request;
(globalThis as unknown as { Response: typeof Response }).Response = Response as unknown as typeof Response;