Deno.test("concurrent and warm weather reads reuse Storage only within one station", async () => {
  const originalServe = Deno.serve;
  const originalFetch = globalThis.fetch;
  const originalGetEnv = Deno.env.get;
  let handler: ((req: Request) => Promise<Response>) | undefined;
  let downloads = 0;
  Deno.serve = ((callback: typeof handler) => { handler = callback; }) as unknown as typeof Deno.serve;
  Deno.env.get = key => key === "SUPABASE_URL" ? "https://storage.invalid" : key === "SUPABASE_SERVICE_ROLE_KEY" ? "fake-service-key" : undefined;
  globalThis.fetch = () => {
    downloads++;
    return Promise.resolve(new Response("<previsao><disponivel>1</disponivel></previsao>"));
  };
  try {
    await import("./index.ts");
    if (!handler) throw new Error("Handler was not registered.");
    const read = (uid: string) => handler!(new Request(`https://edge.invalid/?user_id=${uid}`));
    const alpha = "11111111-1111-4111-8111-111111111111";
    const beta = "22222222-2222-4222-8222-222222222222";
    const responses = await Promise.all([read(alpha), read(alpha), read(beta)]);
    responses.push(await read(alpha));
    if (responses.some(response => response.status !== 200) || downloads !== 2) {
      throw new Error(`Expected two Storage downloads for four responses, got ${downloads}`);
    }
  } finally {
    Deno.serve = originalServe;
    Deno.env.get = originalGetEnv;
    globalThis.fetch = originalFetch;
  }
});
