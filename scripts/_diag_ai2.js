
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
(async () => {
  const jobId = "cms7340mt0009la049imuu9kk";
  const j = await prisma.translateJob.findUnique({ where: { id: jobId } });
  console.log("job status", j.status, "targets", j.targetLanguages, "items", j.itemCount, "error", j.error);
  console.log("policy", JSON.stringify(j.policySnapshot)?.slice(0,300));
  const items = await prisma.translateJobItem.findMany({ where: { jobId }, take: 15, orderBy: { createdAt: "asc" } });
  console.log(items.map(i => ({
    status: i.status, attempts: i.attempts, err: i.lastError,
    lang: i.languageCode, src: (i.sourceText||"").slice(0,60)
  })));
  const org = await prisma.organization.findUnique({ where: { id: j.organizationId }});
  console.log("aiConcurrency", org.aiConcurrency, "budgetRun", org.aiBudgetPerRunCents, "plan", org.plan);
  const running = await prisma.translateJob.findMany({ where: { organizationId: j.organizationId, status: { in: ["running","queued"] } }, select: { id:true, status:true, itemCount:true, createdAt:true }});
  console.log("active jobs", running);
  // outbox
  const ox = await prisma.outboxEvent.findMany({ where: { aggregateId: jobId }, orderBy: { createdAt: "desc" }, take: 5 });
  console.log("outbox", ox.map(o=>({type:o.type,status:o.status,attempts:o.attempts,err:o.lastError,key:o.idempotencyKey})));
  await prisma.$disconnect();
})().catch(e=>{console.error(e); process.exit(1)});
