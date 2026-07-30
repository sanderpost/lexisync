
const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
(async () => {
  const pid = process.env.NEXT_PUBLIC_LEXISYNC_PROJECT_ID;
  const p = await prisma.project.findUnique({ where: { id: pid }, include: { languages: true } });
  if (!p) { console.log("no project", pid); process.exit(0); }
  console.log(JSON.stringify({ id:p.id, name:p.name, ref:p.referenceLng, langs:p.languages.map(l=>l.code) }));
  const ns = await prisma.namespace.findMany({ where: { projectId: p.id }, include: { keys: { include: { translations: true } } } });
  let keys=0, withSrc=0, missingNl=0, emptyNl=0;
  const ref=(p.referenceLng||"en");
  const langSet=new Set();
  for (const n of ns) for (const k of n.keys) {
    keys++;
    const by={};
    for (const t of k.translations) { by[t.languageCode]=t; langSet.add(t.languageCode); }
    const src=by[ref];
    if (src?.value?.trim()) withSrc++;
    const nl=by["nl"]||by["NL"];
    if (!nl) missingNl++;
    else if (!String(nl.value||"").trim()) emptyNl++;
  }
  console.log(JSON.stringify({ keys, withSrc, missingNl, emptyNl, translationLangs:[...langSet] }));
  const jobs = await prisma.translateJob.findMany({ where: { projectId: p.id }, orderBy: { createdAt: "desc" }, take: 3 });
  for (const j of jobs) {
    const g = await prisma.translateJobItem.groupBy({ by:["status"], where:{ jobId:j.id }, _count:true });
    console.log("job", j.id, j.status, "targets", j.targetLanguages, "itemCount", j.itemCount, "done", j.doneCount, g);
    const fail = await prisma.translateJobItem.findMany({ where: { jobId:j.id, lastError: { not: null } }, take: 3 });
    if (fail.length) console.log("errors", fail.map(f=>({s:f.status,e:f.lastError,l:f.languageCode})));
  }
  await prisma.$disconnect();
})().catch(e => { console.error(e); process.exit(1); });
