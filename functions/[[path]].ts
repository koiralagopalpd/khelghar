import worker from "../worker/index";

export async function onRequest(context: any): Promise<Response> {
  const env = {
    ...context.env,
    ASSETS: { fetch: (_request: Request) => context.next() },
  };
  return worker.fetch(context.request, env, context);
}
