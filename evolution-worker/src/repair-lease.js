const MAX_LEASE_MS = 10 * 60 * 1000;
const MIN_LEASE_MS = 1000;

export class RepairLeaseCoordinator {
  constructor(ctx) {
    this.ctx = ctx;
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (request.method !== "POST" || (url.pathname !== "/acquire" && url.pathname !== "/release")) {
      return new Response("Not found", { status: 404 });
    }
    let body;
    try { body = await request.json(); }
    catch { return Response.json({ error: "invalid_json" }, { status: 400 }); }

    if (url.pathname === "/acquire") {
      const requested = Number(body?.leaseMs);
      const leaseMs = Number.isFinite(requested)
        ? Math.min(MAX_LEASE_MS, Math.max(MIN_LEASE_MS, Math.floor(requested)))
        : MAX_LEASE_MS;
      const result = await this.ctx.storage.transaction(async storage => {
        const current = await storage.get("activeLease");
        const now = Date.now();
        if (current && Number.isFinite(current.expiresAt) && current.expiresAt > now) {
          return { acquired: false, retryAfterMs: current.expiresAt - now };
        }
        const token = crypto.randomUUID();
        await storage.put("activeLease", { token, expiresAt: now + leaseMs });
        return { acquired: true, token, expiresAt: now + leaseMs };
      });
      return Response.json(result, { headers: { "cache-control": "no-store" } });
    }

    if (typeof body?.token !== "string" || body.token.length < 16 || body.token.length > 128) {
      return Response.json({ error: "invalid_lease_token" }, { status: 400 });
    }
    const released = await this.ctx.storage.transaction(async storage => {
      const current = await storage.get("activeLease");
      if (!current || current.token !== body.token) return false;
      await storage.delete("activeLease");
      return true;
    });
    return Response.json({ released }, { headers: { "cache-control": "no-store" } });
  }
}
