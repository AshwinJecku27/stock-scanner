/** POST /api/subscribe — stores a Web Push subscription. DELETE removes it. */
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

const PushBody = z.object({
  channel: z.literal("push"),
  subscription: z.object({
    endpoint: z.string().url().max(2000),
    keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
  }),
});

export async function POST(req: Request) {
  const parsed = PushBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid subscription" }, { status: 400 });
  const { endpoint, keys } = parsed.data.subscription;
  await prisma.subscriber.upsert({
    where: { pushEndpoint: endpoint },
    create: { channel: "push", pushEndpoint: endpoint, pushKeys: keys },
    update: { pushKeys: keys, active: true },
  });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const body = (await req.json().catch(() => null)) as { endpoint?: string } | null;
  if (!body?.endpoint) return NextResponse.json({ error: "endpoint required" }, { status: 400 });
  await prisma.subscriber.updateMany({ where: { pushEndpoint: body.endpoint }, data: { active: false } });
  return NextResponse.json({ ok: true });
}
