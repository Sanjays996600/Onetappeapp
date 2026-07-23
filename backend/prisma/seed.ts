// ============================================================================
// Seed script — initial service catalogue (run: npm run prisma:seed).
// Idempotent: uses upsert keyed on Service.code, safe to run repeatedly.
// ============================================================================
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  // --- House Help (LIVE): 2 hrs ₹199, 4 hrs ₹399 ---------------------------
  const houseHelp = await prisma.service.upsert({
    where: { code: 'HOUSE_HELP' },
    update: {},
    create: {
      code: 'HOUSE_HELP',
      name: 'House Help',
      description: 'Trusted help for cleaning, dishes and daily chores',
      iconKey: 'house-help',
      sortOrder: 1,
    },
  });

  const existingPackages = await prisma.servicePackage.count({ where: { serviceId: houseHelp.id } });
  if (existingPackages === 0) {
    await prisma.servicePackage.createMany({
      data: [
        { serviceId: houseHelp.id, name: '2 Hours', durationMinutes: 120, priceInr: 199 },
        { serviceId: houseHelp.id, name: '4 Hours', durationMinutes: 240, priceInr: 399 },
      ],
    });
  }

  // --- Coming soon cards on the Home screen ---------------------------------
  const comingSoon = [
    { code: 'APPLIANCE_ENGINEER', name: 'Appliance Engineer', description: 'Engineer at your door in 30 minutes', iconKey: 'appliance', sortOrder: 2 },
    { code: 'ELDER_CARE', name: 'Elder Care', description: 'Compassionate care for your elders', iconKey: 'elder-care', sortOrder: 3 },
    { code: 'CHILD_CARE', name: 'Child Care', description: 'Verified caretakers for your little ones', iconKey: 'child-care', sortOrder: 4 },
  ];
  for (const s of comingSoon) {
    await prisma.service.upsert({
      where: { code: s.code },
      update: {},
      create: { ...s, comingSoon: true },
    });
  }

  console.log('[seed] service catalogue ready');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
