
const { PrismaClient } = require("@prisma/client");
const p = new PrismaClient();
(async () => {
  const r = await p.translateJob.updateMany({
    where: { status: { in: ["queued", "running"] }, error: { not: null } },
    data: { error: null },
  });
  console.log("cleared job errors", r.count);
  // bump org budgets null = use plan defaults
  await p.$disconnect();
})().catch(e=>{console.error(e);process.exit(1)});
